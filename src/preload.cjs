const { contextBridge, ipcRenderer } = require('electron');
const call = async (name, ...args) => { const r = await ipcRenderer.invoke(name, ...args); if (!r.ok) throw new Error(r.error); return r.value; };
contextBridge.exposeInMainWorld('craft', {
  bootstrap: () => call('bootstrap'), manifest: refresh => call('manifest', refresh), components: (kind, mc) => call('components', kind, mc),
  discover: () => call('discover'), pickRoot: () => call('pick-root'), pickPcl: () => call('pick-pcl'), confirmRoot: root => call('confirm-root', root),
  releaseNotes: (mc, kind, component) => call('release-notes', mc, kind, component),
  install: r => call('install', r), saveFile: r => call('save-file', r), cancel: () => call('cancel'), network: config => call('network', config),
  openFolder: root => call('open-folder', root), openResult: () => call('open-result'), openLog: () => call('open-log'), window: action => call('window', action),
  onProgress: callback => { ipcRenderer.on('progress', (_event, data) => callback(data)); }
});
