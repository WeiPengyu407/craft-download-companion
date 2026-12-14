const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');
const { InstallJob } = require('../src/installer.cjs');
const { Network } = require('../src/network.cjs');

const data = Buffer.from('asset contents');
const sha1 = bytes => createHash('sha1').update(bytes).digest('hex');
const asset = { hash: sha1(data), size: data.length };
const relative = path.join('assets', 'objects', asset.hash.slice(0, 2), asset.hash);

async function fixture(t, index = { objects: { sound: asset } }) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-assets-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const job = new InstallJob({ dataDir: path.join(root, 'data'), config: { mode: 'official' } });
  const jar = Buffer.alloc(22);
  jar.writeUInt32LE(0x06054b50);
  const list = Buffer.from(JSON.stringify(index));
  const meta = Buffer.from(JSON.stringify({
    id: 'test-mc', type: 'release', mainClass: 'example.Main', minecraftArguments: '--demo',
    time: '2024-01-01T00:00:00Z', releaseTime: '2024-01-01T00:00:00Z', libraries: [],
    downloads: { client: { url: 'https://example.test/client', sha1: sha1(jar), size: jar.length } },
    assets: 'test', assetIndex: { id: 'test', url: 'https://example.test/index', sha1: sha1(list), size: list.length },
  }));
  job.catalog.version = async () => ({ url: 'https://example.test/meta', sha1: sha1(meta) });
  const requested = [];
  job.net.response = async url => {
    const { hostname, pathname } = new URL(url);
    if (hostname === 'resources.download.minecraft.net') requested.push(pathname);
    const bytes = { '/client': jar, '/meta': meta, '/index': list }[pathname] || data;
    return { statusCode: 200, body: Readable.from([bytes]) };
  };
  const run = () => job.run({ root, minecraft: 'test-mc', name: 'new-game' });
  return { job, run, root, requested, shared: path.join(root, relative) };
}

test('one download per asset hash still populates every legacy path and progress entry', async t => {
  const names = ['sounds/one.ogg', 'alias/two.ogg'];
  const f = await fixture(t, { virtual: true, map_to_resources: true, objects: { [names[0]]: asset, [names[1]]: asset } });
  let completed;
  f.job.on('progress', state => {
    if (state.phase === '下载并校验游戏资源') completed = state.completed;
  });
  const { output } = await f.run();
  assert.deepEqual(f.requested, ['/' + asset.hash.slice(0, 2) + '/' + asset.hash]);
  assert.equal(completed, 2);
  for (const name of names) {
    assert.deepEqual(await fs.readFile(path.join(f.root, 'assets/virtual/test', name)), data);
    assert.deepEqual(await fs.readFile(path.join(output, 'resources', name)), data);
  }
});

test('conflicting sizes for one asset hash are rejected before downloading objects', async t => {
  const f = await fixture(t, { objects: { a: asset, b: { ...asset, size: asset.size + 1 } } });
  await assert.rejects(f.run(), /资源.*大小/);
  assert.equal(f.requested.length, 0);
});

test('an installed object needs neither a network request nor a staging copy', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.dirname(f.shared), { recursive: true });
  await fs.writeFile(f.shared, data);
  const copy = fs.copyFile;
  const calls = t.mock.method(fs, 'copyFile', (...args) => copy(...args));
  await f.run();
  assert.equal(f.requested.length, 0);
  assert.equal(calls.mock.calls.some(c => c.arguments.includes(f.shared)), false);
  assert.deepEqual(await fs.readFile(f.shared), data);
});

test('a same-size corrupt shared object blocks the whole commit without overwriting it', async t => {
  const f = await fixture(t);
  const wrong = Buffer.alloc(data.length, 1);
  await fs.mkdir(path.dirname(f.shared), { recursive: true });
  await fs.writeFile(f.shared, wrong);
  await assert.rejects(f.run(), /共享文件/);
  assert.deepEqual(await fs.readFile(f.shared), wrong);
  await assert.rejects(fs.stat(path.join(f.root, 'assets/indexes/test.json')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(f.root, 'versions/new-game')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(f.job.lockPath), { code: 'ENOENT' });
});

test('a shared object removed after discovery is not silently skipped at commit', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.dirname(f.shared), { recursive: true });
  await fs.writeFile(f.shared, data);
  const assets = f.job.assets.bind(f.job);
  f.job.assets = async version => {
    const pending = await assets(version);
    await fs.unlink(f.shared);
    return pending;
  };
  await assert.rejects(f.run(), /共享文件/);
  await assert.rejects(fs.stat(path.join(f.root, 'versions/new-game')), { code: 'ENOENT' });
});

