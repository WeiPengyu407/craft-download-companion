const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('node:path'); const fs = require('node:fs/promises'); const crypto = require('node:crypto');
const { Network, validateConfig, MIRROR } = require('./network.cjs');
const { Catalog } = require('./catalog.cjs'); const { discover, inspectRoot } = require('./directories.cjs');
const { InstallJob } = require('./installer.cjs'); const { writeJson } = require('./files.cjs');
app.setName('CraftDownloadCompanion');
if (process.env.CRAFT_DATA_DIR) app.setPath('userData', path.resolve(process.env.CRAFT_DATA_DIR));
let win, settings, net, catalog, job, runningJob, lastState, lastOutput, proxy, quitting = false, closePending = false;
let candidates = [], confirmations = new Map();
const uiFile = path.join(__dirname, '..', 'ui', 'index.html');
const dataDir = app.getPath('userData');
function send(s) { lastState = s; if (!win?.isDestroyed()) win.webContents.send('progress', s); }
async function saveSettings() { await writeJson(path.join(dataDir, 'settings.json'), settings); }
async function resetCatalog() { if (net) await net.close(); net = new Network(settings.network, { proxy }); catalog = new Catalog(net); }
function active() { return Boolean(runningJob); }
function register(name, fn) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== win?.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('不允许的请求来源。');
    try { return { ok: true, value: await fn(...args) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
  });
}
function begin(task) {
  if (active()) throw new Error('已有下载任务正在进行。');
  job = new InstallJob({ dataDir, config: settings.network, proxy });
  job.on('progress', send); lastState = { status: 'working', phase: '准备下载', cancellable: true, completed: 0, total: 0, bytes: 0, logs: [] }; send(lastState);
  runningJob = task(job).then(r => { lastOutput = typeof r === 'string' ? r : r.output; }, () => {}).finally(() => { runningJob = null; }); return true;
}
app.whenReady().then(async () => {
  settings = await fs.readFile(path.join(dataDir, 'settings.json'), 'utf8').then(JSON.parse).catch(() => ({}));
  settings = { network: { mode: 'auto', mirror: MIRROR }, roots: [], ...settings };
  try { settings.network = validateConfig(settings.network); } catch { settings.network = { mode: 'auto', mirror: MIRROR }; }
  const resolved = await session.defaultSession.resolveProxy('https://piston-meta.mojang.com');
  const match = resolved.match(/(?:^|;)\s*(?:PROXY|HTTPS)\s+([^;]+)/); if (match) proxy = 'http://' + match[1];
  await resetCatalog();
  win = new BrowserWindow({ width: 1080, height: 760, minWidth: 860, minHeight: 620, frame: false, title: '方块补全', backgroundColor: '#f2f6fb', icon: path.join(__dirname, '..', 'ui', 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  register('bootstrap', () => ({ version: app.getVersion(), settings, progress: lastState }));
  register('manifest', refresh => catalog.manifest(refresh === true));
  register('components', (kind, mc) => catalog.components(kind, mc));
  register('release-notes', async (mc, kind, component) => {
    await catalog.version(mc);
    let url = 'https://zh.minecraft.wiki/w/' + encodeURIComponent('Java版' + mc);
    if (kind) {
      const v = await catalog.chosen(kind, mc, component);
      url = kind === 'optifine' ? 'https://optifine.net/changelog?f=' + encodeURIComponent(v.filename)
        : kind === 'forge' ? `https://files.minecraftforge.net/net/minecraftforge/forge/index_${mc}.html`
        : kind === 'neoforge' ? 'https://neoforged.net/news/'
        : kind === 'fabric' ? 'https://fabricmc.net/versions.html'
        : kind === 'fabricapi' ? 'https://modrinth.com/mod/fabric-api/version/' + encodeURIComponent(v.id)
        : kind === 'optifabric' ? 'https://www.curseforge.com/minecraft/mc-mods/optifabric/files/' + encodeURIComponent(v.id)
        : 'https://jenkins.liteloader.com/view/' + encodeURIComponent(mc);
    }
    await shell.openExternal(url);
  });
  register('discover', async () => { candidates = await discover({ exeDir: path.dirname(app.isPackaged ? app.getPath('exe') : process.cwd() + path.sep + 'dev.exe'), saved: settings.roots, pclExe: settings.pclExe }); return candidates; });
  register('pick-root', async () => {
    const result = await dialog.showOpenDialog(win, { title: '选择 PCL2 使用的游戏根目录（不要选 versions 或某个版本目录）', properties: ['openDirectory'] });
    if (result.canceled) return null;
    const info = { ...await inspectRoot(result.filePaths[0]), sources: ['你手动选择的目录'], score: 140, pcl: [] }; candidates.unshift(info); return info;
  });
  register('pick-pcl', async () => {
    const result = await dialog.showOpenDialog(win, { title: '选择你实际使用的 PCL2 程序', properties: ['openFile'], filters: [{ name: 'Windows 程序', extensions: ['exe'] }] });
    if (result.canceled) return null;
    settings.pclExe = result.filePaths[0]; await saveSettings();
    candidates = await discover({ exeDir: path.dirname(app.getPath('exe')), saved: settings.roots, pclExe: settings.pclExe }); return candidates;
  });
  register('confirm-root', async root => {
    if (!candidates.some(c => c.path === root)) throw new Error('请先从识别结果或目录选择器中选择目录。');
    const info = await inspectRoot(root); const real = await fs.realpath(root);
    const token = crypto.randomUUID(); confirmations.set(token, { root: info.path, real });
    settings.roots = [info.path, ...settings.roots.filter(p => p !== info.path)].slice(0, 8); await saveSettings(); return { token, root: info.path };
  });
  register('install', async request => {
    const confirmed = confirmations.get(request.token); if (!confirmed || confirmed.root !== request.root || await fs.realpath(request.root) !== confirmed.real) throw new Error('目录尚未核对，或目录位置已改变，请重新确认。');
    if (active()) throw new Error('已有下载任务正在进行。');
    return begin(job => job.run(request));
  });
  register('save-file', async request => {
    if (active()) throw new Error('已有下载任务正在进行。');
    const result = await dialog.showOpenDialog(win, { title: '选择文件保存位置', properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled) return false;
    return begin(job => job.saveFile({ ...request, destination: result.filePaths[0] }));
  });
  register('cancel', async () => job ? job.cancel() : false);
  register('network', async value => { if (active()) throw new Error('请在当前任务结束后修改下载源。'); settings.network = validateConfig(value); await saveSettings(); await resetCatalog(); return settings.network; });
  register('open-folder', async root => { if (!candidates.some(c => c.path === root)) throw new Error('未知目录。'); const error = await shell.openPath(root); if (error) throw new Error(error); });
  register('open-result', async () => { if (lastOutput) shell.showItemInFolder(lastOutput); });
  register('open-log', async () => { const error = await shell.openPath(path.join(dataDir, 'last-install.log')); if (error) throw new Error(error); });
  register('window', action => { if (action === 'minimize') win.minimize(); else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize(); else if (action === 'close') win.close(); });
  win.on('close', e => {
    if (quitting || !active()) return;
    e.preventDefault();
    if (closePending) return;
    closePending = true;
    const closingJob = job, running = runningJob;
    if (job.committing || job.finishing) {
      dialog.showMessageBox(win, { type: 'info', message: '正在写入安装结果或清理下载任务，请稍等片刻。' }).finally(() => { closePending = false; }); return;
    }
    dialog.showMessageBox(win, { type: 'question', message: '下载仍在进行，确定取消并退出？', detail: '已校验的下载内容会保留，下次安装同一版本时可复用。', buttons: ['继续下载', '取消并退出'], defaultId: 0, cancelId: 0 }).then(async r => {
      if (r.response === 1 && job === closingJob) {
        await closingJob.cancel();
        await running;
        quitting = true; app.quit();
      }
    }).finally(() => { closePending = false; });
  });
  await win.loadFile(uiFile);
}).catch(e => { console.error(e); dialog.showErrorBox('启动失败', e.message); app.quit(); });
app.on('window-all-closed', () => app.quit());
