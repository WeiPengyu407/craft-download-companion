const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Catalog } = require('../src/catalog.cjs');

const snapshot = '26.1.0.0-alpha.4+snapshot-1';
const builds = [
  '26.1.0.1-beta', '26.1.0.19-beta', '26.1.1.0-beta', '26.1.2.130', '26.1.2.20-beta',
  snapshot, '26.1.0.0-alpha.13+snapshot-10', '26.1.0.0-alpha.15+pre-3',
  '26.2.0.95', '21.0.167', '21.1.268', '21.11.7-beta', '0.25w14craftmine.5-beta',
];

function catalog(versions = builds, project = 'neoforge') {
  return new Catalog({ text: async url => {
    assert.equal(url, `https://maven.neoforged.net/releases/net/neoforged/${project}/maven-metadata.xml`);
    return '<versions>' + versions.map(id => `<version>${id}</version>`).join('') + '</versions>';
  } });
}
async function ids(c, mc) {
  return (await c.components('neoforge', mc)).map(v => v.id);
}

test('NeoForge separates the base release, hotfixes and previews in both directions', async () => {
  const c = catalog();
  assert.deepEqual(await ids(c, '26.1'), ['26.1.0.19-beta', '26.1.0.1-beta']);
  assert.deepEqual(await ids(c, '26.1.1'), ['26.1.1.0-beta']);
  assert.deepEqual(await ids(c, '26.1.2'), ['26.1.2.130', '26.1.2.20-beta']);
  assert.deepEqual(await ids(c, '26.2'), ['26.2.0.95']);
});

test('NeoForge keeps the full snapshot or pre-release ID and the original installer URL', async () => {
  const c = catalog();
  assert.deepEqual(await ids(c, '26.1-snapshot-1'), [snapshot]);
  assert.deepEqual(await ids(c, '26.1-snapshot-10'), ['26.1.0.0-alpha.13+snapshot-10']);
  assert.deepEqual(await ids(c, '26.1-pre-3'), ['26.1.0.0-alpha.15+pre-3']);
  const v = await c.chosen('neoforge', '26.1-snapshot-1', snapshot);
  assert.equal(v.mc, '26.1-snapshot-1');
  assert.equal(v.url, `https://maven.neoforged.net/releases/net/neoforged/neoforge/${snapshot}/neoforge-${snapshot}-installer.jar`);
});

test('NeoForge never substitutes a nearby release or a snapshot with no exact match', async () => {
  const c = catalog();
  for (const mc of ['26.1.3', '26.1.2-rc-1', '26.1-snapshot-5', '26.1-pre-1']) {
    assert.deepEqual(await ids(c, mc), []);
  }
  await assert.rejects(c.chosen('neoforge', '26.1', '26.1.2.130'), /不兼容/);
  await assert.rejects(c.chosen('neoforge', '26.1.2', snapshot), /不兼容/);
});

test('NeoForge respects a preview on a hotfix and ignores unrecognized build formats', async () => {
  const rc = '27.1.2.0-alpha.1+rc-1';
  const c = catalog([rc, '27.1.2', '27.1.2.0-alpha.1', '27.1.2.0+unknown', '27.1.2.0-beta+rc-1+rc-2']);
  assert.deepEqual(await ids(c, '27.1.2-rc-1'), [rc]);
  assert.deepEqual(await ids(c, '27.1.2'), []);
});

test('NeoForge keeps legacy, special and 1.20.1 project coordinates distinct', async () => {
  const c = catalog();
  assert.deepEqual(await ids(c, '1.21'), ['21.0.167']);
  assert.deepEqual(await ids(c, '1.21.1'), ['21.1.268']);
  assert.deepEqual(await ids(c, '1.21.11'), ['21.11.7-beta']);
  assert.deepEqual(await ids(c, '25w14craftmine'), ['0.25w14craftmine.5-beta']);
  const legacy = catalog(['1.20.1-47.1.106', '1.20.10-47.1.1', '47.1.82'], 'forge');
  assert.deepEqual(await ids(legacy, '1.20.1'), ['1.20.1-47.1.106']);
  const v = await legacy.chosen('neoforge', '1.20.1', '1.20.1-47.1.106');
  assert.equal(v.project, 'forge');
  assert.match(v.url, /\/forge\/1\.20\.1-47\.1\.106\/forge-1\.20\.1-47\.1\.106-installer\.jar$/);
});
