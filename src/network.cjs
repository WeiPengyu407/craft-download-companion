const fs = require('node:fs/promises');
const path = require('node:path');
const { request, EnvHttpProxyAgent, interceptors } = require('undici');
const { validFile, removeTemporaryFile } = require('./files.cjs');
const MIRROR = 'https://bmclapi2.bangbang93.com';
const ASSET_CONCURRENCY = 16;
const CONNECTION_ERRORS = new Set([
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH', 'EHOSTUNREACH', 'EAI_AGAIN', 'ENOTFOUND',
]);
function discardUnreadBody(body) {
  // An unread Undici stream can block close(), and destroying it emits an abort error.
  body.once('error', () => {});
  body.destroy();
}
function officialUrl(value) {
  const u = new URL(value);
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('下载地址必须是 HTTP(S)，且不得含用户名和密码。');
  if (u.hostname === 'files.minecraftforge.net' && u.pathname.startsWith('/maven/')) { u.hostname = 'maven.minecraftforge.net'; u.pathname = u.pathname.slice(6); }
  if (u.hostname.endsWith('mojang.com') || u.hostname.endsWith('minecraft.net') || u.hostname.endsWith('forgecdn.net') || u.hostname.endsWith('minecraftforge.net') || u.hostname === 'dl.liteloader.com') u.protocol = 'https:';
  return u.href;
}
function mirrorUrl(value, mirror = MIRROR) {
  const u = new URL(officialUrl(value)), base = mirror.replace(/\/$/, '');
  if (['piston-meta.mojang.com', 'launchermeta.mojang.com', 'piston-data.mojang.com', 'launcher.mojang.com'].includes(u.hostname)) return base + u.pathname + u.search;
  if (u.hostname === 'resources.download.minecraft.net') return base + '/assets' + u.pathname;
  if (['libraries.minecraft.net', 'maven.minecraftforge.net', 'maven.fabricmc.net'].includes(u.hostname)) return base + '/maven' + u.pathname;
  if (u.hostname === 'maven.neoforged.net') return base + '/maven' + u.pathname.replace(/^\/releases/, '');
  if (u.hostname === 'meta.fabricmc.net') return base + '/fabric-meta' + u.pathname;
  if (u.hostname === 'dl.liteloader.com' && u.pathname === '/versions/versions.json') return base + '/maven/com/mumfrey/liteloader/versions.json';
  if (u.hostname === 'dl.liteloader.com' && u.pathname.startsWith('/versions/')) return base + '/maven' + u.pathname.slice('/versions'.length);
  if (u.hostname === 'repo.mumfrey.com') return base + '/maven' + u.pathname.replace(/^\/content\/repositories\/[^/]+/, '');
  if (u.hostname === 'repo.spongepowered.org') return base + '/maven' + u.pathname.replace(/^\/(?:maven|repository\/[^/]+)/, '');
  return null;
}
function sourceUrls(value, config = {}) {
  const values = (Array.isArray(value) ? value : [value]).map(officialUrl);
  const mirrored = values.map(x => mirrorUrl(x, config.mirror || MIRROR)).filter(Boolean);
  if (config.mode === 'official') return [...new Set(values)];
  if (config.mode === 'mirror') return [...new Set([...mirrored, ...values])];
  return [...new Set([...values, ...mirrored])];
}
function validateConfig(config) {
  if (!['auto', 'official', 'mirror'].includes(config.mode)) throw new Error('未知下载源模式。');
  const u = new URL(config.mirror || MIRROR);
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('镜像地址需要是无查询参数的 HTTPS 地址。');
  return { mode: config.mode, mirror: u.href.replace(/\/$/, '') };
}
class Network {
  constructor(config = {}, { signal, log = () => {}, progress = () => {}, proxy } = {}) {
    this.config = { mode: 'auto', mirror: MIRROR, ...config }; this.signal = signal; this.log = log; this.progress = progress;
    this.dispatcher = new EnvHttpProxyAgent({ connections: ASSET_CONCURRENCY, connect: { timeout: 15000 }, ...(proxy ? { httpsProxy: proxy, httpProxy: proxy } : {}) }).compose(interceptors.redirect({ maxRedirections: 5 }));
    this.bytes = 0; this.warnings = []; this.assetMirrorUntil = 0;
    this.officialAssetSuccesses = 0;
  }
  urls(value) { return sourceUrls(value, this.config); }
  async response(url, { signal, headers = {} } = {}) {
    return request(officialUrl(url), { dispatcher: this.dispatcher, method: 'GET', headersTimeout: 20000, bodyTimeout: 30000, headers: { 'user-agent': 'CraftDownloadCompanion/0.1.0 (Minecraft installer)', 'accept-encoding': 'identity', ...headers }, signal: signal || this.signal });
  }
  async text(value, { json = false, urls, maxBytes = 64 * 1024 * 1024 } = {}) {
    const errors = [];
    for (const url of urls || this.urls(value)) {
      this.signal?.throwIfAborted();
      try {
        const res = await this.response(url);
        if (res.statusCode !== 200) { await res.body.dump(); throw new Error(`HTTP ${res.statusCode}`); }
        let size = 0; const chunks = [];
        for await (const chunk of res.body) { size += chunk.length; if (size > maxBytes) { res.body.destroy(); throw new Error('清单过大，已停止读取。'); } chunks.push(chunk); }
        const str = Buffer.concat(chunks).toString('utf8'); return json ? JSON.parse(str) : str;
      } catch (e) { if (this.signal?.aborted) throw e; errors.push(`${new URL(url).host}: ${e.message}`); this.log(`来源读取失败，尝试下一来源：${errors.at(-1)}`); }
    }
    throw new Error('无法获取在线清单。\n' + errors.join('\n'));
  }
  json(url, options = {}) { return this.text(url, { ...options, json: true }); }
  async cleanPart(part) {
    try { await removeTemporaryFile(part); }
    catch (e) {
      const message = `文件已保存，但下载临时文件暂未清理（${part}）：${e.code || e.message}`;
      this.warnings.push(message); this.log(message);
    }
  }
  async download(value, dest, info = {}, { urls, reuse, overwrite = true, validate } = {}) {
    this.signal?.throwIfAborted();
    if (!overwrite && !info.sha1 && !info.sha256 && !info.md5 && await fs.stat(dest).catch(() => null)) throw new Error(`同名文件已存在，缺少可靠校验值，未覆盖：${dest}`);
    if (await validFile(dest, info)) {
      try {
        if (validate) await validate(dest);
        if ((info.sha1 || info.sha256 || info.md5) && await validFile(dest + '.part', info).catch(() => false)) await this.cleanPart(dest + '.part');
        return;
      }
      catch (e) { if (!overwrite) throw e; await fs.rm(dest); }
    }
    if (!overwrite && await fs.stat(dest).catch(() => null)) throw new Error(`文件已存在且内容不同，不会覆盖：${dest}`);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    if (reuse && (info.sha1 || info.sha256 || info.md5) && await validFile(reuse, info)) { await fs.copyFile(reuse, dest); return; }
    const part = dest + '.part', fileName = path.basename(dest), errors = [];
    const sources = urls || this.urls(value);
    const [primary, mirror] = sources;
    const autoAsset = !urls && this.config.mode === 'auto' && info.sha1 && sources.length === 2
      && primary.startsWith('https://resources.download.minecraft.net/');
    const order = autoAsset && this.assetMirrorUntil > Date.now() ? [mirror, primary] : sources;
    let connectionFailures = 0, restart = false;
    for (const url of order) {
      const source = new URL(url).host;
      // A fallback can finish after another worker has already verified an official response.
      const officialSuccesses = this.officialAssetSuccesses;
      for (let attempt = 0; attempt < 2; attempt++) {
        this.signal?.throwIfAborted();
        try {
          let offset = (await fs.stat(part).catch(() => null))?.size || 0;
          if (restart || (!info.sha1 && !info.sha256 && !info.md5)) offset = 0;
          if (info.size > 0 && offset >= info.size) offset = 0;
          const res = await this.response(url, { headers: offset ? { range: `bytes=${offset}-` } : {} });
          // Keep the partial file until a full response can actually replace it.
          if (res.statusCode === 416 && offset) restart = true;
          if (![200, 206].includes(res.statusCode)) { await res.body.dump(); throw new Error(`HTTP ${res.statusCode}`); }
          if (res.statusCode === 206 && (!offset || !String(res.headers['content-range']).startsWith(`bytes ${offset}-`))) {
            discardUnreadBody(res.body);
            restart = true;
            throw new Error('服务器返回的续传位置不匹配。');
          }
          if (res.statusCode === 200) offset = 0;
          let file, written = offset;
          try { file = await fs.open(part, offset ? 'a' : 'w'); }
          catch (e) { discardUnreadBody(res.body); throw e; }
          restart = false;
          try {
            for await (const chunk of res.body) {
              this.signal?.throwIfAborted(); await file.writeFile(chunk); written += chunk.length; this.bytes += chunk.length;
              if (info.size > 0 && written > info.size) { res.body.destroy(); throw new Error('下载内容超出清单大小。'); }
              this.progress({ bytes: this.bytes, file: fileName, source });
            }
            await file.sync();
          } finally { await file.close(); }
          if (!await validFile(part, info)) { await fs.rm(part, { force: true }); throw new Error('文件校验失败，已丢弃错误内容。'); }
          if (validate) try { await validate(part); } catch (e) { await fs.rm(part, { force: true }); throw new Error('下载内容格式不正确：' + e.message); }
          if (overwrite) await fs.rename(part, dest);
          else { await fs.copyFile(part, dest, require('node:fs').constants.COPYFILE_EXCL); await this.cleanPart(part); }
          // Only promote a working mirror after both official attempts failed to connect.
          // One missing or corrupt object says nothing about the rest of the CDN.
          if (autoAsset && url === primary) {
            this.officialAssetSuccesses++;
            this.assetMirrorUntil = 0;
          }
          if (autoAsset && url === mirror && connectionFailures === 2
              && officialSuccesses === this.officialAssetSuccesses && this.assetMirrorUntil <= Date.now()) {
            this.assetMirrorUntil = Date.now() + 30000;
            this.log('官方资源服务器连接失败，接下来 30 秒优先使用已通过校验的镜像。');
          }
          return;
        } catch (e) {
          if (this.signal?.aborted) throw e;
          if (['ENOSPC', 'EACCES', 'EPERM', 'EEXIST'].includes(e.code)) throw e;
          if (url === primary && CONNECTION_ERRORS.has(e.code)) connectionFailures++;
          errors.push(`${source}: ${e.message}`); this.log(`下载重试 ${fileName}：${errors.at(-1)}`);
        }
      }
    }
    throw new Error(`下载失败：${fileName}\n${errors.join('\n')}`);
  }
  async close() { await this.dispatcher.close(); }
}
async function parallel(items, fn, concurrency = 8) {
  let cursor = 0, failure;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (!failure) { const i = cursor++; if (i >= items.length) break; try { await fn(items[i], i); } catch (e) { failure = e; } }
  }));
  if (failure) throw failure;
}
module.exports = { Network, MIRROR, ASSET_CONCURRENCY, officialUrl, mirrorUrl, sourceUrls, validateConfig, parallel };