test('cancelling during preflight leaves shared files and the instance unpublished', async t => {
  const f = await fixture(t);
  f.job.on('progress', state => {
    if (state.phase === '核对文件并提交安装') f.job.cancel();
  });
  await assert.rejects(f.run(), /取消/);
  assert.equal(f.job.state.status, 'cancelled');
  await assert.rejects(fs.stat(f.shared), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(f.root, 'versions/new-game')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(f.job.lockPath), { code: 'ENOENT' });
});

test('a file created between preflight and copy is never replaced', async t => {
  const f = await fixture(t);
  const copy = fs.copyFile;
  t.mock.method(fs, 'copyFile', async (src, dest, flags) => {
    if (dest === f.shared) await fs.writeFile(dest, 'another writer');
    return copy(src, dest, flags);
  });
  await assert.rejects(f.run(), { code: 'EEXIST' });
  assert.equal(await fs.readFile(f.shared, 'utf8'), 'another writer');
  await assert.rejects(fs.stat(path.join(f.root, 'versions/new-game')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(f.job.lockPath), { code: 'ENOENT' });
});

test('automatic mode temporarily prefers a verified mirror after repeated official connection failures', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-fallback-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const net = new Network({ mirror: 'https://mirror.test' });
  t.after(() => net.close());
  const calls = [], official = 'resources.download.minecraft.net', mirror = 'mirror.test';
  let online = false;
  net.response = async url => {
    const host = new URL(url).hostname;
    calls.push(host);
    if (!online && host === official) throw Object.assign(new Error('timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' });
    return { statusCode: 200, body: Readable.from([data]) };
  };
  const download = name => net.download('https://' + official + '/aa/' + name, path.join(dir, name), { sha1: asset.hash });
  await download('first');
  await download('second');
  assert.deepEqual(calls, [official, official, mirror, mirror]);
  online = true;
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 31000);
  await download('third');
  assert.equal(calls.at(-1), official);
});

test('a bad object does not demote the whole official source, and official-only mode stays exclusive', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-sources-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const mode of ['auto', 'official']) {
    const net = new Network({ mode, mirror: 'https://mirror.test' });
    t.after(() => net.close());
    const calls = [], official = 'resources.download.minecraft.net';
    net.response = async url => {
      const host = new URL(url).hostname;
      calls.push(host);
      if (mode === 'official') throw Object.assign(new Error('offline'), { code: 'ENOTFOUND' });
      const bad = host === official && url.endsWith('first');
      return { statusCode: 200, body: Readable.from([bad ? Buffer.from('bad') : data]) };
    };
    const download = name => net.download('https://' + official + '/aa/' + name, path.join(dir, mode + name), { sha1: asset.hash });
    if (mode === 'official') {
      await assert.rejects(download('first'), /offline/);
      assert.deepEqual(calls, [official, official]);
    } else {
      await download('first');
      await download('second');
      assert.deepEqual(calls, [official, official, 'mirror.test', official]);
    }
  }
});

test('a matching shared object behind a directory junction still fails preflight', async t => {
  const f = await fixture(t);
  const other = path.join(f.root, 'other');
  await fs.mkdir(other);
  await fs.writeFile(path.join(other, asset.hash), data);
  await fs.mkdir(path.dirname(path.dirname(f.shared)), { recursive: true });
  await fs.symlink(other, path.dirname(f.shared), 'junction');
  await assert.rejects(f.run(), /链接或联接/);
  await assert.rejects(fs.stat(path.join(f.root, 'versions/new-game')), { code: 'ENOENT' });
});
