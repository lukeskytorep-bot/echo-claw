import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = process.argv[2] ? path.resolve(process.argv[2]) : null;
const temporary = mkdtempSync(path.join(os.tmpdir(), 'echo-dist-'));

function run(file, args) {
  const result = spawnSync(file, args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(result.error?.message ?? result.stderr);
  return result.stdout;
}

function filesUnder(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix + entry.name;
    return entry.isDirectory() ? filesUnder(path.join(dir, entry.name), relative + '/') : [relative];
  });
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

try {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run with npm run pack:verify.');
  const parsedPack = JSON.parse(run(process.execPath, [npm, 'pack', '--ignore-scripts', '--pack-destination', temporary, '--json']));
  const [pack] = Array.isArray(parsedPack) ? parsedPack : Object.values(parsedPack);
  const archive = path.join(temporary, pack.filename);
  run('tar', ['-xzf', archive, '-C', temporary]);
  const unpacked = path.join(temporary, 'package');
  const required = ['package.json', 'openclaw.plugin.json', 'INSTALL.md', 'LICENSE', 'CONTENT_LICENSE_CC_BY_4.0.md', 'CREDITS.md', 'THIRD_PARTY_NOTICES.md'];
  for (const dir of ['dist', 'src', 'runtime', 'protocol-pack', 'targets', 'agents', 'installer', 'docs/reference/project-content/protocols']) {
    required.push(...filesUnder(path.join(root, dir), dir + '/'));
  }
  const packed = filesUnder(unpacked).sort();
  for (const file of required) if (!packed.includes(file)) throw new Error(`Required file missing from npm package: ${file}`);
  for (const kind of ['vocabulary', 'protocols']) {
    const sourceDir = path.join(root, 'docs/reference/project-content', kind);
    for (const file of filesUnder(sourceDir)) {
      const copy = path.join(unpacked, 'agents/advisor/echo-advisor-library', file);
      if (!readFileSync(copy).equals(readFileSync(path.join(sourceDir, file)))) {
        throw new Error(`Advisor reference differs from its source: ${file}`);
      }
    }
  }
  const advisorPdfs = new Set([
    'agents/advisor/echo-advisor-library/devils-tower-rcp14.pdf',
    'agents/advisor/echo-advisor-library/harvey-rcp14.pdf',
  ]);
  const manifest = packed.map((file) => {
    if ((/\.(pdf|zip|tgz)$/iu.test(file) && !advisorPdfs.has(file)) || file.startsWith('docs/development/')) throw new Error(`Unexpected distribution content: ${file}`);
    const digest = sha256(readFileSync(path.join(unpacked, file)));
    if (digest !== sha256(readFileSync(path.join(root, file)))) throw new Error(`Distribution content differs from source: ${file}`);
    return `${digest}  ${file}`;
  });
  const sha = sha256(readFileSync(archive));
  if (destination) {
    writeFileSync(path.join(destination, pack.filename), readFileSync(archive));
    writeFileSync(path.join(destination, 'ECHO_CLAW_ECHO4_RC8_DISTRIBUTION_SHA256.txt'), manifest.join('\n') + '\n');
  }
  console.log(`PASS ${packed.length} package files, ${pack.filename}, SHA-256 ${sha}`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
