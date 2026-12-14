const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const xmcl = require('@xmcl/installer');
const { Version } = require('@xmcl/core');
const { open, readAllEntries } = require('@xmcl/unzip');
const { Network, parallel, ASSET_CONCURRENCY } = require('./network.cjs');
const { Catalog } = require('./catalog.cjs');
const { ensureJava } = require('./java.cjs');
const { inspectRoot } = require('./directories.cjs');
const { versionName, within, noSymlinks, exists, hashFile, validFile, writeJson, walk, removeTemporaryFile } = require('./files.cjs');
const WINDOWS = { name: 'windows', version: '10.0.19045', arch: 'x64' };
function validateCombination(c, mc) {
  if (['forge', 'neoforge', 'fabric'].filter(k => c[k]).length > 1) throw new Error('Forge、NeoForge、Fabric 只能选择一个。');
  if (c.liteloader && (c.fabric || c.neoforge || !/^1\.(?:[0-9]|1[012])(?:\.|$)/.test(mc))) throw new Error('LiteLoader 只可用于对应的旧版游戏，并且不能与 Fabric、NeoForge 同装。');
  if (c.optifine && c.neoforge) throw new Error('OptiFine 不能与 NeoForge 自动组合安装。');
  if (c.fabricapi && !c.fabric) throw new Error('Fabric API 需要 Fabric。');
  if (c.optifabric && (!c.fabric || !c.optifine)) throw new Error('OptiFabric 需要同时选择 Fabric 和 OptiFine。');
  if (c.fabric && c.optifine && !c.optifabric) throw new Error('Fabric 与 OptiFine 组合需要选择兼容的 OptiFabric。');
  for (const k of Object.keys(c)) if (!['forge', 'neoforge', 'fabric', 'fabricapi', 'optifine', 'optifabric', 'liteloader'].includes(k)) throw new Error('未知安装组件。');
}
function mergeVersion(parent, child) {
  const out = { ...parent, ...child }, libs = new Map();
  for (const lib of [...(parent.libraries || []), ...(child.libraries || [])]) {
    const split = lib.name.split(':'); const key = [split[0], split[1], ...split.slice(3)].join(':') + (lib.natives ? ':native' : '') + (lib.rules ? JSON.stringify(lib.rules) : ''); libs.set(key, lib);
  }
  out.libraries = [...libs.values()];
  if (parent.arguments || child.arguments) out.arguments = { game: [...(parent.arguments?.game || []), ...(child.arguments?.game || [])], jvm: [...(parent.arguments?.jvm || []), ...(child.arguments?.jvm || [])] };
  if (parent.minecraftArguments || child.minecraftArguments) out.minecraftArguments = Version.mixinArgumentString(child.minecraftArguments || '', parent.minecraftArguments || '');
  delete out.inheritsFrom; return out;
}
async function flatten(stage, id, seen = new Set()) {
  versionName(id); if (seen.has(id)) throw new Error('版本继承出现循环。'); seen.add(id);
  const json = JSON.parse(await fs.readFile(path.join(stage, 'versions', id, id + '.json'), 'utf8'));
  if (!json.inheritsFrom) return json;
  return mergeVersion(await flatten(stage, json.inheritsFrom, seen), json);
}
async function checkArchive(p) { const zip = await open(p, { autoClose: false }); try { await readAllEntries(zip); } finally { zip.close(); } }
async function copyLegacyAsset(stage, src, relative) {
  const target = within(stage, relative);
  if (await noSymlinks(stage, target)) return;
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(src, target, require('node:fs').constants.COPYFILE_EXCL);
}
class InstallJob extends EventEmitter {
  constructor({ dataDir, config = {}, platform = WINDOWS, javaPath, proxy } = {}) {
    super(); this.dataDir = dataDir; this.platform = platform; this.javaPath = javaPath;
    this.controller = new AbortController(); this.logs = []; this.state = { status: 'working', phase: '准备安装', completed: 0, total: 0, bytes: 0, logs: [] }; this.lastEmit = 0;
    this.net = new Network(config, { signal: this.controller.signal, proxy, log: s => this.log(s), progress: p => this.update(p) });
    this.catalog = new Catalog(this.net); this.children = new Set();
  }
  log(message) { this.logs.push(`${new Date().toLocaleTimeString('zh-CN', { hour12: false })}  ${message}`); if (this.logs.length > 500) this.logs.shift(); this.update({ logs: this.logs.slice(-100) }, true); }
  update(values, force = false) { Object.assign(this.state, values); if (force || Date.now() - this.lastEmit > 150) { this.lastEmit = Date.now(); this.emit('progress', { ...this.state }); } }
  phase(name, total = 0) { this.log(name); this.update({ phase: name, completed: 0, total, file: '' }, true); }
  async cancel() { if (this.committing || this.finishing) return false; this.controller.abort(new Error('用户取消了下载。')); for (const p of this.children) p.kill(); if (this.task) await this.task.cancel(5000).catch(() => {}); return true; }
  async finish(outcome, { lock, cleanStage = false } = {}) {
    this.finishing = true;
    this.update({ phase: '正在清理下载任务，请稍候', cancellable: false }, true);
    const warnings = [...this.net.warnings];
    const attempt = async (label, action) => {
      try { await action(); }
      catch (e) { const message = `${label}：${e.code || e.message}`; warnings.push(message); this.log(message); }
    };
    await attempt('关闭下载连接失败', () => this.net.close());
    // Windows antivirus/indexers can briefly hold files after a download.
    // Keep retries bounded, and expose persistent failures instead of hiding them.
    const remove = target => fs.rm(target, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
    if (cleanStage) await attempt(`下载缓存暂未清理（${this.stage}）`, () => remove(this.stage));
    if (lock) {
      await attempt('关闭安装锁失败', () => lock.close());
      await attempt(`安装锁暂未清理，请正常关闭本工具后重试（${this.lockPath}）`, () => removeTemporaryFile(this.lockPath));
    }
    if (outcome.status === 'success') this.log(outcome.name ? '安装完成。回到 PCL2 → 版本选择 → 刷新，即可选择新版本。' : '文件已保存。');
    await attempt('保存任务日志失败', async () => {
      await fs.mkdir(this.dataDir, { recursive: true });
      await fs.writeFile(path.join(this.dataDir, 'last-install.log'), this.logs.join('\n'));
    });
    this.committing = false;
    this.update({ ...outcome, cancellable: false, warning: warnings.length ? '部分收尾操作未完成：\n' + warnings.join('\n') : '' }, true);
  }
  async taskRun(task) {
    this.controller.signal.throwIfAborted(); this.task = task;
    try { return await task.startAndWait({ onStart: t => { if (t.name === 'postProcess') this.log('正在运行组件安装处理器'); }, onUpdate: (t, size) => { this.net.bytes += Math.max(size, 0); this.update({ bytes: this.net.bytes, file: path.basename(t.to || t.name) }); } }); }
    finally { this.task = null; }
  }
  async download(url, relative, info = {}, options = {}) {
    const dest = within(this.stage, relative); await noSymlinks(this.stage, dest);
    const reuse = within(this.root, relative);
    await this.net.download(url, dest, info, { reuse, validate: /\.(jar|zip)$/i.test(relative) ? checkArchive : undefined, ...options }); return dest;
  }
  async libraries(id) {
    const resolved = await Version.parse(this.stage, id, this.platform);
    this.phase('下载并校验游戏支持库', resolved.libraries.length); let done = 0;
    await parallel(resolved.libraries, async lib => {
      const info = lib.download; const rel = 'libraries/' + info.path, dest = within(this.stage, rel);
      if (!await validFile(dest, info)) {
        if (!info.url && await exists(dest)) { await checkArchive(dest); }
        else {
          const url = info.url || 'https://libraries.minecraft.net/' + info.path;
          await this.download(url, rel, { ...info, size: info.size > 0 ? info.size : undefined });
          if (!info.sha1) await checkArchive(dest);
        }
      }
      this.update({ completed: ++done });
    });
    return resolved;
  }
  async assets(version) {
    const shared = new Map();
    if (!version.assetIndex) { this.log('此版本没有资源索引。'); return shared; }
    versionName(version.assetIndex.id);
    const indexPath = await this.download(version.assetIndex.url, `assets/indexes/${version.assetIndex.id}.json`, version.assetIndex);
    const index = JSON.parse(await fs.readFile(indexPath, 'utf8'));
    if (!index.objects || typeof index.objects !== 'object') throw new Error('资源索引格式不正确。');

    // Several logical names may point at the same object and hence the same .part file.
    const entries = Object.entries(index.objects), objects = new Map();
    for (const [name, info] of entries) {
      if (typeof info?.hash !== 'string' || !/^[a-f0-9]{40}$/.test(info.hash)) throw new Error('资源清单含错误的校验值。');
      const group = objects.get(info.hash);
      if (group) {
        if (group.size !== info.size) throw new Error('资源清单中同一文件的大小不一致。');
        group.names.push(name);
      } else objects.set(info.hash, { hash: info.hash, size: info.size, names: [name] });
    }
    const legacy = index.virtual || index.map_to_resources;
    this.phase('下载并校验游戏资源', entries.length);
    let done = 0;
    await parallel([...objects.values()], async ({ hash, size, names }) => {
      this.controller.signal.throwIfAborted();
      const key = hash.slice(0, 2) + '/' + hash, rel = 'assets/objects/' + key;
      const info = { sha1: hash, size };
      if (!legacy && await exists(path.join(this.root, rel))) {
        // Nothing consumes these objects until commit. Verify them in place during preflight.
        shared.set(path.join(this.stage, rel), info);
      } else {
        const dest = await this.download('https://resources.download.minecraft.net/' + key, rel, info, legacy ? {} : { reuse: undefined });
        if (legacy) for (const name of names) {
          this.controller.signal.throwIfAborted();
          if (index.virtual) await copyLegacyAsset(this.stage, dest, `assets/virtual/${version.assetIndex.id}/${name}`);
          if (index.map_to_resources) await copyLegacyAsset(this.stage, dest, `instance-resources/${name}`);
        }
      }
      done += names.length;
      this.update({ completed: done });
    }, ASSET_CONCURRENCY);
    return shared;
  }
  async run(request) {
    let lock, outcome;
    try {
      this.root = (await inspectRoot(request.root)).path;
      const name = versionName(request.name), mc = versionName(request.minecraft), components = request.components || {};
      validateCombination(components, mc);
      const output = path.join(this.root, 'versions', name); await noSymlinks(this.root, output);
      const entries = await fs.readdir(path.join(this.root, 'versions')).catch(() => []);
      if (entries.some(x => x.toLowerCase() === name.toLowerCase())) throw new Error('同名版本已存在。这里只安装新版本，请换一个名称。');
      await fs.mkdir(path.join(this.root, '.pcl-download'), { recursive: true }); await noSymlinks(this.root, path.join(this.root, '.pcl-download'));
      const lockPath = path.join(this.root, '.pcl-download', 'install.lock');
      this.lockPath = lockPath;
      try { lock = await fs.open(lockPath, 'wx'); await lock.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() })); }
      catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const owner = await fs.readFile(lockPath, 'utf8').then(JSON.parse).catch(() => ({}));
        let alive = true; try { if (owner.pid) process.kill(owner.pid, 0); else alive = false; } catch (e) { alive = e.code !== 'ESRCH'; }
        if (alive) throw new Error('这个游戏目录有另一个安装任务正在运行，请等它结束。');
        await fs.rm(lockPath); lock = await fs.open(lockPath, 'wx'); await lock.writeFile(JSON.stringify({ pid: process.pid, at: Date.now() }));
      }
      const key = crypto.createHash('sha256').update(JSON.stringify({ name, mc, components: Object.fromEntries(Object.entries(components).sort(([a], [b]) => a.localeCompare(b))), platform: this.platform })).digest('hex').slice(0, 20);
      this.stage = path.join(this.root, '.pcl-download', key); await noSymlinks(this.root, this.stage); await fs.mkdir(this.stage, { recursive: true });
      this.update({ name, root: this.root, output }, true);
      this.phase('获取 Minecraft 安装清单');
      const entry = await this.catalog.version(mc);
      const jsonPath = await this.download(entry.url, `versions/${mc}/${mc}.json`, { sha1: entry.sha1 });
      const base = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
      if (base.id !== mc || !base.downloads?.client?.url) throw new Error('版本清单没有匹配的游戏本体下载信息。');
      const selected = {};
      await parallel(Object.entries(components), async ([kind, id]) => {
        if (id) selected[kind] = await this.catalog.chosen(kind, mc, id);
      });
      this.phase('下载 Minecraft 本体');
      const clientFiles = [[base.downloads.client, `versions/${mc}/${mc}.jar`]];
      const logging = base.logging?.client?.file;
      if (logging) clientFiles.push([logging, 'assets/log_configs/' + versionName(logging.id)]);
      await parallel(clientFiles, ([info, rel]) => this.download(info.url, rel, info));
      let id = mc;
      let java;
      const forgeNeedsJava = selected.forge && !(mc.startsWith('1.') && Number(mc.split('.')[1]) <= 12);
      if (forgeNeedsJava || selected.neoforge || (selected.optifine && !selected.fabric)) {
        this.phase('准备组件安装所需的 Java');
        java = await ensureJava(base.javaVersion?.majorVersion || 8, this.dataDir, this.net, { javaPath: this.javaPath, log: s => this.log(s) });
      }
      const options = {
        java, dispatcher: this.net.dispatcher,
        libraryHost: lib => this.net.urls(lib.download.url || 'https://libraries.minecraft.net/' + lib.download.path),
        mavenHost: this.net.config.mode === 'official' ? [] : [this.net.config.mirror + '/maven'],
        spawn: (command, args, options = {}) => {
          this.controller.signal.throwIfAborted(); const p = spawn(command, args, { ...options, windowsHide: true }); this.children.add(p); p.on('exit', () => this.children.delete(p)); return p;
        },
        onPostProcessSuccess: () => this.log('组件安装处理器执行完成'),
      };
      if (selected.forge) {
        this.phase('安装 Forge'); const v = selected.forge;
        const sha = (await this.net.text(v.url + '.sha1')).trim().split(/\s/)[0]; if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error('Forge 官方校验值无效。');
        await this.download(v.url, 'libraries/' + v.path, { sha1: sha });
        const forgeVersion = /^1\.[78](?:\.|$)/.test(mc) ? v.id.slice(mc.length + 1).replace(new RegExp('-' + mc.replaceAll('.', '\\.') + '$'), '') : v.id;
        id = await this.taskRun(xmcl.installForgeTask({ mcversion: mc, version: forgeVersion, installer: { path: v.url, sha1: sha } }, this.stage, options));
      }
      if (selected.neoforge) {
        this.phase('安装 NeoForge'); const v = selected.neoforge;
        const sha = (await this.net.text(v.url + '.sha1')).trim().split(/\s/)[0]; if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error('NeoForge 官方校验值无效。');
        await this.download(v.url, `libraries/net/neoforged/${v.project}/${v.id}/${v.project}-${v.id}-installer.jar`, { sha1: sha });
        id = await this.taskRun(xmcl.installNeoForgedTask(v.project, v.id, this.stage, options));
      }
      if (selected.fabric) {
        this.phase('安装 Fabric');
        const profile = await this.net.json(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(selected.fabric.id)}/profile/json`);
        id = versionName(`${mc}-fabric-${selected.fabric.id}`); profile.id = id;
        if (profile.inheritsFrom !== mc) throw new Error('Fabric 安装描述与所选游戏不匹配。');
        await writeJson(path.join(this.stage, 'versions', id, id + '.json'), profile);
      }
      if (selected.liteloader) {
        this.phase('安装 LiteLoader'); id = await xmcl.installLiteloader(selected.liteloader.artifact, this.stage, { inheritsFrom: id });
      }
      const extra = path.join(this.stage, 'instance-mods');
      if (selected.optifine) {
        this.phase('下载并安装 OptiFine'); const v = selected.optifine;
        const p = await this.download('https://optifine.net/', 'installers/' + v.filename, {}, { urls: await this.catalog.optifineUrls(v) }); await checkArchive(p);
        const minor = Number(mc.split('.')[1]);
        if (selected.fabric || selected.forge && minor >= 13) { await fs.mkdir(extra, { recursive: true }); await fs.copyFile(p, path.join(extra, v.filename)); }
        else id = await this.taskRun(xmcl.installOptifineTask(p, this.stage, { ...options, inheritsFrom: id, useForgeTweaker: !!selected.forge }));
      }
      for (const kind of ['fabricapi', 'optifabric']) if (selected[kind]) {
        this.phase(`下载 ${kind === 'fabricapi' ? 'Fabric API' : 'OptiFabric'}`);
        const v = selected[kind], f = v.file;
        if (!f) throw new Error('配套组件缺少下载信息。');
        const dest = within(extra, versionName(f.filename));
        await this.net.download(f.url, dest, { sha1: f.hashes?.sha1, size: f.size }, { validate: checkArchive });
      }
      this.controller.signal.throwIfAborted();
      const resolved = await this.libraries(id);
      const sharedAssets = await this.assets(base);
      this.phase('生成 PCL2 可识别的独立版本');
      const finalJson = await flatten(this.stage, id); finalJson.id = name; finalJson.clientVersion = mc;
      delete finalJson.jar; delete finalJson.inheritsFrom;
      const finalDir = path.join(this.stage, 'ready-version'); await fs.mkdir(finalDir, { recursive: true });
      await writeJson(path.join(finalDir, name + '.json'), finalJson);
      // Legacy Forge rewrites its own version JAR. Keep that result instead of the vanilla base JAR.
      const gameJar = path.join(this.stage, 'versions', resolved.minecraftVersion || mc, (resolved.minecraftVersion || mc) + '.jar');
      const idJar = path.join(this.stage, 'versions', id, id + '.jar');
      await fs.copyFile(await exists(idJar) ? idJar : await exists(gameJar) ? gameJar : path.join(this.stage, 'versions', mc, mc + '.jar'), path.join(finalDir, name + '.jar'));
      if (await exists(extra)) await fs.cp(extra, path.join(finalDir, 'mods'), { recursive: true });
      if (await exists(path.join(this.stage, 'instance-resources'))) await fs.cp(path.join(this.stage, 'instance-resources'), path.join(finalDir, 'resources'), { recursive: true });
      await fs.mkdir(path.join(finalDir, 'PCL'), { recursive: true });
      await fs.writeFile(path.join(finalDir, 'PCL', 'Setup.ini'), 'VersionArgumentIndie:1\r\nVersionArgumentIndieV2:True\r\n');
      this.phase('核对文件并提交安装'); this.controller.signal.throwIfAborted();
      const staged = [...await walk(path.join(this.stage, 'assets')), ...await walk(path.join(this.stage, 'libraries'))];
      // A resumed job can have a staged file for an object that is now shared.
      const files = [...new Set([...staged.filter(p => !p.endsWith('.part')), ...sharedAssets.keys()])];
      const copies = [];
      this.update({ total: files.length, completed: 0 }, true);
      let checked = 0;
      await parallel(files, async src => {
        this.controller.signal.throwIfAborted();
        const relative = path.relative(this.stage, src), dest = path.join(this.root, relative);
        const current = await noSymlinks(this.root, dest);
        const expected = sharedAssets.get(src);
        if (expected || current) {
          const matches = expected ? await validFile(dest, expected) : await hashFile(dest) === await hashFile(src);
          if (!matches) throw new Error(`共享文件与现有内容不同，为保护已有游戏已停止安装：${relative}`);
        } else copies.push([src, dest]);
        this.update({ completed: ++checked, file: path.basename(src) });
      });
      this.controller.signal.throwIfAborted();
      this.committing = true; this.update({ phase: '写入游戏目录，请稍候', cancellable: false, total: copies.length, completed: 0 }, true);
      let done = 0;
      await parallel(copies, async ([src, dest]) => {
        await fs.mkdir(path.dirname(dest), { recursive: true });
        try { await fs.copyFile(src, dest, require('node:fs').constants.COPYFILE_EXCL); }
        catch (e) { if (e.code !== 'EEXIST' || await hashFile(dest) !== await hashFile(src)) throw e; }
        this.update({ completed: ++done });
      }, 4);
      await fs.mkdir(path.dirname(output), { recursive: true });
      if (await exists(output)) throw new Error('提交时发现同名版本，已停止，未覆盖。');
      await fs.rename(finalDir, output);
      outcome = { status: 'success', phase: '安装完成', name, output, completed: 1, total: 1 };
      return { output, name };
    } catch (e) {
      this.log(e.message || String(e)); outcome = { status: this.controller.signal.aborted ? 'cancelled' : 'error', phase: this.controller.signal.aborted ? '下载已取消，可重新开始续传' : '安装未完成', error: e.message || String(e) }; throw e;
    } finally {
      await this.finish(outcome, { lock, cleanStage: outcome.status === 'success' });
    }
  }
  async saveFile({ minecraft, kind, component, destination }) {
    let outcome;
    try {
      const mc = versionName(minecraft); this.phase('准备另存为下载');
      let url, info = {}, filename, urls;
      if (kind === 'server' || kind === 'client') {
        const v = await this.catalog.version(mc), json = await this.net.json(v.url); info = json.downloads?.[kind]; if (!info?.url) throw new Error('该版本没有提供此类文件。'); url = info.url; filename = `minecraft-${kind}-${mc}.jar`;
        if (kind === 'client') {
          destination = within(destination, mc); filename = mc + '.jar';
          const metadata = within(destination, mc + '.json'); await noSymlinks(path.dirname(destination), metadata);
          await this.net.download(v.url, metadata, { sha1: v.sha1 }, { overwrite: false });
        }
      } else {
        const v = await this.catalog.chosen(kind, mc, component);
        if (kind === 'optifine') { urls = await this.catalog.optifineUrls(v); url = urls[0]; filename = v.filename; }
        else if (kind === 'fabric') {
          const list = await this.net.json('https://meta.fabricmc.net/v2/versions/installer'); const latest = list[0]; url = latest.url; filename = `fabric-installer-${latest.version}.jar`;
        } else if (kind === 'liteloader') {
          const legacy = { '1.7.10': '04', '1.7.2': '04', '1.6.4': '01', '1.6.2': '04', '1.5.2': '01' };
          filename = `liteloader-installer-${mc}${['1.8', '1.9'].includes(mc) ? '.0' : ''}-${legacy[mc] || '00-SNAPSHOT'}.jar`;
          url = legacy[mc] ? `https://dl.liteloader.com/redist/${mc}/${filename}` : `https://jenkins.liteloader.com/job/LiteLoaderInstaller%20${mc}/lastSuccessfulBuild/artifact/${mc === '1.8' ? 'ant/dist/' : 'build/libs/'}${filename}`;
        }
        else if (v.file) { url = v.file.url; info = { sha1: v.file.hashes?.sha1, size: v.file.size }; filename = v.file.filename; }
        else { url = v.url; filename = new URL(url).pathname.split('/').pop(); const sha = (await this.net.text(url + '.sha1')).trim().split(/\s/)[0]; if (/^[a-f0-9]{40}$/i.test(sha)) info.sha1 = sha; }
      }
      const dest = within(destination, versionName(filename)); await noSymlinks(destination, dest);
      this.phase('下载 ' + filename); await this.net.download(url, dest, info, { urls, overwrite: false, validate: checkArchive });
      if (kind === 'server') {
        const bat = path.join(destination, `启动服务端-${mc}.bat`);
        if (!await exists(bat)) await fs.writeFile(bat, `@echo off\r\ncd /d "%~dp0"\r\njava -Xms1G -Xmx2G -jar "${filename}" nogui\r\npause\r\n`, { flag: 'wx' });
      }
      outcome = { status: 'success', phase: '文件已保存', output: dest }; return dest;
    } catch (e) { this.log(e.message); outcome = { status: this.controller.signal.aborted ? 'cancelled' : 'error', phase: '下载未完成', error: e.message }; throw e; }
    finally { await this.finish(outcome); }
  }
}
module.exports = { InstallJob, validateCombination, mergeVersion, flatten, WINDOWS };
