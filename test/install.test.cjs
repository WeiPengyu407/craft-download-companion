const { test } = require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const path=require('node:path');const os=require('node:os');const crypto=require('node:crypto');const http=require('node:http');
const{InstallJob}=require('../src/installer.cjs');const{Network}=require('../src/network.cjs');

test('success is announced only after cache, lock, log and network cleanup', async t => {
  const f = await fixture(t), root = path.join(f.dir, '.minecraft');
  await fs.mkdir(root);
  const job = new InstallJob({ dataDir: path.join(f.dir, 'data') });
  job.catalog.version = async () => ({ id: 'test-mc', url: f.base + '/meta' });
  let networkClosed = false, terminal;
  const close = job.net.close.bind(job.net);
  job.net.close = async () => { await close(); networkClosed = true; };
  job.on('progress', s => {
    if (s.status === 'success') terminal = {
      cache: require('node:fs').existsSync(job.stage),
      lock: require('node:fs').existsSync(job.lockPath),
      log: require('node:fs').existsSync(path.join(job.dataDir, 'last-install.log')),
      networkClosed,
    };
  });
  await job.run({ root, minecraft: 'test-mc', name: 'clean-finish' });
  assert.deepEqual(terminal, { cache: false, lock: false, log: true, networkClosed: true });
});

test('a locked cache is reported without undoing installation or hiding lock release', async t => {
  const f = await fixture(t), root = path.join(f.dir, '.minecraft');
  await fs.mkdir(root);
  const job = new InstallJob({ dataDir: path.join(f.dir, 'data') });
  job.catalog.version = async () => ({ id: 'test-mc', url: f.base + '/meta' });
  const rm = fs.rm.bind(fs);
  const mock = t.mock.method(fs, 'rm', async (target, options) => {
    if (target === job.stage) throw Object.assign(new Error('sharing violation'), { code: 'EPERM' });
    return rm(target, options);
  });
  try {
    const result = await job.run({ root, minecraft: 'test-mc', name: 'locked-cache' });
    assert.equal(job.state.status, 'success');
    assert.match(job.state.warning || '', /缓存/);
    assert.ok(job.state.warning.includes(job.stage));
    assert.match(await fs.readFile(path.join(job.dataDir, 'last-install.log'), 'utf8'), /EPERM/);
    assert.deepEqual(await fs.readFile(path.join(result.output, 'locked-cache.jar')), f.body);
    await assert.rejects(fs.stat(job.lockPath), { code: 'ENOENT' });
  } finally { mock.mock.restore(); }
});

