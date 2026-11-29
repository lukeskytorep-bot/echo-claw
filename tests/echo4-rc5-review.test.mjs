import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildPlan, install, diagnose, rollbackTransaction } from '../installer/echo4-install.mjs';
import { ownerToolPolicy } from '../installer/host-ops.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fake = path.join(root,'tests','fixtures','fake-openclaw.mjs');
function fixture(t, config = {}, installed = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo4-review-'));
  const state = path.join(dir,'state.json');
  fs.writeFileSync(state, JSON.stringify({version:'2026.11.12',config,installed,gateway:true,commands:[]}));
  const old = process.env.FAKE_OPENCLAW_STATE;
  process.env.FAKE_OPENCLAW_STATE = state;
  t.after(() => { if(old===undefined) delete process.env.FAKE_OPENCLAW_STATE; else process.env.FAKE_OPENCLAW_STATE=old; fs.rmSync(dir,{recursive:true,force:true}); });
  return {dir,state,opts:{command:fake,nodeVersion:'26.13.1',acceptCapabilities:true,forceConflicts:true,monitorWorkspace:path.join(dir,'monitor'),viewerWorkspace:path.join(dir,'viewer'),dataDir:path.join(dir,'data'),transactionRoot:path.join(dir,'tx')},read:()=>JSON.parse(fs.readFileSync(state,'utf8'))};
}
function noMutation(s) { assert.equal(s.commands.some(a=>['set','unset','install','uninstall','create'].includes(a[1])),false); }
test('RC5-A1 rejects physical workspace aliases, including missing descendants, before mutation', t => {
  const f=fixture(t), physical=path.join(f.dir,'physical'), alias=path.join(f.dir,'alias');
  fs.mkdirSync(physical); fs.writeFileSync(path.join(physical,'AGENTS.md'),'USER ORIGINAL');
  fs.symlinkSync(physical,alias,process.platform==='win32'?'junction':'dir');
  for(const [m,v] of [[physical,alias],[path.join(physical,'new'),path.join(alias,'new','child')],[physical,path.join(alias,'..child')]]) {
    const opts={...f.opts,monitorWorkspace:m,viewerWorkspace:v};
    const plan=buildPlan(opts); assert.equal(plan.ok,false); assert.ok(plan.conflicts.some(x=>x.path==='agents.entries.echo-monitor/viewer.workspace'));
    assert.throws(()=>install(opts),{code:'WORKSPACE_OVERLAP'});
  }
  assert.equal(buildPlan({...f.opts,monitorWorkspace:path.join(physical,'a'),viewerWorkspace:path.join(alias,'b')}).ok,true);
  assert.equal(fs.readFileSync(path.join(physical,'AGENTS.md'),'utf8'),'USER ORIGINAL');
  assert.equal(fs.existsSync(path.join(physical,'new')),false); assert.equal(f.read().installed,false); noMutation(f.read());
});
test('RC5-A2 owner deny takes precedence in plan, installation, self-test and diagnose', t => {
  const config={plugins:{entries:{'echo-claw':{hooks:{allowModelRequest:true,allowConversationAccess:true,allowPromptModification:true},config:{ownerAgentId:'main',monitorAgentId:'echo-monitor',viewerAgentId:'echo-viewer'}}}},agents:{entries:{main:{tools:{deny:['echo_owner_session'],alsoAllow:['echo_owner_session']}},'echo-monitor':{tools:{allow:['echo_monitor_session']}},'echo-viewer':{tools:{deny:['*']}}}}};
  const f=fixture(t,config);
  for(const deny of [['echo_owner_session'],['*']]) {
    const s=f.read(); s.config.agents.entries.main.tools.deny=deny; s.installed=false; fs.writeFileSync(f.state,JSON.stringify(s));
    const plan=buildPlan(f.opts); assert.equal(plan.ok,false); assert.ok(plan.policyBlocks.some(x=>x.includes('echo_owner_session')));
    assert.throws(()=>install(f.opts),{code:'PLUGIN_POLICY_BLOCKED'}); assert.equal(f.read().installed,false); noMutation(f.read());
    const existing=f.read(); existing.installed=true; fs.writeFileSync(f.state,JSON.stringify(existing));
    const report=diagnose(f.opts); assert.equal(report.status,'HOST_NOT_READY'); assert.equal(report.checks.find(c=>c.id==='policy:agents.entries.main.tools').ok,false);
    const r=spawnSync(process.execPath,[path.join(root,'installer','echo4-host-self-test.mjs')],{encoding:'utf8',env:{...process.env,ECHO_OPENCLAW_BIN:fake},timeout:30000});
    assert.equal(r.status,1,r.stderr); const self=JSON.parse(r.stdout); assert.equal(self.checks.find(c=>c.id==='owner-tool-policy').ok,false); assert.deepEqual(f.read().config.agents.entries.main.tools.deny,deny); noMutation(f.read());
  }
  assert.equal(ownerToolPolicy({allow:['echo_owner_session'],deny:['other']}).ok,true);
  assert.equal(ownerToolPolicy({alsoAllow:['echo_owner_session']}).ok,true);
  assert.equal(ownerToolPolicy({allow:['other'],alsoAllow:['echo_owner_session']}).ok,false);
  assert.equal(ownerToolPolicy({deny:'echo_owner_session'}).blocked,true);
});

