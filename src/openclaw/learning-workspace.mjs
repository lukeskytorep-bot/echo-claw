import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const directory = 'echo-advisor-library';
const bundled = new URL(`../../agents/advisor/${directory}/manifest.json`, import.meta.url);
const references = new Map(JSON.parse(fs.readFileSync(bundled, 'utf8')).files
  .filter(({ file }) => /\.(md|txt)$/u.test(file)).map(({ file, sha256 }) => [file, sha256]));
const hash = (text) => createHash('sha256').update(text).digest('hex');
const within = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
};

export function learningWorkspaces(runtime, roles, dataDir, { allowSelfViewer = false, selfViewerPrivateWorkspace = false } = {}) {
  let config;
  try { config = runtime.config.current(); } catch { return {}; }
  const ids = new Set([...Object.values(roles), ...Object.keys(config?.agents?.entries ?? {})].filter(Boolean));
  const canonical = new Map();
  try {
    for (const id of ids) {
      const dir = runtime.agent.resolveAgentWorkspaceDir(config, id);
      if (typeof dir !== 'string' || !path.isAbsolute(dir)) return {};
      try { canonical.set(id, fs.realpathSync.native(dir)); }
      catch (error) {
        if (error.code !== 'ENOENT') return {};
        // Nonexistent workspaces beneath a junction still share the real parent.
        let parent = dir;
        const tail = [];
        while (true) {
          tail.unshift(path.basename(parent));
          const above = path.dirname(parent);
          if (above === parent) return {};
          parent = above;
          try { canonical.set(id, path.join(fs.realpathSync.native(parent), ...tail)); break; }
          catch (ancestorError) { if (ancestorError.code !== 'ENOENT') return {}; }
        }
      }
    }
    const state = fs.realpathSync.native(dataDir);
    return Object.fromEntries(Object.entries(roles).filter(([role, id]) => {
      const dir = canonical.get(id);
      if (role === 'owner' || !dir || within(dir, state) || within(state, dir)) return false;
      const isSelfViewer = allowSelfViewer && role === 'viewer' && id === roles.owner;
      if (isSelfViewer && selfViewerPrivateWorkspace !== true) return false;
      const sharesRole = Object.entries(roles).some(([otherRole, otherId]) => {
        if (otherRole === role) return false;
        if (isSelfViewer && otherRole === 'owner') return false;
        return id === otherId;
      });
      if (sharesRole) return false;
      try { if (!fs.statSync(dir).isDirectory()) return false; } catch { return false; }
      return [...canonical].every(([other, dir2]) => id === other || (!within(dir, dir2) && !within(dir2, dir)));
    }).map(([role, id]) => [role, canonical.get(id)]));
  } catch { return {}; }
}

