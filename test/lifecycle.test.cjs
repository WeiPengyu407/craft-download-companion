const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const tick = () => new Promise(resolve => setImmediate(resolve));
async function application() {
  const handlers = new Map(), jobs = [];
  let window, quit = false;
  class Window extends EventEmitter {
    constructor() {
      super(); window = this;
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {}, send() {}, setWindowOpenHandler() {},
      });
    }
    isDestroyed() { return false; }
    async loadFile() {}
  }
  class Job extends EventEmitter {
    constructor() { super(); jobs.push(this); }
    saveFile() { return new Promise(resolve => { this.complete = () => resolve('result.jar'); }); }
    async cancel() { this.cancelled = true; return true; }
  }
  const app = Object.assign(new EventEmitter(), {
    setName() {}, setPath() {}, getPath: () => 'test-data', getVersion: () => 'test',
    whenReady: () => Promise.resolve(), quit: () => { quit = true; },
  });
  const electron = {
    app, BrowserWindow: Window, ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: ['destination'] }), showMessageBox: async () => ({ response: 1 }) },
    shell: {}, session: { defaultSession: { resolveProxy: async () => 'DIRECT', setPermissionRequestHandler() {} } },
  };
  const modules = {
    electron,
    'node:fs/promises': { readFile: async () => '{}' },
    './network.cjs': { Network: class {}, validateConfig: x => x },
    './catalog.cjs': { Catalog: class {} },
    './directories.cjs': {}, './installer.cjs': { InstallJob: Job }, './files.cjs': {},
  };
  vm.runInNewContext(await fs.readFile(path.join(__dirname, '../src/main.cjs'), 'utf8'), {
    require: name => name in modules ? modules[name] : require(name),
    __dirname: path.join(__dirname, '../src'), process, console, Map, Boolean,
  });
  await tick();
  const invoke = (name, ...args) => handlers.get(name)({ sender: window.webContents, senderFrame: window.webContents.mainFrame }, ...args);
  return { jobs, invoke, closed: () => quit, close: () => window.emit('close', { preventDefault() {} }) };
}

test('cancel and exit waits for download cleanup before quitting the app', async () => {
  const app = await application();
  assert.equal((await app.invoke('save-file', {})).ok, true);
  app.close();
  await tick();
  assert.equal(app.jobs[0].cancelled, true);
  assert.equal(app.closed(), false);
  app.jobs[0].complete();
  await tick();
  assert.equal(app.closed(), true);
});

test('a terminal progress event cannot start another task before the previous promise settles', async () => {
  const app = await application();
  await app.invoke('save-file', {});
  app.jobs[0].emit('progress', { status: 'success' });
  const result = await app.invoke('save-file', {});
  assert.equal(result.ok, false);
  assert.match(result.error, /已有下载任务/);
  assert.equal(app.jobs.length, 1);
  app.jobs[0].complete();
  await tick();
  assert.equal((await app.invoke('save-file', {})).ok, true);
  app.jobs[1].complete();
  await tick();
});
