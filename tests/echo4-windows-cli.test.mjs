import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveOpenClawLaunch, runOpenClaw, checkLocalSdk, prepareLocalSdk } from '../installer/host-ops.mjs';
import { preflight } from '../installer/echo4-install.mjs';
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo windows & npm '));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const root = path.join(dir,'node_modules','openclaw'); fs.mkdirSync(root,{recursive:true});
  fs.writeFileSync(path.join(dir,'openclaw.cmd'),'not executed');
  fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'openclaw',version:'2026.12.1',bin:{openclaw:'cli.mjs'},type:'module',exports:{'./plugin-sdk/plugin-entry':'./sdk.mjs'}}));
  fs.writeFileSync(path.join(root,'sdk.mjs'),'export const definePluginEntry = x => x;');
  const entry = path.join(root,'cli.mjs'); fs.writeFileSync(entry,'console.log(JSON.stringify(process.argv.slice(2)))');
  return {dir,root,entry,opts:{platform:'win32',env:{Path:dir}}};
}
test('Windows npm shim resolves to declared JS entry without shell', t=>{
  const f=fixture(t); const launch=resolveOpenClawLaunch('openclaw',f.opts);
  assert.equal(launch.kind,'windows-npm'); assert.deepEqual(launch.prefix,[fs.realpathSync(f.entry)]); assert.equal(launch.file,process.execPath);
  assert.deepEqual(resolveOpenClawLaunch(path.join(f.dir,'openclaw.cmd'),f.opts),launch);
});
test('Windows rejects unrecognized shim and missing CLI',t=>{
  const f=fixture(t); fs.writeFileSync(path.join(f.dir,'other.cmd'),'unsafe');
  assert.throws(()=>resolveOpenClawLaunch('other',f.opts),{code:'UNSUPPORTED_CLI_SHIM'});
  assert.throws(()=>resolveOpenClawLaunch('absent',f.opts),{code:'CLI_NOT_FOUND'});
});
test('Windows npm bin cannot escape package',t=>{
  const f=fixture(t); fs.writeFileSync(path.join(f.dir,'outside.mjs'),'');
  fs.writeFileSync(path.join(f.root,'package.json'),JSON.stringify({name:'openclaw',bin:'../../outside.mjs'}));
  assert.throws(()=>resolveOpenClawLaunch('openclaw',f.opts),/Invalid OpenClaw npm entry/);
});
test('JS CLI receives exact arguments including shell metacharacters and JSON',t=>{
  const f=fixture(t); const args=['config','set','x','{"x":"a & b | %PATH% ! $()"}'];
  assert.deepEqual(JSON.parse(runOpenClaw(args,{command:f.entry}).stdout),args);
});
test('failed version command cannot pass with plausible version in stdout',t=>{
  const f=fixture(t); fs.writeFileSync(f.entry,'console.log("2026.12.1"); process.exit(1)');
  const r=preflight({command:f.entry,nodeVersion:'26.13.1'}); assert.equal(r.ok,false); assert.equal(r.openclaw.version,null); assert.equal(r.openclaw.exitStatus,1); assert.equal(r.checks.length,2);
});
test('missing executable gets actionable diagnostic rather than unavailable version',()=>{
  const r=preflight({command:'echo-nonexistent-cli-9d95',nodeVersion:'26.13.1'}); assert.equal(r.ok,false); assert.ok(r.openclaw.error); assert.match(r.checks[1].message,/version command failed/);
});

test('local SDK is linked to exact host package; existing dependencies are not overwritten',t=>{
  const f=fixture(t), checkout=path.join(f.dir,'checkout'); fs.mkdirSync(checkout);
  assert.equal(checkLocalSdk(checkout,f.root).status,'LOCAL_SDK_LINK_REQUIRED');
  const prepared=prepareLocalSdk(checkout,f.root,'2026.12.1');
  assert.equal(prepared.ok,true); assert.equal(prepared.created,true);
  assert.equal(fs.realpathSync(prepared.peer),fs.realpathSync(f.root));
  assert.equal(prepareLocalSdk(checkout,f.root,'2026.12.1').created,undefined);
  assert.throws(()=>prepareLocalSdk(checkout,f.root,'2026.11.12'),{code:'HOST_PACKAGE_VERSION_MISMATCH'});
  const other=path.join(f.dir,'other');fs.mkdirSync(path.join(other,'node_modules','openclaw'),{recursive:true});
  assert.throws(()=>prepareLocalSdk(other,f.root,'2026.12.1'),{code:'LOCAL_SDK_CONFLICT'});
  assert.equal(fs.lstatSync(path.join(other,'node_modules','openclaw')).isDirectory(),true);
});
test('Windows npm CLI shim preserves exact arguments',t=>{
  const f=fixture(t); const args=['config','set','x','{"x":"a & b | %PATH% ! $()"}'];
  const r=runOpenClaw(args,{command:path.join(f.dir,'openclaw.cmd'),platform:'win32'});
  assert.equal(r.status,0,r.error||r.stderr);assert.deepEqual(JSON.parse(r.stdout),args);
});