test('save-as remains successful when its part file is locked, and retry cleans only a matching leftover', async t => {
  const f = await fixture(t);
  f.json.downloads.server = f.json.downloads.client;
  const job = new InstallJob({ dataDir: path.join(f.dir, 'data') });
  job.catalog.version = async () => ({ id: 'test-mc', url: f.base + '/meta' });
  const destination = path.join(f.dir, 'downloads');
  const output = path.join(destination, 'minecraft-server-test-mc.jar'), part = output + '.part';
  const unlink = fs.unlink.bind(fs), rm = fs.rm.bind(fs); let attempts = 0;
  const rmMock = t.mock.method(fs, 'rm', async (target, options) => {
    if (target === part) throw Object.assign(new Error('sharing violation'), { code: 'EPERM' });
    return rm(target, options);
  });
  const mock = t.mock.method(fs, 'unlink', async target => {
    if (target === part) { attempts++; throw Object.assign(new Error('sharing violation'), { code: 'EPERM' }); }
    return unlink(target);
  });
  try {
    assert.equal(await job.saveFile({ minecraft: 'test-mc', kind: 'server', destination }), output);
    assert.equal(job.state.status, 'success');
    assert.ok(job.state.warning.includes(part));
    assert.equal(attempts, 7);
    assert.deepEqual(await fs.readFile(output), f.body);
  } finally { mock.mock.restore(); rmMock.mock.restore(); }
  const network = new Network(); t.after(() => network.close());
  network.response = async () => { throw new Error('A completed file must not be downloaded again'); };
  await network.download(f.base + '/client', output, f.json.downloads.client, { overwrite: false });
  await assert.rejects(fs.stat(part), { code: 'ENOENT' });
  await fs.writeFile(part, 'unrelated partial content');
  await network.download(f.base + '/client', output, f.json.downloads.client, { overwrite: false });
  assert.equal(await fs.readFile(part, 'utf8'), 'unrelated partial content');
});
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'craft-install-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const body=Buffer.from('UEsDBBQAAAAAAJV4X12pUmbNFwAAABcAAAAUAAAATUVUQS1JTkYvTUFOSUZFU1QuTUZNYW5pZmVzdC1WZXJzaW9uOiAxLjANClBLAQIUAxQAAAAAAJV4X12pUmbNFwAAABcAAAAUAAAAAAAAAAAAAACAAQAAAABNRVRBLUlORi9NQU5JRkVTVC5NRlBLBQYAAAAAAQABAEIAAABJAAAAAAA=','base64');const sha1=crypto.createHash('sha1').update(body).digest('hex');let json;const server=http.createServer((req,res)=>{res.end(req.url==='/meta'?JSON.stringify(json):body)});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());const base=`http://127.0.0.1:${server.address().port}`;json={id:'test-mc',type:'release',mainClass:'example.Main',minecraftArguments:'--username ${auth_player_name}',libraries:[],downloads:{client:{url:base+'/client',sha1,size:body.length}},time:'2024-01-01T00:00:00Z',releaseTime:'2024-01-01T00:00:00Z',assets:'legacy'};return{dir,base,json,body};}
test('new installation becomes visible only at commit, is flattened, and never replaces same-name game',async t=>{const f=await fixture(t);const root=path.join(f.dir,'.minecraft');await fs.mkdir(root);const job=new InstallJob({dataDir:path.join(f.dir,'data')});job.catalog.version=async()=>({id:'test-mc',url:f.base+'/meta'});job.on('progress',s=>{if(s.status==='working'&&!job.committing)assert.equal(require('node:fs').existsSync(path.join(root,'versions','new-game','new-game.json')),false);});await job.run({root,minecraft:'test-mc',name:'new-game'});const final=JSON.parse(await fs.readFile(path.join(root,'versions','new-game','new-game.json')));assert.equal(final.id,'new-game');assert.equal(final.clientVersion,'test-mc');assert.equal(final.inheritsFrom,undefined);assert.deepEqual(await fs.readFile(path.join(root,'versions','new-game','new-game.jar')),f.body);const second=new InstallJob({dataDir:path.join(f.dir,'data')});await assert.rejects(second.run({root,minecraft:'test-mc',name:'NEW-GAME'}),/同名/);assert.deepEqual(await fs.readFile(path.join(root,'versions','new-game','new-game.jar')),f.body);});
test('cancellation leaves no visible version and releases directory lock',async t=>{const f=await fixture(t);const root=path.join(f.dir,'.minecraft');await fs.mkdir(root);const job=new InstallJob({dataDir:path.join(f.dir,'data')});job.catalog.version=async()=>({id:'test-mc',url:f.base+'/meta'});job.on('progress',s=>{if(s.phase==='下载 Minecraft 本体')job.cancel();});await assert.rejects(job.run({root,minecraft:'test-mc',name:'cancelled-game'}));assert.equal(job.state.status,'cancelled');await assert.rejects(fs.stat(path.join(root,'versions','cancelled-game')));await assert.rejects(fs.stat(path.join(root,'.pcl-download','install.lock')));});
test('HTTP cancellation retains resumable partial file and closes open request',async t=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'craft-cancel-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));let timers=[];const server=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'application/octet-stream'});res.write(Buffer.alloc(100));timers.push(setTimeout(()=>res.end(Buffer.alloc(100)),3000));});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{timers.forEach(clearTimeout);server.closeAllConnections();server.close()});const controller=new AbortController();const n=new Network({}, {signal:controller.signal,progress:()=>controller.abort()});t.after(()=>n.close());await assert.rejects(n.download(`http://127.0.0.1:${server.address().port}/file`,path.join(dir,'file'),{sha1:'0'.repeat(40)}));assert((await fs.stat(path.join(dir,'file.part'))).size>0);});
