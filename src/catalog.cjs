const { LiteloaderVersionList } = require('@xmcl/installer');
const { versionName } = require('./files.cjs');
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const fools = /^(2\.0|15w14a|1\.RV-Pre1|3D Shareware v1\.34|20w14infinite|22w13oneblockatatime|23w13a_or_b|24w14potato|25w14craftmine|26w14.*)$/;
function category(v) { return fools.test(v.id) ? 'fool' : v.type === 'release' ? 'release' : v.type === 'snapshot' ? 'snapshot' : 'old'; }
function xmlVersions(xml) { return [...xml.matchAll(/<version>([^<>]+)<\/version>/g)].map(x => x[1]).filter(v => /^[a-zA-Z0-9_.+-]+$/.test(v)); }
function descending(items) { return items.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true })); }
// Decode the Minecraft target from the Maven coordinate before comparing it.
// https://neoforged.net/news/26.1release/ and https://neoforged.net/news/26.1snapshots/
function neoForgeTarget(project, version) {
  if (project === 'forge') return /^(1\.20\.1)-\d+\.\d+\.\d+$/.exec(version)?.[1];
  const special = /^0\.(\d{2}w\d{2}[a-z]+)\.\d+(?:-beta)?$/.exec(version);
  if (special) return special[1];

  // Before 26.1 the leading "1." was omitted. A zero patch is implicit in both schemes.
  const legacy = /^(20|21)\.(\d+)\.\d+(?:-beta)?$/.exec(version);
  if (legacy) return `1.${legacy[1]}` + (legacy[2] === '0' ? '' : '.' + legacy[2]);

  const modern = /^(\d+)\.(\d+)\.(\d+)\.\d+(?:-beta|-alpha(?:\.\d+)?\+((?:snapshot|pre|rc)-\d+))?$/.exec(version);
  if (!modern || Number(modern[1]) < 26) return;
  const [, year, drop, patch, preview] = modern;
  return `${year}.${drop}` + (patch === '0' ? '' : '.' + patch) + (preview ? '-' + preview : '');
}
function curseFiles(html) {
  const files = new Map();
  // Parse embedded public page data as JSON; never evaluate page scripts.
  for (const match of html.matchAll(/self\.__next_f\.push\((\[.*?\])\)<\/script>/g)) {
    let frames; try { frames = JSON.parse(match[1]); } catch { continue; }
    for (const frame of frames.filter(x => typeof x === 'string')) {
      for (const occurrence of frame.matchAll(/"fileName"\s*:/g)) {
        const start = frame.lastIndexOf('{', occurrence.index); let depth = 0, quoted = false, escaped = false;
        for (let i = start; i < frame.length; i++) {
          const c = frame[i];
          if (quoted) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') quoted = false; }
          else if (c === '"') quoted = true;
          else if (c === '{') depth++;
          else if (c === '}' && --depth === 0) { try { const f = JSON.parse(frame.slice(start, i + 1)); if (Number.isInteger(f.id) && f.fileName && Array.isArray(f.gameVersions)) files.set(f.id, f); } catch {} break; }
        }
      }
    }
  }
  return [...files.values()];
}
class Catalog {
  constructor(net) { this.net = net; this.cache = new Map(); }
  async manifest(refresh = false) {
    if (refresh) this.cache.delete('manifest');
    if (!this.cache.has('manifest')) {
      const m = await this.net.json(MANIFEST);
      if (!Array.isArray(m.versions) || !m.latest?.release) throw new Error('Minecraft 版本清单格式不正确。');
      m.versions = m.versions.map(v => ({ ...v, category: category(v) })); this.cache.set('manifest', m);
    }
    return this.cache.get('manifest');
  }
  async version(id) { versionName(id); const v = (await this.manifest()).versions.find(v => v.id === id); if (!v) throw new Error('官方版本清单中没有这个游戏版本。'); return v; }
  async components(kind, mc) {
    versionName(mc); const key = kind + ':' + mc;
    if (this.cache.has(key)) return this.cache.get(key);
    let result;
    if (kind === 'forge') {
      const xml = await this.net.text('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml');
      result = descending(xmlVersions(xml).filter(v => v.startsWith(mc + '-')).map(v => ({ id: v, label: v.slice(mc.length + 1), mc, url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${v}/forge-${v}-${mc.startsWith('1.4.') ? 'universal.zip' : 'installer.jar'}`, path: `net/minecraftforge/forge/${v}/forge-${v}-${mc.startsWith('1.4.') ? 'universal.zip' : 'installer.jar'}` })));
    } else if (kind === 'neoforge') {
      const project = mc === '1.20.1' ? 'forge' : 'neoforge';
      if (mc.startsWith('1.') && Number(mc.split('.')[1]) < 20) result = [];
      else {
        const base = `https://maven.neoforged.net/releases/net/neoforged/${project}`;
        const xml = await this.net.text(`${base}/maven-metadata.xml`);
        result = descending(xmlVersions(xml)
          .filter(id => neoForgeTarget(project, id) === mc)
          .map(id => ({ id, label: id, project, mc, url: `${base}/${id}/${project}-${id}-installer.jar` })));
      }
    } else if (kind === 'fabric') {
      const list = await this.net.json(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`);
      result = list.map(x => ({ id: x.loader.version, label: x.loader.version + (x.loader.stable ? '' : ' · 测试版'), mc, artifact: x }));
    } else if (kind === 'fabricapi') {
      const project = 'fabric-api';
      const list = await this.net.json(`https://api.modrinth.com/v2/project/${project}/version?game_versions=${encodeURIComponent(JSON.stringify([mc]))}&loaders=${encodeURIComponent('["fabric"]')}`);
      result = list.map(v => ({ id: v.id, label: v.version_number, mc, file: v.files.find(f => f.primary) || v.files[0], dependencies: v.dependencies }));
    } else if (kind === 'optifabric') {
      const html = await this.net.text('https://www.curseforge.com/minecraft/mc-mods/optifabric/files/all?page=1&pageSize=50');
      const files = curseFiles(html);
      if (!files.length) throw new Error('OptiFabric 官方发布页结构已改变，暂时无法读取列表。');
      result = files.filter(f => f.gameVersions.includes(mc)).sort((a, b) => b.id - a.id).map(f => ({ id: String(f.id), label: f.displayName || f.fileName, mc, file: { filename: f.fileName, size: f.fileLength, url: `https://edge.forgecdn.net/files/${Math.floor(f.id / 1000)}/${f.id % 1000}/${encodeURIComponent(f.fileName)}` } }));
    } else if (kind === 'optifine') {
      try {
        const html = await this.net.text('https://optifine.net/downloads');
        const files = [...new Set([...html.matchAll(/(?:adloadx?|downloadx?)\?f=([^"'<> &]+\.jar)/g)].map(x => decodeURIComponent(x[1])))];
        result = files.filter(f => f.replace(/^preview_/, '').startsWith(`OptiFine_${mc}_`)).map(file => ({ id: file, label: file.replace(/^preview_/, '').replace(`OptiFine_${mc}_`, '').replace('.jar', '') + (file.startsWith('preview_') ? ' · 预览版' : ''), mc, filename: file }));
      } catch (e) {
        if (this.net.config.mode === 'official') throw e;
        const list = await this.net.json(`${this.net.config.mirror}/optifine/${encodeURIComponent(mc)}`);
        result = list.map(v => ({ id: v.filename, label: v.type + '_' + v.patch, filename: v.filename, mc, type: v.type, patch: v.patch }));
      }
    } else if (kind === 'liteloader') {
      const raw = await this.net.text('https://dl.liteloader.com/versions/versions.json');
      let list; try { list = LiteloaderVersionList.parse(raw); } catch { list = JSON.parse(raw); }
      const entry = list.versions?.[mc];
      result = entry ? Object.values(entry).filter(v => v?.version && v?.url).map(v => ({ id: v.version, label: v.version + (v.type === 'SNAPSHOT' ? ' · 快照' : ''), mc, artifact: v })) : [];
    } else throw new Error('未知组件类型。');
    this.cache.set(key, result); return result;
  }
  async chosen(kind, mc, id) { const v = (await this.components(kind, mc)).find(v => v.id === id); if (!v) throw new Error(`${kind} 版本不存在或不兼容所选游戏。`); return v; }
  async optifineUrls(v) {
    const urls = [];
    const filename = v.filename;
    if (!/^(preview_)?OptiFine_[\w.+-]+\.jar$/.test(filename)) throw new Error('OptiFine 文件名无效。');
    const fallback = `${this.net.config.mirror}/optifine/${encodeURIComponent(v.mc)}/${encodeURIComponent(v.type || 'HD_U')}/${encodeURIComponent(v.patch || filename.replace(/^(preview_)?OptiFine_[^_]+_HD_U_/, '').replace('.jar', ''))}`;
    try {
      const html = await this.net.text(`https://optifine.net/adloadx?f=${encodeURIComponent(filename)}`);
      const match = [...html.matchAll(/href=['"]([^'"]*downloadx?\?[^'"]+)['"]/g)].map(x => x[1].replaceAll('&amp;', '&')).find(x => x.includes(filename));
      if (match) { const url = new URL(match, 'https://optifine.net/'); if (url.hostname !== 'optifine.net') throw new Error('OptiFine 下载链接域名不正确。'); urls.push(url.href); }
    } catch (e) { if (this.net.config.mode === 'official') throw e; }
    if (this.net.config.mode !== 'official') { if (this.net.config.mode === 'mirror') urls.unshift(fallback); else urls.push(fallback); }
    if (!urls.length) throw new Error('未能解析 OptiFine 官方下载链接，请重试或选择镜像回退。');
    return urls;
  }
}
module.exports = { Catalog, MANIFEST, category, xmlVersions, curseFiles };