test('Windows npm default falls back to APPDATA npm prefix when PATH is incomplete',t=>{
  const f=fixture(t), appdata=path.join(f.dir,'roaming'), npm=path.join(appdata,'npm');
  fs.mkdirSync(appdata);fs.renameSync(f.root,path.join(f.dir,'host-package'));fs.mkdirSync(path.join(npm,'node_modules'),{recursive:true});fs.renameSync(path.join(f.dir,'host-package'),path.join(npm,'node_modules','openclaw'));fs.renameSync(path.join(f.dir,'openclaw.cmd'),path.join(npm,'openclaw.cmd'));
  const launch=resolveOpenClawLaunch('openclaw',{platform:'win32',env:{APPDATA:appdata,Path:''}});
  assert.equal(launch.kind,'windows-npm');assert.equal(launch.prefix[0],fs.realpathSync(path.join(npm,'node_modules','openclaw','cli.mjs')));
});

test('installer refuses to create dependency links inside the host npm package',t=>{
  const f=fixture(t),manual=path.join(f.root,'plugins','echo-claw'); fs.mkdirSync(manual,{recursive:true});
  assert.throws(()=>prepareLocalSdk(manual,f.root,'2026.12.1'),{code:'UNSAFE_SOURCE_LOCATION'});
  assert.equal(fs.existsSync(path.join(manual,'node_modules')),false);
});


test('npm-host end-to-end installer uses host SDK and registers plugin without touching manual copy',async t=>{
  const f=fixture(t), checkout=path.join(f.dir,'echo checkout'), project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  fs.mkdirSync(checkout);
  for(const name of ['installer','agents','dist','package.json','openclaw.plugin.json']) fs.cpSync(path.join(project,name),path.join(checkout,name),{recursive:true});
  fs.copyFileSync(path.join(project,'tests','fixtures','fake-openclaw.mjs'),f.entry);
  const manual=path.join(f.root,'plugins','echo-claw'); fs.mkdirSync(manual,{recursive:true}); fs.writeFileSync(path.join(manual,'marker'),'manual copy, preserve');
  const stateFile=path.join(f.dir,'host-state.json'); fs.writeFileSync(stateFile,JSON.stringify({version:'2026.12.1',config:{},installed:false,gateway:true,commands:[]}));
  const prior=process.env.FAKE_OPENCLAW_STATE; process.env.FAKE_OPENCLAW_STATE=stateFile;
  try {
    const { install, diagnose, rollbackTransaction }=await import(pathToFileURL(path.join(checkout,'installer','echo4-install.mjs')).href);
    const command=process.platform==='win32'?path.join(f.dir,'openclaw.cmd'):f.entry;
    const opts={command,nodeVersion:'26.13.1',acceptCapabilities:true,transactionRoot:path.join(f.dir,'tx'),monitorWorkspace:path.join(f.dir,'monitor'),viewerWorkspace:path.join(f.dir,'viewer'),dataDir:path.join(f.dir,'data')};
    const r=install(opts);
    assert.equal(r.ok,true); assert.equal(r.localSdk.ok,true); assert.equal(r.readiness,'GATEWAY_LOADED_SELF_TEST_REQUIRED');
    assert.ok(r.warnings.some(w=>w.code==='UNMANAGED_PLUGIN_COPY'));
    assert.equal(fs.readFileSync(path.join(manual,'marker'),'utf8'),'manual copy, preserve');
    assert.equal(diagnose({command,nodeVersion:'26.13.1'}).status,'RUNTIME_REPORTED_LOADED_OWNER_INVOCATION_NOT_TESTED');
    assert.equal(rollbackTransaction({command,transactionDir:r.transactionDir}).ok,true);
    assert.equal(JSON.parse(fs.readFileSync(stateFile,'utf8')).installed,false);
    assert.equal(fs.readFileSync(path.join(manual,'marker'),'utf8'),'manual copy, preserve');
  } finally { if(prior===undefined)delete process.env.FAKE_OPENCLAW_STATE; else process.env.FAKE_OPENCLAW_STATE=prior; }
});

test('preflight and doctor block fail-closed on rogue copy inside OpenClaw bundled dist/extensions',async t=>{
  const f=fixture(t), project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  fs.copyFileSync(path.join(project,'tests','fixtures','fake-openclaw.mjs'),f.entry);
  const rogue=path.join(f.root,'dist','extensions','echo-claw');
  fs.mkdirSync(rogue,{recursive:true});
  const expectedPath = fs.realpathSync(rogue);
  const stateFile=path.join(f.dir,'host-state.json');
  fs.writeFileSync(stateFile,JSON.stringify({version:'2026.12.1',config:{},installed:false,gateway:true,commands:[]}));
  const prior=process.env.FAKE_OPENCLAW_STATE; process.env.FAKE_OPENCLAW_STATE=stateFile;
  try {
    const { preflight, doctor }=await import(pathToFileURL(path.join(project,'installer','echo4-install.mjs')).href);
    const command=process.platform==='win32'?path.join(f.dir,'openclaw.cmd'):f.entry;
    const pf=preflight({command,nodeVersion:'24.22.1'});
    assert.equal(pf.ok,false);
    assert.equal(pf.status,'BLOCKED');
    assert.ok(pf.warnings?.some(w=>w.code==='SHADOWED_BUNDLED_EXTENSIONS_COPY'&&w.path===expectedPath));
    assert.ok(pf.checks.some(c=>c.id==='unmanaged-bundled-copy'&&c.ok===false));
    const doc=doctor({command,nodeVersion:'24.22.1'});
    assert.equal(doc.ok,false);
    assert.equal(doc.status,'BLOCKED');
    assert.ok(doc.warnings?.some(w=>w.code==='SHADOWED_BUNDLED_EXTENSIONS_COPY'&&w.path===expectedPath));
  } finally { if(prior===undefined)delete process.env.FAKE_OPENCLAW_STATE; else process.env.FAKE_OPENCLAW_STATE=prior; }
});

