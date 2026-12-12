const api = window.craft;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let manifest, filter = 'release', limit = 40, selectedVersion, selection = {}, loaded = {}, root, token, candidates = [], chosen, lastRequest, busy = false, extraGeneration = 0, toastTimer;
const componentInfo = { forge: ['Forge', '⚒', '传统模组加载器'], neoforge: ['NeoForge', '◆', '新一代 Forge 分支'], fabric: ['Fabric', '▧', '轻量模组加载器'], fabricapi: ['Fabric API', '▧', '大多数 Fabric 模组需要的配套组件'], optifine: ['OptiFine', '◈', '画面优化与光影支持'], optifabric: ['OptiFabric', '◇', '让对应版本的 OptiFine 配合 Fabric 使用'], liteloader: ['LiteLoader', '▥', '适用于部分旧版本的轻量加载器'] };
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 6500); }
async function safe(fn) { try { return await fn(); } catch (e) { toast(e.message); } }
function showPage(page) {
  for (const p of ['download', 'extra', 'tasks', 'settings']) $(p + '-page').hidden = p !== page;
  document.querySelectorAll('[data-page]').forEach(b => b.classList.toggle('selected', b.dataset.page === (page === 'extra' ? 'download' : page)));
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === (page === 'extra' ? 'extra' : page === 'download' ? 'game' : '')));
  $('content').scrollTop = 0;
}
function renderVersions() {
  if (!manifest) return;
  const search = $('search').value.trim().toLowerCase();
  const list = manifest.versions.filter(v => (!search ? filter === 'all' || v.category === filter : v.id.toLowerCase().includes(search)));
  const shown = list.slice(0, limit);
  const names = { release: '正式版', snapshot: '预览版', old: '远古版', fool: '愚人节版', all: '全部版本' };
  $('version-list').innerHTML = `<div class="card version-group"><div class="group-title">${search ? '搜索结果' : names[filter]}<small>${list.length} 个版本</small></div>${shown.map(v => `<button class="version-row" data-version="${esc(v.id)}"><div class="cube ${esc(v.category)}"></div><div class="version-text"><strong>${esc(v.id)}</strong><small>${esc(names[v.category])} · ${new Date(v.releaseTime).toLocaleDateString('zh-CN')}</small></div>${v.id === manifest.latest.release ? '<span class="pill">最新正式版</span>' : v.id === manifest.latest.snapshot ? '<span class="pill">最新预览版</span>' : ''}<span class="arrow">›</span></button>`).join('')}${!shown.length ? '<div class="version-empty">没有匹配的版本，试试其他关键词。</div>' : ''}${list.length > limit ? '<button class="load-more" id="load-more">显示更多版本 ↓</button>' : ''}</div>`;
  document.querySelectorAll('[data-version]').forEach(b => b.addEventListener('click', () => chooseVersion(b.dataset.version)));
  $('load-more')?.addEventListener('click', () => { limit += 60; renderVersions(); });
}
async function loadManifest(refresh = false) {
  $('refresh').disabled = true;
  try { manifest = await api.manifest(refresh === true); renderVersions(); $('extra-mc').innerHTML = manifest.versions.map(v => `<option value="${esc(v.id)}">${esc(v.id)}${v.id === manifest.latest.release ? ' · 最新正式版' : ''}</option>`).join(''); $('extra-mc').value = manifest.latest.release; }
  catch (e) { $('version-list').innerHTML = `<div class="card empty"><h2>版本列表暂时无法加载</h2><p class="error-text">${esc(e.message)}</p><p>请检查网络或在设置中调整下载源，然后点击右上角刷新。</p></div>`; }
  finally { $('refresh').disabled = false; }
}
function chooseVersion(id) {
  selectedVersion = manifest.versions.find(v => v.id === id); selection = {}; loaded = {};
  $('version-view').hidden = true; $('install-view').hidden = false; $('version-name').value = id; $('install-meta').textContent = `Minecraft ${id} · ${new Date(selectedVersion.releaseTime).toLocaleDateString('zh-CN')}`;
  $('component-cards').innerHTML = Object.entries(componentInfo).map(([kind, [name, icon, description]]) => `<details class="card component" id="card-${kind}"><summary><span class="component-symbol">${icon}</span><span class="component-name">${name}</span><span class="component-choice" id="choice-${kind}">不安装</span><span class="chevron">›</span></summary><div class="component-body"><p>${description}</p><div id="body-${kind}"><p>展开后读取兼容版本…</p></div></div></details>`).join('');
  Object.keys(componentInfo).forEach(kind => $('card-' + kind).addEventListener('toggle', () => { if ($('card-' + kind).open && !loaded[kind]) loadComponent(kind); }));
  updateSummary(); $('content').scrollTop = 0;
}
async function loadComponent(kind) {
  const mc = selectedVersion.id; loaded[kind] = 'loading'; $('body-' + kind).innerHTML = '<p>正在获取兼容版本…</p>';
  try {
    const list = await api.components(kind, mc); if (selectedVersion?.id !== mc) return; loaded[kind] = list;
    if (!list.length) { $('body-' + kind).innerHTML = '<p>此 Minecraft 版本没有可安装的对应组件。</p>'; $('choice-' + kind).textContent = '无对应版本'; return; }
    $('body-' + kind).innerHTML = `<select id="select-${kind}" aria-label="${componentInfo[kind][0]} 版本"><option value="">不安装</option>${list.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('')}</select><div class="component-actions"><span class="muted">${list.length} 个兼容版本</span><button class="text-button" id="notes-${kind}">版本说明 ↗</button><button class="text-button" id="save-${kind}">另存为文件</button></div>`;
    $('select-' + kind).value = selection[kind] || '';
    $('select-' + kind).addEventListener('change', e => {
      const value = e.target.value;
      if (value && ['forge', 'neoforge', 'fabric'].includes(kind)) for (const other of ['forge', 'neoforge', 'fabric']) if (other !== kind) clearComponent(other);
      if (value) selection[kind] = value; else delete selection[kind];
      if (!selection.fabric) { clearComponent('fabricapi'); clearComponent('optifabric'); }
      if (!selection.optifine) clearComponent('optifabric');
      $('choice-' + kind).textContent = list.find(v => v.id === value)?.label || '不安装'; updateSummary();
      if (selection.fabric && selection.optifine && !selection.optifabric) $('card-optifabric').open = true;
    });
    $('notes-' + kind).addEventListener('click', () => safe(() => api.releaseNotes(mc, kind, $('select-' + kind).value || list[0].id)));
    $('save-' + kind).addEventListener('click', () => safe(async () => { const id = $('select-' + kind).value; if (!id) throw new Error('请先选择要另存为的组件版本。'); if (await api.saveFile({ minecraft: mc, kind, component: id })) { lastRequest = null; showPage('tasks'); } }));
  } catch (e) {
    if (selectedVersion?.id !== mc) return;
    loaded[kind] = null; $('body-' + kind).innerHTML = `<p class="error-text">${esc(e.message)}</p><button class="text-button" id="retry-${kind}">重新获取</button>`; $('retry-' + kind).addEventListener('click', () => loadComponent(kind));
  }
}
function clearComponent(kind) { delete selection[kind]; if ($('select-' + kind)) $('select-' + kind).value = ''; if ($('choice-' + kind)) $('choice-' + kind).textContent = '不安装'; }
function comboError() {
  if (selection.liteloader && (selection.fabric || selection.neoforge)) return 'LiteLoader 不能与 Fabric 或 NeoForge 同装。';
  if (selection.optifine && selection.neoforge) return 'OptiFine 不能与 NeoForge 自动组合安装。';
  if (selection.fabricapi && !selection.fabric) return 'Fabric API 需要先选择 Fabric。';
  if (selection.fabric && selection.optifine && !selection.optifabric) return '同时安装 Fabric 与 OptiFine，需要选择兼容的 OptiFabric。';
  if (selection.optifabric && (!selection.fabric || !selection.optifine)) return 'OptiFabric 需要同时选择 Fabric 和 OptiFine。';
  return '';
}
function updateSummary() {
  if (!selectedVersion) return;
  $('summary').textContent = `Minecraft ${selectedVersion.id}` + Object.keys(selection).map(k => ' + ' + componentInfo[k][0]).join('');
  $('target-summary').textContent = root ? '安装位置：' + root + '\\versions\\' + $('version-name').value : '尚未确认目录，点击安装后先核对位置。';
  const error = comboError();
  $('combo-notice').hidden = !error && !selection.optifine;
  $('combo-notice').textContent = error || 'OptiFine 与部分模组兼容性不佳，请按组件版本说明搭配。';
  $('install').disabled = busy || !!error;
}
function openDirectory() { $('verified').checked = false; $('confirm-directory').disabled = true; $('directory-dialog').showModal(); if (!candidates.length) scan(); else renderCandidates(); }
async function scan() {
  $('candidates').innerHTML = '<p class="muted">正在读取 PCL2 配置、快捷方式和常见游戏目录…</p>'; $('rescan').disabled = true;
  try { candidates = await api.discover(); chosen = candidates[0]?.path; renderCandidates(); }
  catch (e) { $('candidates').innerHTML = `<p class="error-text">${esc(e.message)}</p>`; }
  finally { $('rescan').disabled = false; }
}
function renderCandidates() {
  $('verified').checked = false; $('confirm-directory').disabled = true;
  if (!chosen || !candidates.some(c => c.path === chosen)) chosen = candidates[0]?.path;
  $('candidates').innerHTML = candidates.length ? candidates.map((c, i) => `<label class="candidate ${c.path === chosen ? 'selected' : ''}"><input type="radio" name="root" value="${i}" ${c.path === chosen ? 'checked' : ''}><div><strong>${esc(c.path)}</strong><p>${esc(c.sources.join('；'))}</p><small>${c.versions.length ? '已有版本：' + esc(c.versions.slice(0, 4).join('、')) + (c.versions.length > 4 ? ` 等 ${c.versions.length} 个` : '') : '尚未发现已安装版本，请特别注意核对位置。'}</small></div><button class="text-button" type="button" data-open-root="${i}">打开目录</button></label>`).join('') : '<p class="muted">没有可靠的目录候选。请点击“定位 PCL2 程序”，或在 PCL2 中核对后手动选择游戏目录。</p>';
  $('chosen-path').textContent = chosen || '尚未选择';
  document.querySelectorAll('input[name=root]').forEach(r => r.addEventListener('change', () => { chosen = candidates[Number(r.value)].path; renderCandidates(); }));
  document.querySelectorAll('[data-open-root]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); safe(() => api.openFolder(candidates[Number(b.dataset.openRoot)].path)); }));
}
function setRoot() {
  $('root-name').textContent = root.split(/[\\/]/).filter(Boolean).at(-1) || root;
  $('root-note').textContent = '目录已由你核对';
  $('directory-banner').innerHTML = `<span>⌖</span><div><strong>游戏目录已确认</strong><p>${esc(root)}</p></div><button class="small-button" id="change-root">重新核对</button>`;
  $('change-root').addEventListener('click', openDirectory); updateSummary();
}
async function startInstall() {
  if (busy) return;
  if (!token) { openDirectory(); toast('先核对目录，确认后再点击安装。'); return; }
  const error = comboError(); if (error) throw new Error(error);
  const request = { token, root, minecraft: selectedVersion.id, name: $('version-name').value.trim(), components: { ...selection } };
  await api.install(request); lastRequest = request; showPage('tasks');
}
let speedSample = { time: Date.now(), bytes: 0 }, currentSpeed = 0;
function progress(s) {
  busy = s.status === 'working'; $('task-dot').classList.toggle('busy', busy);
  $('no-task').hidden = true; $('task-panel').hidden = false;
  $('task-title').textContent = s.phase;
  $('task-subtitle').textContent = s.name || s.file || '';
  $('task-status').textContent = ({ working: '进行中', success: '已完成', error: '未完成', cancelled: '已取消' })[s.status] || s.status;
  $('progress-bar').classList.toggle('indeterminate', busy && !s.total);
  $('progress-bar').style.width = (s.status === 'success' ? 100 : s.total ? Math.min(100, s.completed / s.total * 100) : 0) + '%';
  $('progress-text').textContent = s.total ? `${s.completed || 0} / ${s.total} 项` : busy ? '正在处理…' : '';
  const now = Date.now(); if ((s.bytes || 0) < speedSample.bytes) speedSample = { time: now, bytes: 0 };
  if (now - speedSample.time > 800) { currentSpeed = Math.max(0, ((s.bytes || 0) - speedSample.bytes) / ((now - speedSample.time) / 1000)); speedSample = { time: now, bytes: s.bytes || 0 }; }
  $('speed-text').textContent = `${((s.bytes || 0) / 1048576).toFixed(1)} MB${busy ? ` · ${(currentSpeed / 1048576).toFixed(1)} MB/s` : ''}${s.source ? ' · ' + s.source : ''}`;
  $('task-error').hidden = !s.error; $('task-error').textContent = s.error || '';
  $('task-warning').hidden = !s.warning; $('task-warning').textContent = s.warning || '';
  $('task-log').textContent = (s.logs || []).join('\n'); $('task-log').scrollTop = $('task-log').scrollHeight;
  $('cancel-task').hidden = !busy; $('cancel-task').disabled = s.cancellable === false;
  $('retry-task').hidden = !lastRequest || !['error', 'cancelled'].includes(s.status);
  $('show-result').hidden = s.status !== 'success'; $('success-note').hidden = s.status !== 'success' || !s.name;
  $('task-icon').textContent = s.status === 'success' ? '✓' : s.status === 'error' ? '!' : '⇩'; updateSummary();
}
async function updateExtra() {
  const generation = ++extraGeneration, kind = $('extra-kind').value, mc = $('extra-mc').value;
  $('extra-component-label').hidden = ['server', 'client', 'fabric'].includes(kind); $('save-file').disabled = true;
  $('extra-note').textContent = kind === 'server' ? '服务端会同时生成启动脚本。首次运行后请自行阅读并接受 Minecraft EULA。' : kind === 'client' ? '保存同名版本目录中的 JSON 和 JAR；完整支持库与资源请使用自动安装。' : kind === 'fabric' ? '保存 Fabric 官方通用安装器；加载器版本在安装器中选择。' : '只保存文件，不运行安装器。';
  try {
    if (!['server', 'client'].includes(kind)) {
      $('extra-component').innerHTML = '<option>正在加载…</option>';
      const list = await api.components(kind, mc); if (generation !== extraGeneration) return;
      $('extra-component').innerHTML = list.length ? list.map(v => `<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('') : '<option value="">无对应版本</option>';
      $('save-file').disabled = !list.length;
    } else $('save-file').disabled = false;
  } catch (e) { if (generation === extraGeneration) { $('extra-component').innerHTML = '<option value="">获取失败</option>'; toast(e.message); } }
}
document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => showPage(b.dataset.page)));
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { showPage(b.dataset.view === 'game' ? 'download' : 'extra'); if (b.dataset.view === 'extra' && manifest) updateExtra(); }));
document.querySelectorAll('[data-window]').forEach(b => b.addEventListener('click', () => api.window(b.dataset.window)));
document.querySelectorAll('[data-goto-download]').forEach(b => b.addEventListener('click', () => showPage('download')));
document.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.filter; limit = 40; $('search').value = ''; document.querySelectorAll('[data-filter]').forEach(x => x.classList.toggle('active', x === b)); renderVersions(); }));
$('search').addEventListener('input', () => { limit = 60; renderVersions(); });
$('refresh').addEventListener('click', () => loadManifest(true));
$('back').addEventListener('click', () => { $('install-view').hidden = true; $('version-view').hidden = false; selectedVersion = null; });
$('version-notes').addEventListener('click', () => safe(() => api.releaseNotes(selectedVersion.id)));
$('version-name').addEventListener('input', updateSummary);
$('install').addEventListener('click', () => safe(startInstall));
$('select-root').addEventListener('click', openDirectory); $('root-shortcut').addEventListener('click', openDirectory);
$('close-directory').addEventListener('click', () => $('directory-dialog').close());
$('rescan').addEventListener('click', scan);
$('browse-root').addEventListener('click', () => safe(async () => { const r = await api.pickRoot(); if (r) { candidates = [r, ...candidates.filter(c => c.path !== r.path)]; chosen = r.path; renderCandidates(); } }));
$('locate-pcl').addEventListener('click', () => safe(async () => { const r = await api.pickPcl(); if (r) { candidates = r; chosen = r[0]?.path; renderCandidates(); } }));
$('verified').addEventListener('change', () => $('confirm-directory').disabled = !chosen || !$('verified').checked);
$('confirm-directory').addEventListener('click', () => safe(async () => { const r = await api.confirmRoot(chosen); root = r.root; token = r.token; setRoot(); $('directory-dialog').close(); toast('目录已确认。'); }));
$('cancel-task').addEventListener('click', () => safe(async () => { $('cancel-task').disabled = true; await api.cancel(); }));
$('retry-task').addEventListener('click', () => safe(async () => { if (lastRequest) await api.install(lastRequest); }));
$('show-result').addEventListener('click', () => safe(() => api.openResult())); $('show-log').addEventListener('click', () => safe(() => api.openLog()));
$('extra-mc').addEventListener('change', updateExtra); $('extra-kind').addEventListener('change', updateExtra);
$('save-file').addEventListener('click', () => safe(async () => { if (await api.saveFile({ minecraft: $('extra-mc').value, kind: $('extra-kind').value, component: $('extra-component').value })) { lastRequest = null; showPage('tasks'); } }));
$('save-settings').addEventListener('click', () => safe(async () => { const config = await api.network({ mode: $('source-mode').value, mirror: $('mirror-url').value.trim() }); sourceLabel(config); loaded = {}; toast('下载源设置已保存。'); await loadManifest(); }));
function sourceLabel(c) { $('source-label').textContent = c.mode === 'auto' ? '官方优先 · 镜像回退' : c.mode === 'official' ? '仅官方来源' : '指定镜像优先'; }
api.onProgress(progress);
safe(async () => { const b = await api.bootstrap(); $('app-version').textContent = '方块补全 ' + b.version; $('source-mode').value = b.settings.network.mode; $('mirror-url').value = b.settings.network.mirror; sourceLabel(b.settings.network); if (b.progress) progress(b.progress); await loadManifest(); });
