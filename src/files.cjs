const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function versionName(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 70 || /[<>:"/\\|?*\x00-\x1f]/.test(value) || /[. ]$/.test(value) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value) || value === '.' || value === '..') throw new Error('版本名称无效：请勿使用路径、Windows 保留名称或特殊字符。');
  return value;
}
function within(root, relative) {
  if (typeof relative !== 'string' || /[\x00-\x1f<>:"|?*\\]/.test(relative) || path.isAbsolute(relative) || relative.split('/').some(p => /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p) || p !== '..' && p !== '.' && /[. ]$/.test(p))) throw new Error('下载清单含不安全的文件路径。');
  const dest = path.resolve(root, relative);
  if (dest !== path.resolve(root) && !dest.startsWith(path.resolve(root) + path.sep)) throw new Error('下载清单中的路径越出了目标目录。');
  return dest;
}
async function noSymlinks(root, dest) {
  const base = path.resolve(root), end = path.resolve(dest);
  if (end !== base && !end.startsWith(base + path.sep)) throw new Error('目标不在允许的目录中。');
  let p = base, stat;
  for (const part of ['', ...path.relative(base, end).split(path.sep)]) {
    if (part) p = path.join(p, part);
    stat = await fs.lstat(p).catch(e => { if (e.code !== 'ENOENT') throw e; });
    if (!stat) return; // Descendants of a missing directory cannot exist yet.
    if (stat.isSymbolicLink()) throw new Error(`为避免写错位置，不能写入链接或联接目录：${p}`);
  }
  return stat;
}
async function exists(p) { return fs.stat(p).then(() => true, () => false); }
async function removeTemporaryFile(p) {
  for (let attempt = 0; ; attempt++) {
    try { await fs.unlink(p); return; }
    catch (e) {
      if (e.code === 'ENOENT') return;
      if (attempt === 6 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(e.code)) throw e;
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
}
async function hashFile(p, algorithm = 'sha1') {
  const hash = crypto.createHash(algorithm);
  for await (const chunk of createReadStream(p)) hash.update(chunk);
  return hash.digest('hex');
}
async function validFile(p, { sha1, sha256, md5, size } = {}) {
  const s = await fs.stat(p).catch(() => null);
  if (!s?.isFile() || (size >= 0 && s.size !== size)) return false;
  const hash = sha256 || sha1 || md5;
  return hash ? (await hashFile(p, sha256 ? 'sha256' : sha1 ? 'sha1' : 'md5')) === hash.toLowerCase() : s.size > 0;
}
async function writeJson(p, value) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  const temp = p + '.tmp'; await fs.writeFile(temp, JSON.stringify(value, null, 2)); await fs.rename(temp, p);
}
async function walk(root) {
  const out = [];
  async function visit(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`发现不允许的链接：${p}`);
      if (entry.isDirectory()) await visit(p); else if (entry.isFile()) out.push(p);
    }
  }
  await visit(root); return out;
}
module.exports = { versionName, within, noSymlinks, exists, hashFile, validFile, writeJson, walk, removeTemporaryFile };
