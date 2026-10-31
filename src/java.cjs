const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { open, readAllEntries, openEntryReadStream } = require('@xmcl/unzip');
const { pipeline } = require('node:stream/promises');
const { createWriteStream } = require('node:fs');
const { within, exists, writeJson, walk } = require('./files.cjs');
const { parallel } = require('./network.cjs');
const JAVA_INDEX = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
function javaMajor(version) { const v = version.replace(/^1\./, ''); return Number.parseInt(v); }
async function inspectJava(executable) {
  try {
    const r = await exec(executable, ['-version'], { windowsHide: true, timeout: 10000 });
    const v = (r.stderr + r.stdout).match(/version\s+"([^"]+)"/);
    return v ? { path: executable, major: javaMajor(v[1]), version: v[1] } : null;
  } catch { return null; }
}
async function ensureJava(major, dataDir, net, { javaPath, log = () => {} } = {}) {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  const candidates = [javaPath, process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', exe), exe].filter(Boolean);
  const bases = [path.join(dataDir, 'runtimes'), ...(process.platform === 'win32' ? [process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Java'), process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Eclipse Adoptium')] : ['/usr/lib64/jvm', '/usr/lib/jvm'])].filter(Boolean);
  for (const root of bases) {
    const dirs = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const d of dirs.filter(d => d.isDirectory() || d.isSymbolicLink())) {
      candidates.push(path.join(root, d.name, 'bin', exe));
      for (const sub of await fs.readdir(path.join(root, d.name), { withFileTypes: true }).catch(() => [])) if (sub.isDirectory()) candidates.push(path.join(root, d.name, sub.name, 'bin', exe));
    }
  }
  for (const candidate of [...new Set(candidates)]) { const info = await inspectJava(candidate); if (info?.major === major && !(major === 8 && /(?:1\.8\.0_|8u)(\d+)/.test(info.version) && Number(RegExp.$1) < 60)) { log(`安装器使用 Java ${info.version}`); return info.path; } }
  log(`未发现适合安装器的 Java ${major}，正在获取独立运行环境。`);
  const runtime = path.join(dataDir, 'runtimes', `java-${major}-${process.platform}-${process.arch}`);
  try {
    const index = await net.json(JAVA_INDEX);
    const target = index[process.platform === 'win32' ? 'windows-x64' : 'linux'];
    const choices = Object.values(target || {}).flat().filter(x => javaMajor(x.version?.name || '') === major && !(major === 8 && /8u(\d+)/.test(x.version.name) && Number(RegExp.$1) < 60));
    const selected = choices.sort((a, b) => b.version.released.localeCompare(a.version.released))[0];
    if (!selected) throw new Error('Mojang 未提供匹配的安装器 Java。');
    const manifestPath = path.join(runtime, 'runtime-manifest.json');
    await net.download(selected.manifest.url, manifestPath, selected.manifest);
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    const entries = Object.entries(manifest.files);
    await parallel(entries.filter(([, v]) => v.type === 'file'), async ([name, entry]) => {
      const dest = within(runtime, name); await net.download(entry.downloads.raw.url, dest, entry.downloads.raw);
      if (entry.executable && process.platform !== 'win32') await fs.chmod(dest, 0o755);
    });
    for (const [name, entry] of entries.filter(([, v]) => v.type === 'link')) {
      const dest = within(runtime, name), source = within(runtime, path.posix.normalize(path.posix.join(path.posix.dirname(name), entry.target)));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      if (!await exists(dest)) await fs.copyFile(source, dest);
    }
    const java = path.join(runtime, 'bin', exe), info = await inspectJava(java);
    if (!info || info.major !== major) throw new Error('下载的 Java 无法运行或版本不匹配。');
    return java;
  } catch (e) { net.signal?.throwIfAborted(); log(`Mojang Java 获取未完成：${e.message}；尝试 Eclipse Adoptium。`); }
  if (process.platform !== 'win32') throw new Error(`请为安装验证提供 Java ${major}，当前环境没有可用运行环境。`);
  const assets = await net.json(`https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`);
  const pack = assets[0]?.binary?.package;
  if (!pack?.link || !pack?.checksum || !pack.name.endsWith('.zip')) throw new Error(`没有找到 Java ${major} Windows x64 运行环境。`);
  const zipPath = path.join(dataDir, 'runtimes', `java-${major}.zip`);
  await net.download(pack.link, zipPath, { sha256: pack.checksum, size: pack.size });
  const zip = await open(zipPath, { autoClose: false });
  try {
    const entries = await readAllEntries(zip);
    let size = 0;
    for (const e of entries) {
      const dest = within(runtime, e.fileName); size += e.uncompressedSize;
      if (size > 1024 * 1024 * 1024 || ((e.externalFileAttributes >>> 16) & 0xf000) === 0xa000) throw new Error('Java 压缩包不符合预期。');
      if (e.fileName.endsWith('/')) await fs.mkdir(dest, { recursive: true });
      else { await fs.mkdir(path.dirname(dest), { recursive: true }); await pipeline(await openEntryReadStream(zip, e), createWriteStream(dest), { signal: net.signal }); }
    }
  } finally { zip.close(); }
  const java = (await walk(runtime)).find(p => p.endsWith(path.join('bin', 'java.exe')));
  const info = java && await inspectJava(java);
  if (!info || info.major !== major) throw new Error('Java 下载完成，但运行验证失败。');
  await writeJson(path.join(runtime, 'ready.json'), info); return java;
}
module.exports = { ensureJava, inspectJava, javaMajor };