test('RC6-A1 refuses file symlinks, dangling symlinks, hardlinks and non-regular workspace files before mutation', t => {
  const f=fixture(t), m=f.opts.monitorWorkspace, v=f.opts.viewerWorkspace;
  fs.mkdirSync(m); fs.mkdirSync(v);
  const original=path.join(m,'AGENTS.md'), alias=path.join(v,'AGENTS.md');
  fs.writeFileSync(original,'MONITOR ORIGINAL');
  const cases=[['hardlink',()=>fs.linkSync(original,alias)],['directory',()=>fs.mkdirSync(alias)]];
  const addSymlinkCases=()=>cases.push(['symlink',()=>fs.symlinkSync(original,alias,'file')],['dangling symlink',()=>fs.symlinkSync(path.join(f.dir,'missing'),alias,'file')]);
  if(process.platform !== 'win32') addSymlinkCases();
  else {
    const probe=path.join(f.dir,'symlink-probe');
    try { fs.symlinkSync(original,probe,'file'); fs.unlinkSync(probe); addSymlinkCases(); }
    catch(e) { if(!['EPERM','EACCES'].includes(e.code)) throw e; t.diagnostic('Windows file symlink cases unavailable: privilege required; hardlink cases still mandatory'); }
  }
  for(const [kind,setup] of cases) {
    setup();
    const plan=buildPlan(f.opts); assert.equal(plan.ok,false,kind); assert.ok(plan.workspaceFileBlocks.length,kind);
    for(const forceConflicts of [false,true]) assert.throws(()=>install({...f.opts,forceConflicts}),{code:'UNSAFE_WORKSPACE_FILE'},kind);
    assert.equal(fs.readFileSync(original,'utf8'),'MONITOR ORIGINAL',kind);
    assert.equal(f.read().installed,false); assert.equal(fs.existsSync(f.opts.transactionRoot),false); noMutation(f.read());
    if(kind==='directory') fs.rmdirSync(alias); else fs.unlinkSync(alias);
  }
  const external=path.join(f.dir,'external'); fs.writeFileSync(external,'EXTERNAL ORIGINAL');
  fs.linkSync(external,path.join(v,'SOUL.md'));
  assert.equal(buildPlan(f.opts).ok,false); assert.throws(()=>install(f.opts),{code:'UNSAFE_WORKSPACE_FILE'});
  assert.equal(fs.readFileSync(external,'utf8'),'EXTERNAL ORIGINAL'); noMutation(f.read());
});

test('RC6-A1 rollback never writes through a replacement hardlink even with force', t => {
  const f=fixture(t), m=f.opts.monitorWorkspace;
  fs.mkdirSync(m); const dest=path.join(m,'AGENTS.md'); fs.writeFileSync(dest,'MONITOR ORIGINAL');
  const r=install(f.opts), external=path.join(f.dir,'external'); fs.writeFileSync(external,'EXTERNAL ORIGINAL');
  fs.unlinkSync(dest); fs.linkSync(external,dest);
  const blocked=rollbackTransaction({command:fake,transactionDir:r.transactionDir});
  assert.equal(blocked.status,'ROLLBACK_BLOCKED_USER_CHANGES');
  const forced=rollbackTransaction({command:fake,transactionDir:r.transactionDir,forceUserChanges:true});
  assert.equal(forced.ok,false); assert.equal(forced.status,'ROLLBACK_INCOMPLETE');
  assert.equal(fs.readFileSync(external,'utf8'),'EXTERNAL ORIGINAL'); assert.equal(fs.readFileSync(dest,'utf8'),'EXTERNAL ORIGINAL');
});