function openDirectory(dir, create = false) {
  if (create) {
    try { fs.mkdirSync(dir, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  if (!fs.lstatSync(dir).isDirectory() || fs.realpathSync.native(dir) !== dir) throw new Error('Unsafe workspace directory');
  return dir;
}

function readBounded(dir, name, maxBytes) {
  openDirectory(dir);
  const file = path.join(dir, name);
  const before = fs.lstatSync(file);
  if (!before.isFile() || before.nlink !== 1 || before.size > maxBytes || fs.realpathSync.native(file) !== file) {
    throw new Error('Unsafe workspace file');
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== before.dev || stat.ino !== before.ino || stat.size > maxBytes) throw new Error('Workspace file changed');
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const size = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (!size) break;
      offset += size;
    }
    if (offset > maxBytes) throw new Error('Workspace file grew');
    return buffer.subarray(0, offset);
  } finally { fs.closeSync(fd); }
}

export function parseWorkspaceReply(text) {
  const fenced = /^\s*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```\s*$/iu.exec(text ?? '');
  try { return JSON.parse(fenced?.[1] ?? text); } catch { return null; }
}

function readReference(workspace, file) {
  const bytes = readBounded(path.join(workspace, directory), file, 1_000_000);
  if (hash(bytes) !== references.get(file)) throw new Error('Reference differs from bundled checksum');
  return bytes.toString('utf8');
}

export function advisorReferences(workspace, requested) {
  if (!workspace) return { status: 'UNAVAILABLE' };
  try {
    const index = readReference(workspace, 'INDEX.md');
    if (requested === undefined) return { status: 'AVAILABLE', index, text_files: [...references.keys()] };
    const excerpts = [];
    const issues = [];
    if (!Array.isArray(requested)) return { status: 'INVALID_SELECTION', excerpts, issues: [{ code: 'EXPECTED_JSON_ARRAY' }] };
    if (requested.length > 3) issues.push({ code: 'SELECT_UP_TO_THREE_EXCERPTS' });
    for (const [position, item] of requested.slice(0, 3).entries()) {
      if (!references.has(item?.file)) { issues.push({ position, code: 'USE_FILE_FROM_INDEX' }); continue; }
      if (!Number.isSafeInteger(item.line) || item.line < 1) { issues.push({ position, code: 'USE_POSITIVE_LINE' }); continue; }
      try {
        const lines = readReference(workspace, item.file).split(/\r?\n/u);
        if (item.line > lines.length) { issues.push({ position, code: 'LINE_OUT_OF_RANGE', last_line: lines.length }); continue; }
        excerpts.push({ file: item.file, first_line: item.line, text: lines.slice(item.line - 1, item.line + 39).join('\n').slice(0, 3500) });
      } catch {
        excerpts.push({ file: item.file, status: 'UNVERIFIED' });
        issues.push({ position, code: 'CHOOSE_A_VERIFIED_FILE' });
      }
    }
    return { status: issues.length ? 'INVALID_SELECTION' : 'AVAILABLE', excerpts, ...(issues.length ? { issues } : {}) };
  } catch { return { status: 'UNAVAILABLE' }; }
}

function memoryPrefix(role, principal, learner) {
  return `echo-${role}-${hash(JSON.stringify([principal, learner])).slice(0, 32)}-`;
}

function scopedNotes(workspace, role, principal, learner, sessionId) {
  if (!workspace) return [];
  const dir = path.join(workspace, 'memory');
  const prefix = memoryPrefix(role, principal, learner);
  try {
    return fs.readdirSync(openDirectory(dir), { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.startsWith(prefix)
        && /^[a-f0-9-]{36}(?:-(?:independent|advisor-discussion|monitor-discussion))?\.md$/u.test(entry.name.slice(prefix.length))
        && !entry.name.slice(prefix.length).startsWith(sessionId))
      .flatMap(({ name }) => {
        try { return [{ name, modified: fs.lstatSync(path.join(dir, name)).mtimeMs }]; } catch { return []; }
      }).sort((a, b) => b.modified - a.modified || a.name.localeCompare(b.name))
      .map(({ name }) => ({
        file: `memory/${name}`,
        read: () => readBounded(dir, name, 8000).toString('utf8'),
      }));
  } catch { return []; }
}

export function previousLessons(workspace, role, principal, learner, sessionId) {
  return scopedNotes(workspace, role, principal, learner, sessionId).slice(0, 4)
    .flatMap(({ read }) => { try { return [read()]; } catch { return []; } });
}

const searchWords = (value) => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];

export function searchLearningNotes({ workspace, role, principal, learner, sessionId, request }) {
  const phrases = parseWorkspaceReply(request);
  if (!Array.isArray(phrases) || phrases.length > 3
      || phrases.some(phrase => typeof phrase !== 'string' || !phrase.trim() || phrase.length > 240)) {
    return { status: 'INVALID_QUERY' };
  }
  if (!phrases.length) return { status: 'SKIPPED', matches: [] };
  if (!workspace) return { status: 'UNAVAILABLE' };
  const queries = phrases.map(phrase => [...new Set(searchWords(phrase))]);
  const matches = scopedNotes(workspace, role, principal, learner, sessionId).slice(0, 256)
    .flatMap(({ file, read }) => {
      try {
        const note = read();
        const words = new Set(searchWords(note.split('\n\n').at(-1)));
        const score = Math.max(...queries.map(query => query.filter(word => words.has(word)).length));
        return score > 0 ? [{ file, note: note.slice(0, 1800), score }] : [];
      } catch { return []; }
    }).sort((a, b) => b.score - a.score).slice(0, 8)
    .map(({ file, note }) => ({ file, note }));
  return { status: 'SEARCHED', matches };
}

async function openNativeMemorySearch(params) {
  const { getActiveMemorySearchManager } = await import('openclaw/plugin-sdk/memory-host-search');
  return getActiveMemorySearchManager(params);
}

export async function searchAdvisorMemory({ runtime, workspace, agentId, principal, learner, sessionId, request, timeoutMs, assertCurrent, openSearch = openNativeMemorySearch }) {
  const requestData = parseWorkspaceReply(request);
  if (!Array.isArray(requestData) || requestData.length > 3 || requestData.some(query => typeof query !== 'string' || !query.trim() || query.length > 240)) {
    return { status: 'INVALID_QUERY', correction: 'Return a JSON array with up to three search phrases, each at most 240 characters.' };
  }
  if (!requestData.length) return { status: 'SKIPPED', matches: [] };
  if (!workspace) return { status: 'UNAVAILABLE' };
  const signal = AbortSignal.timeout(Math.max(1, Math.min(8000, timeoutMs)));
  const prefix = memoryPrefix('advisor', principal, learner);
  const hits = new Map();
  try {
    assertCurrent();
    const { manager } = await openSearch({ cfg: runtime.config.current(), agentId });
    if (!manager) return { status: 'UNAVAILABLE' };
    for (const query of new Set(requestData.map(value => value.trim()))) {
      signal.throwIfAborted();
      assertCurrent();
      const matches = await manager.search(query, { sources: ['memory'], lexicalOnly: true, maxResults: 64, signal });
      assertCurrent();
      for (const match of matches) {
        const key = match.path?.replaceAll('\\', '/');
        if (match.source !== 'memory' || !key?.startsWith(`memory/${prefix}`) || hits.has(key)) continue;
        const suffix = key.slice(`memory/${prefix}`.length);
        if (!/^[a-f0-9-]{36}\.md$/u.test(suffix) || suffix === `${sessionId}.md`) continue;
        try {
          const note = readBounded(path.join(workspace, 'memory'), path.posix.basename(key), 8000).toString('utf8');
          hits.set(key, { file: key, note: note.slice(0, 1800) });
        } catch { /* The index may lag behind the workspace. */ }
      }
    }
    return { status: 'SEARCHED', matches: [...hits.values()].slice(0, 8) };
  } catch { return { status: 'UNAVAILABLE' }; }
}

function containsQuotedDescription(lesson, description) {
  const words = (value) => value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const source = words(description);
  if (source.length < 4) return false;
  const text = ` ${words(lesson).join(' ')} `;
  const width = Math.min(8, source.length);
  for (let i = 0; i + width <= source.length; i += 1) {
    const quote = source.slice(i, i + width).join(' ');
    if (quote.length >= 24 && text.includes(` ${quote} `)) return true;
  }
  return false;
}

export function workspaceNote({ workspace, role, principal, learner, session, feedback, reply, stage, save = false }) {
  if (reply === 'NO_CHANGE') return { status: 'NO_CHANGE' };
  const proposal = parseWorkspaceReply(reply);
  const lesson = typeof proposal?.lesson === 'string' ? proposal.lesson.trim() : '';
  const effect = proposal?.effect;
  if (!lesson || lesson.length > 1500 || !['unknown', 'preliminary_positive', 'ineffective', 'potentially_harmful', 'disputed'].includes(effect)) return { status: 'INVALID_PROPOSAL' };
  const normalized = (text) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const references = [feedback.title, feedback.target_id, session.blind_cue].filter((id) => typeof id === 'string' && normalized(id).length > 2);
  if (references.some((id) => ` ${normalized(lesson)} `.includes(` ${normalized(id)} `))) return { status: 'TARGET_REFERENCE_REJECTED' };
  if (typeof feedback.content === 'string' && containsQuotedDescription(lesson, feedback.content)) return { status: 'TARGET_REFERENCE_REJECTED' };
  if (!workspace) return { status: 'WORKSPACE_UNAVAILABLE' };
  const file = `${memoryPrefix(role, principal, learner)}${session.session_id}${stage ? `-${stage}` : ''}.md`;
  const dir = path.join(workspace, 'memory');
  const body = `# ECHO-CLAW ${role} learning note\n\n- Learner: ${learner}\n- Session: ${session.session_id}\n- Protocol: ${session.protocol_id} ${session.protocol_version}\n${stage ? `- Note stage: ${stage}\n` : ''}- Reported effect: ${effect}\n- Effect evidence: model self-report, unverified\n\n${lesson}\n`;
  try {
    openDirectory(workspace);
    if (save) openDirectory(dir, true);
    const legacy = body.replace(`- Reported effect: ${effect}\n- Effect evidence: model self-report, unverified`, `- Effect: ${effect}`);
    const inspect = () => [body, legacy].includes(readBounded(dir, file, 8000).toString('utf8'));
    try {
      return inspect() ? { status: 'SAVED', file: `memory/${file}` } : { status: 'FILE_CONFLICT' };
    } catch (error) {
      if (error.code !== 'ENOENT') return { status: 'WORKSPACE_UNAVAILABLE' };
      if (!save) return { status: 'PENDING_WRITE' };
    }
    const temporary = path.join(dir, `.echo-note-${randomUUID()}.tmp`);
    fs.writeFileSync(temporary, body, { flag: 'wx', mode: 0o600, flush: true });
    try {
      openDirectory(dir);
      fs.linkSync(temporary, path.join(dir, file));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally { fs.unlinkSync(temporary); }
    return inspect() ? { status: 'SAVED', file: `memory/${file}` } : { status: 'FILE_CONFLICT' };
  } catch { return { status: 'WORKSPACE_UNAVAILABLE' }; }
}
