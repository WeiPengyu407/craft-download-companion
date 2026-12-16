const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { InstallJob } = require('../src/installer.cjs');
const { Network } = require('../src/network.cjs');

test('a failed part-file open releases the response, reports the error and unlocks the game', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-open-failure-'));
  const job = new InstallJob({ dataDir: path.join(root, 'data'), config: { mode: 'official' } });
  const server = http.createServer((req, res) => {
    if (req.url === '/meta') {
      res.end(JSON.stringify({ id: 'test-mc', downloads: { client: { url: base + '/client' } } }));
      return;
    }
    // Keep the body active until the downloader explicitly abandons it.
    res.writeHead(200, { 'content-length': 8 * 1024 * 1024 });
    res.write(Buffer.alloc(256 * 1024));
  });
  let timer, running;
  t.after(async () => {
    clearTimeout(timer);
    job.controller.abort();
    server.closeAllConnections();
    server.close();
    await running?.catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  job.catalog.version = async () => ({ url: base + '/meta' });
  const open = fs.open;
  t.mock.method(fs, 'open', async (file, ...args) => {
    if (file.endsWith('test-mc.jar.part')) {
      throw Object.assign(new Error('file is read-only'), { code: 'EACCES' });
    }
    return open(file, ...args);
  });

  running = job.run({ root, minecraft: 'test-mc', name: 'new-game' });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('stuck in ' + job.state.phase)), 5000);
  });
  await assert.rejects(Promise.race([running, timeout]), { code: 'EACCES' });
  assert.equal(job.state.status, 'error');
  await assert.rejects(fs.stat(job.lockPath), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(root, 'versions', 'new-game')), { code: 'ENOENT' });
  assert.match(await fs.readFile(path.join(job.dataDir, 'last-install.log'), 'utf8'), /read-only/);
});

test('a late mirror success cannot undo a newer official recovery', { timeout: 10000 }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-source-order-'));
  const official = 'resources.download.minecraft.net', mirror = 'mirror.test';
  const net = new Network({ mode: 'auto', mirror: 'https://' + mirror });
  const waiting = Promise.withResolvers(), release = Promise.withResolvers();
  const names = new Map(), calls = [];
  let pending;
  t.after(async () => {
    release.resolve();
    await pending?.catch(() => {});
    await net.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  net.response = async url => {
    const { hostname, pathname } = new URL(url);
    const name = names.get(path.basename(pathname));
    calls.push([name, hostname]);
    if (hostname === official && (name === 'slow' || name === 'fast')) {
      throw Object.assign(new Error('timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' });
    }
    if (hostname === mirror && name === 'slow') {
      waiting.resolve();
      await release.promise;
    }
    if (hostname === mirror && name === 'recovery') return { statusCode: 404, body: { dump: async () => {} } };
    return { statusCode: 200, body: Readable.from([Buffer.from(name)]) };
  };
  function download(name) {
    const sha1 = createHash('sha1').update(name).digest('hex');
    names.set(sha1, name);
    return net.download('https://' + official + '/' + sha1.slice(0, 2) + '/' + sha1,
      path.join(dir, sha1), { sha1, size: Buffer.byteLength(name) });
  }
  pending = download('slow');
  await Promise.race([waiting.promise, pending]);
  await download('fast');
  await download('recovery');
  assert.deepEqual(calls.slice(-3), [['recovery', mirror], ['recovery', mirror], ['recovery', official]]);
  release.resolve();
  await pending;
  await download('next');
  assert.deepEqual(calls.filter(([name]) => name === 'next'), [['next', official]]);
});

async function rangeFixture(t, initial, onFirstRange) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-range-'));
  const dest = path.join(dir, 'file.jar');
  const data = Buffer.from('verified fixture');
  const requests = [];
  const net = new Network({ mode: 'official' });
  const server = http.createServer((req, res) => {
    requests.push(req.headers.range || 'full');
    if (req.headers.range) return onFirstRange(res, data);
    res.end(data);
  });
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await net.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  await fs.writeFile(dest + '.part', initial(data));
  const url = 'http://127.0.0.1:' + server.address().port + '/file';
  await net.download(url, dest, { sha1: createHash('sha1').update(data).digest('hex') }, { overwrite: false });
  assert.deepEqual(await fs.readFile(dest), data);
  await assert.rejects(fs.stat(dest + '.part'), { code: 'ENOENT' });
  return requests;
}

test('a mismatched short 206 body is discarded without an uncaught stream error', async t => {
  const requests = await rangeFixture(t, data => data.subarray(0, 4), (res, data) => {
    res.writeHead(206, { 'Content-Range': 'bytes 1-15/16' });
    res.end(data.subarray(1));
  });
  assert.deepEqual(requests, ['bytes=4-', 'full']);
});

test('416 on an oversized part without a known size retries from byte zero', async t => {
  const requests = await rangeFixture(t, data => Buffer.concat([data, Buffer.from('x')]), res => {
    res.writeHead(416, { 'Content-Range': 'bytes */16' });
    res.end();
  });
  assert.deepEqual(requests, ['bytes=17-', 'full']);
});

test('416 on a complete part without a known size does not repeat the invalid range', async t => {
  const requests = await rangeFixture(t, data => data, res => {
    res.writeHead(416, { 'Content-Range': 'bytes */16' });
    res.end();
  });
  assert.deepEqual(requests, ['bytes=16-', 'full']);
});
