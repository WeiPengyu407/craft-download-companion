// Include the actual license text of every production Node package.
const fs = require('node:fs'); const path = require('node:path');
const lock = require('../package-lock.json');
let output = '方块补全 — Third-party notices\n\nElectron/Chromium notices are included separately as LICENSE.electron.txt and LICENSES.chromium.html.\n';
for (const [location, item] of Object.entries(lock.packages)) {
  if (!location || item.dev) continue;
  const dir = path.resolve(location); if (!fs.existsSync(dir)) continue;
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  output += `\n${'='.repeat(72)}\n${pkg.name} ${pkg.version}\nLicense: ${pkg.license || item.license || 'See package'}\nSource: ${typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || pkg.homepage || ''}\n\n`;
  const licenses = fs.readdirSync(dir).filter(n => /^(licen[cs]e|copying|notice)(?:[.-]|$)/i.test(n));
  if (!licenses.length) {
    const supplied = path.join('third-party', pkg.name.replaceAll('/', '_') + '-LICENSE.txt');
    if (!fs.existsSync(supplied)) throw new Error('Missing license file: ' + pkg.name);
    output += fs.readFileSync(supplied, 'utf8') + '\n';
  }
  for (const file of licenses) if (fs.statSync(path.join(dir, file)).isFile()) output += file + '\n' + fs.readFileSync(path.join(dir, file), 'utf8') + '\n';
}
fs.writeFileSync('THIRD_PARTY_NOTICES.txt', output);
