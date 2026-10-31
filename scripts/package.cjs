const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const pkg = require('../package.json');

(async () => {
  process.chdir(path.resolve(__dirname, '..'));
  require('./notices.cjs');
  let sourceCommit = null;
  let sourceDirty = true;
  try {
    sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    sourceDirty = Boolean(execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { encoding: 'utf8' }).trim());
  } catch { /* A source archive can still be built for local use. */ }
  const { packager } = await import('@electron/packager');
  // Only runtime inputs enter app.asar; test downloads and local files stay out.
  const results = await packager({
    dir: '.', name: 'CraftDownload', platform: 'win32', arch: 'x64',
    electronVersion: pkg.devDependencies.electron, out: path.resolve('work/build'),
    overwrite: true, asar: true, prune: true, icon: path.resolve('ui/icon.ico'),
    appCopyright: 'Craft Download Companion contributors',
    win32metadata: { ProductName: '方块补全', FileDescription: 'Minecraft 下载补全工具', CompanyName: 'Craft Download Companion contributors' },
    ignore: [/^\/(?!src(?:\/|$)|ui(?:\/|$)|node_modules(?:\/|$)|package\.json$|package-lock\.json$|LICENSE$|THIRD_PARTY_NOTICES\.txt$).+/],
  });
  for (const dir of results) {
    await fs.rename(path.join(dir, 'LICENSE'), path.join(dir, 'LICENSE.electron.txt'));
    await fs.copyFile('LICENSE', path.join(dir, 'LICENSE.project.txt'));
    // Keep README links usable in the extracted distribution as well as GitHub.
    await fs.copyFile('LICENSE', path.join(dir, 'LICENSE'));
    for (const file of ['README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'THIRD_PARTY_NOTICES.txt']) {
      await fs.copyFile(file, path.join(dir, file));
    }
    await fs.cp('docs', path.join(dir, 'docs'), { recursive: true });
    await fs.mkdir(path.join(dir, 'ui'), { recursive: true });
    await fs.copyFile('ui/icon.png', path.join(dir, 'ui/icon.png'));
    await fs.writeFile(path.join(dir, 'BUILD_INFO.json'), JSON.stringify({
      version: pkg.version, sourceCommit, sourceDirty,
      electron: pkg.devDependencies.electron, target: 'win32-x64',
    }, null, 2) + '\n');
  }
  console.log(results.join('\n'));
})().catch(error => { console.error(error); process.exitCode = 1; });
