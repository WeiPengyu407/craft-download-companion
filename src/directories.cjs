const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const { exists } = require('./files.cjs');
function parseSetup(text) {
  const out = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1); }
  return out;
}
function expandPclPath(raw, pclBase, env = process.env, api = path) {
  let value = raw.trim().replace(/\$/g, pclBase.endsWith(api.sep) ? pclBase : pclBase + api.sep);
  value = value.replace(/%([^%]+)%/g, (s, name) => Object.entries(env).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] || s);
  return api.resolve(pclBase, value);
}
async function inspectRoot(root) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('请选择完整的游戏目录路径。');
  root = path.normalize(root);
  const s = await fs.stat(root).catch(() => null);
  if (!s?.isDirectory()) throw new Error('这个目录不存在，请选择 PCL2 中实际使用的游戏文件夹。');
  const parts = root.split(/[\\/]/), idx = parts.findIndex(p => p.toLowerCase() === 'versions');
  if (idx >= 0) throw new Error('选中了 versions 或某个游戏版本的隔离目录。应选择它上方的游戏根目录，例如 .minecraft。');
  const children = await fs.readdir(path.join(root, 'versions'), { withFileTypes: true }).catch(() => []);
  const versions = [];
  for (const d of children) if (d.isDirectory() && await exists(path.join(root, 'versions', d.name, d.name + '.json'))) versions.push(d.name);
  return { path: root, versions: versions.sort(), hasVersions: await exists(path.join(root, 'versions')), empty: !(await fs.readdir(root)).length };
}
async function windowsHints() {
  if (process.platform !== 'win32') return { running: [], shortcuts: [], folders: [] };
  // Only inventory PCL processes, related shortcuts, and PCL-named registry keys. Never launch them.
  const script = `$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false); $r=@(); $s=@(); $f=@();
Get-CimInstance Win32_Process | Where-Object { $_.Name -match '(?i)PCL|Plain.Craft' } | ForEach-Object { if($_.ExecutablePath){$r+=$_.ExecutablePath} };
$w=New-Object -ComObject WScript.Shell;
$roots=@([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('StartMenu'),[Environment]::GetFolderPath('CommonStartMenu'));
foreach($root in $roots){Get-ChildItem -LiteralPath $root -Filter '*.lnk' -Recurse | Where-Object {$_.Name -match '(?i)PCL|Minecraft|我的世界'} | ForEach-Object {$t=$w.CreateShortcut($_.FullName).TargetPath;if($t){$s+=$t}}};
Get-ChildItem 'HKCU:\\Software' | Where-Object {$_.PSChildName -match '(?i)^PCL'} | ForEach-Object {$v=(Get-ItemProperty -LiteralPath $_.PSPath -Name LaunchFolders).LaunchFolders;if($v){$f+=$v}};
@{running=@($r);shortcuts=@($s);folders=@($f)} | ConvertTo-Json -Compress`;
  try { const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 15000, maxBuffer: 512 * 1024 }); return JSON.parse(stdout.trim()); }
  catch { return { running: [], shortcuts: [], folders: [] }; }
}
async function discover({ exeDir, saved = [], pclExe, extraRoots = [], hints } = {}) {
  const found = new Map(), configs = new Set(); let visited = 0;
  const home = os.homedir();
  hints ||= await windowsHints();
  async function add(root, source, score, pcl) {
    try {
      const info = await inspectRoot(root), key = process.platform === 'win32' ? info.path.toLowerCase() : info.path;
      let item = found.get(key);
      if (!item) { item = { ...info, score: 0, sources: [], pcl: [] }; found.set(key, item); }
      if (!item.sources.includes(source)) item.sources.push(source);
      if (pcl && !item.pcl.includes(pcl)) item.pcl.push(pcl);
      item.score = Math.max(item.score, score + (info.versions.length ? 5 : 0));
    } catch { /* A missing or isolated directory is not a valid root candidate. */ }
  }
  async function inspectPcl(base, reason, score, explicitExe) {
    const config = path.join(base, 'PCL', 'Setup.ini');
    const key = config + score;
    if (configs.has(key)) return;
    configs.add(key);
    const text = await fs.readFile(config).catch(() => null);
    if (!text) return;
    let decoded = text.toString('utf8');
    if (decoded.includes('\uFFFD')) decoded = new TextDecoder('gb18030').decode(text);
    const selected = parseSetup(decoded).LaunchFolderSelect;
    if (selected) await add(expandPclPath(selected, base), `${reason} · PCL 当前选择`, score, explicitExe);
    if (await exists(path.join(base, 'versions'))) await add(base, `${reason} · 程序所在游戏目录`, score - 10, explicitExe);
    await add(path.join(base, '.minecraft'), `${reason} · 同目录 .minecraft`, score - 10, explicitExe);
    const children = await fs.readdir(base, { withFileTypes: true }).catch(() => []);
    for (const d of children.filter(d => d.isDirectory())) if (await exists(path.join(base, d.name, 'versions'))) await add(path.join(base, d.name), `${reason} · 相邻游戏目录`, score - 15, explicitExe);
    for (const raw of hints.folders || []) for (const pair of String(raw).split('|')) {
      const p = pair.indexOf('>'); if (p >= 0) await add(expandPclPath(pair.slice(p + 1), base), `PCL 已登记目录：${pair.slice(0, p)}`, score - 20, explicitExe);
    }
  }
  for (const p of saved) await add(p, '此前由你确认的目录', 120);
  for (const p of hints.running || []) await inspectPcl(path.dirname(p), '正在运行的 PCL', 140, p);
  if (pclExe) await inspectPcl(path.dirname(pclExe), '你指定的 PCL 程序', 160, pclExe);
  for (const raw of hints.folders || []) for (const pair of String(raw).split('|')) {
    const index = pair.indexOf('>'), location = pair.slice(index + 1);
    if (index >= 0 && !location.includes('$') && path.isAbsolute(location)) await add(location, `PCL 已登记目录：${pair.slice(0, index)}`, 80);
  }
  for (const p of hints.shortcuts || []) await inspectPcl(path.dirname(p), 'PCL 快捷方式', 100, p);
  if (exeDir) await inspectPcl(exeDir, '下载工具所在目录', 95);
  const roots = [...new Set([exeDir, ...extraRoots, path.join(home, 'Desktop'), path.join(home, 'Downloads'), path.join(home, 'Documents'), path.join(home, 'Games')].filter(Boolean))];
  if (process.platform === 'win32') for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') for (const name of ['Games', 'Minecraft', 'MC', 'PCL', 'PCL2']) roots.push(`${letter}:\\${name}`);
  const queue = roots.map(p => [p, 0]);
  // Bounded breadth-first search: no full-disk recursion, junction following, or large game resource trees.
  for (let i = 0; i < queue.length && visited < 2200; i++) {
    const [dir, depth] = queue[i]; visited++;
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    if (entries.some(e => e.name.toLowerCase() === 'pcl' && e.isDirectory())) {
      const executable = entries.find(e => e.isFile() && /(?:pcl|plain.*craft).*\.exe$/i.test(e.name));
      await inspectPcl(dir, '发现的 PCL 配置', 85, executable && path.join(dir, executable.name));
    }
    if (entries.some(e => e.name === 'versions' && e.isDirectory())) await add(dir, '游戏目录结构匹配', 40);
    if (depth < 3) for (const e of entries) if (e.isDirectory() && !/^(node_modules|\.git|assets|libraries|versions|saves|mods|runtime|AppData|Windows|Program Files.*|\.pcl-download)$/i.test(e.name)) queue.push([path.join(dir, e.name), depth + 1]);
  }
  if (process.env.APPDATA) await add(path.join(process.env.APPDATA, '.minecraft'), 'Windows 默认 Minecraft 目录', 35);
  return [...found.values()].sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
}
module.exports = { parseSetup, expandPclPath, inspectRoot, discover, windowsHints };
