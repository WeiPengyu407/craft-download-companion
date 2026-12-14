// Exercise the real install path without fetching game files or touching a player's directory.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { InstallJob } = require('../src/installer.cjs');

const count = 1024, delay = 20, rounds = 5;
const sha1 = data => createHash('sha1').update(data).digest('hex');
const objects = {}, files = new Map();
for (let i = 0; i < count; i++) {
  const data = Buffer.alloc(16 * 1024);
  data.writeUInt32LE(i);
  const hash = sha1(data);
  objects['asset-' + i] = { hash, size: data.length };
  files.set('/' + hash.slice(0, 2) + '/' + hash, data);
}

async function benchmark() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'craft-benchmark-'));
  let requests = 0;
  const server = http.createServer((req, res) => {
    const data = files.get(req.url);
    if (!data) return res.writeHead(404).end();
    if (req.url.split('/').length === 3) requests++;
    setTimeout(() => res.end(data), delay);
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    function add(name, data) {
      files.set('/' + name, data);
      return { url: base + '/' + name, size: data.length, sha1: sha1(data) };
    }
    const jar = Buffer.alloc(22); // Empty ZIP
    jar.writeUInt32LE(0x06054b50);
    const version = add('version', Buffer.from(JSON.stringify({
      id: 'bench', type: 'release', mainClass: 'example.Main', minecraftArguments: '--demo',
      time: '2024-01-01T00:00:00Z', releaseTime: '2024-01-01T00:00:00Z', libraries: [],
      downloads: { client: add('client', jar) }, assets: 'bench',
      assetIndex: { id: 'bench', ...add('index', Buffer.from(JSON.stringify({ objects }))) },
    })));
    const times = { cold: [], warm: [] };
    for (let round = 1; round <= rounds; round++) {
      const root = path.join(dir, String(round));
      await fs.mkdir(root);
      for (const name of ['cold', 'warm']) {
        const job = new InstallJob({ dataDir: dir, config: { mode: 'official' } });
        job.catalog.version = async () => version;
        job.net.urls = url => [base + new URL(url).pathname];
        requests = 0;
        const start = performance.now();
        await job.run({ root, minecraft: 'bench', name });
        const ms = Math.round(performance.now() - start);
        assert.equal(requests, name === 'cold' ? count : 0);
        times[name].push(ms);
        console.log(round, name, ms, 'ms,', requests, 'asset requests');
      }
      await fs.rm(root, { recursive: true, force: true });
    }
    for (const [name, values] of Object.entries(times)) {
      console.log(name, 'median', values.sort((a, b) => a - b)[Math.floor(rounds / 2)], 'ms');
    }
  } finally {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
}
benchmark().catch(error => { console.error(error); process.exitCode = 1; });
