const path = require('node:path'); const fs = require('node:fs/promises');
const { InstallJob } = require('../src/installer.cjs');
const { Catalog } = require('../src/catalog.cjs'); const { Network } = require('../src/network.cjs');
(async () => {
  const mc = process.argv[2] || '1.20.1', kind = process.argv[3];
  const root = path.resolve(process.env.SMOKE_ROOT || 'work/integration/.minecraft'); await fs.mkdir(root, { recursive: true });
  const net = new Network(); const components = {};
  if (kind) for (const k of kind.split('+')) { const list = await new Catalog(net).components(k, mc); if (!list.length) throw new Error('No compatible component: ' + k); components[k] = list[0].id; }
  await net.close();
  const job = new InstallJob({ dataDir: path.resolve('work/integration/data'), platform: process.env.SMOKE_PLATFORM === 'linux' ? { name: 'linux', version: require('os').release(), arch: 'x64' } : undefined });
  let lastPhase = '', lastTime = 0;
  job.on('progress', s => { if (s.phase !== lastPhase || Date.now() - lastTime > 15000) { console.log(s.phase, `${s.completed}/${s.total}`, `${Math.round(s.bytes / 1048576)} MiB`, s.file || ''); lastPhase = s.phase; lastTime = Date.now(); } });
  const result = await job.run({ root, minecraft: mc, name: process.env.SMOKE_NAME || `${mc}${kind ? '-' + kind : ''}-验证`, components }); console.log(JSON.stringify(result));
})().catch(e => { console.error(e.stack); if (e.errors) console.error(e.errors); process.exitCode = 1; });
