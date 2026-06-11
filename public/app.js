const state = {
  sources: [],
  items: [],
  runs: [],
  hermes: null,
  mode: 'static',
  canManage: false
};

const els = {
  searchInput: document.querySelector('#searchInput'),
  sourceFilter: document.querySelector('#sourceFilter'),
  typeFilter: document.querySelector('#typeFilter'),
  tagFilter: document.querySelector('#tagFilter'),
  sourceForm: document.querySelector('#sourceForm'),
  timeline: document.querySelector('#timeline'),
  summaryLine: document.querySelector('#summaryLine'),
  hermesBox: document.querySelector('#hermesBox'),
  refreshButton: document.querySelector('#refreshButton'),
  localSyncButton: document.querySelector('#localSyncButton'),
  hermesRunButton: document.querySelector('#hermesRunButton')
};

await refreshAll();

els.searchInput.addEventListener('input', debounce(loadItems, 250));
els.sourceFilter.addEventListener('change', loadItems);
els.typeFilter.addEventListener('change', loadItems);
els.tagFilter.addEventListener('change', loadItems);
els.refreshButton.addEventListener('click', runHermes);
els.hermesRunButton.addEventListener('click', runHermes);
els.localSyncButton.addEventListener('click', runLocalSync);
els.sourceForm.addEventListener('submit', createSource);

async function refreshAll() {
  await detectManagementApi();
  await Promise.all([loadSources(), loadHermes()]);
  await loadItems();
  renderMode();
}

async function loadSources() {
  state.sources = await fetchFirstJson(state.canManage ? ['/api/sources', 'sources.json'] : ['sources.json', '/api/sources'], []);
  renderSourceFilters();
}

async function loadHermes() {
  state.hermes = await fetchFirstJson(state.canManage ? ['/api/hermes', 'hermes-status.json'] : ['hermes-status.json', '/api/hermes'], {
    jobId: 'static',
    hermesBin: '本机后端',
    cronList: ''
  });
  renderHermes();
}

async function loadItems() {
  if (!state.allItems) {
    state.allItems = await fetchFirstJson(state.canManage ? ['/api/items', 'items.json'] : ['items.json', '/api/items'], []);
  }
  state.items = state.allItems.filter(matchesFilters);
  renderTimeline();
}

async function createSource(event) {
  event.preventDefault();
  if (!state.canManage) return;
  const submit = els.sourceForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  submit.textContent = '添加中';
  try {
    const form = new FormData(els.sourceForm);
    const payload = Object.fromEntries(form.entries());
    await fetchJson('/api/sources', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    els.sourceForm.reset();
    await refreshAll();
  } finally {
    submit.disabled = false;
    submit.textContent = '添加并同步';
  }
}

async function runHermes() {
  if (!state.canManage) return;
  await buttonWork([els.refreshButton, els.hermesRunButton], '触发中', async () => {
    await fetchJson('/api/hermes/run', { method: 'POST' });
    state.allItems = null;
    await loadHermes();
  });
}

async function runLocalSync() {
  if (!state.canManage) return;
  await buttonWork([els.localSyncButton], '同步中', async () => {
    await fetchJson('/api/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({})
    });
    state.allItems = null;
    await Promise.all([loadSources(), loadItems(), loadHermes()]);
  });
}

function renderSourceFilters() {
  const current = els.sourceFilter.value;
  els.sourceFilter.innerHTML = '<option value="">全部来源</option>';
  for (const source of state.sources) {
    const option = document.createElement('option');
    option.value = source.id;
    option.textContent = source.name;
    els.sourceFilter.append(option);
  }
  els.sourceFilter.value = current;

  const tags = [...new Set(state.sources.flatMap((source) => source.tags || []))].sort();
  const currentTag = els.tagFilter.value;
  els.tagFilter.innerHTML = '<option value="">全部标签</option>';
  for (const tag of tags) {
    const option = document.createElement('option');
    option.value = tag;
    option.textContent = tag;
    els.tagFilter.append(option);
  }
  els.tagFilter.value = currentTag;
}

function renderTimeline() {
  els.summaryLine.textContent = state.canManage
    ? `${state.items.length} 条资讯 · ${state.sources.length} 个 source`
    : `${state.items.length} 条资讯 · 浏览器侧搜索 · 静态展示`;
  els.timeline.innerHTML = '';
  if (!state.items.length) {
    els.timeline.innerHTML = '<div class="empty">暂无资讯。可以添加 source 后点击“本地同步”，或注册 Hermes cron 后点击“Hermes Run”。</div>';
    return;
  }
  for (const item of state.items) {
    const source = state.sources.find((candidate) => candidate.id === item.sourceId);
    const card = document.createElement('article');
    card.className = 'card';
    card.innerHTML = `
      <div class="node" aria-hidden="true"></div>
      <div class="card-body">
        <div class="card-head">
          <div>
            <div class="meta">${formatDate(item.publishedAt)} · ${escapeHtml(source?.name || item.sourceId || 'Unknown')}</div>
            <h3>${escapeHtml(item.title)}</h3>
          </div>
          <a class="link" href="${escapeAttr(item.originalUrl)}" target="_blank" rel="noreferrer">原文链接</a>
        </div>
        <p>${escapeHtml(item.summary || '暂无摘要')}</p>
        <div class="badges">
          <span class="badge type">${escapeHtml(typeName(item.type))}</span>
          ${(item.tags || []).map((tag) => `<span class="badge">${escapeHtml(tag)}</span>`).join('')}
        </div>
      </div>
    `;
    els.timeline.append(card);
  }
}

function renderHermes() {
  const jobId = state.hermes?.jobId || '未注册';
  const active = state.hermes?.cronList?.includes(jobId) && jobId !== '未注册';
  els.hermesBox.innerHTML = `
    <div>Job: ${escapeHtml(jobId)}</div>
    <div>状态: ${state.mode === 'static' ? '静态展示' : active ? '已注册' : '未检测到任务'}</div>
    <div>命令: ${escapeHtml(state.hermes?.hermesBin || '')}</div>
  `;
}

async function detectManagementApi() {
  if (window.RAN_INTEL_STATIC === true) {
    state.canManage = false;
    return;
  }
  try {
    await fetchJson('/api/hermes');
    state.canManage = true;
  } catch {
    state.canManage = false;
  }
}

function renderMode() {
  document.body.classList.toggle('static-page', !state.canManage);
  if (!state.canManage) {
    els.summaryLine.textContent = `${state.items.length} 条资讯 · 浏览器侧搜索 · 静态展示`;
  }
}

async function fetchFirstJson(urls, fallback) {
  for (const url of urls) {
    try {
      const data = await fetchJson(url);
      state.mode = url.startsWith('/api') ? 'local' : 'static';
      return data;
    } catch {
      continue;
    }
  }
  return fallback;
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || response.statusText);
  return data;
}

function matchesFilters(item) {
  const q = els.searchInput.value.toLowerCase().trim();
  const source = els.sourceFilter.value;
  const type = els.typeFilter.value;
  const tag = els.tagFilter.value;
  if (source && item.sourceId !== source) return false;
  if (type && item.type !== type) return false;
  if (tag && !(item.tags || []).includes(tag)) return false;
  if (!q) return true;
  const sourceName = state.sources.find((candidate) => candidate.id === item.sourceId)?.name || '';
  const haystack = [item.title, item.summary, item.originalUrl, sourceName, ...(item.tags || [])].join(' ').toLowerCase();
  return haystack.includes(q);
}

async function buttonWork(buttons, text, fn) {
  const originals = buttons.map((button) => button.textContent);
  buttons.forEach((button) => {
    button.disabled = true;
    button.textContent = text;
  });
  try {
    await fn();
  } finally {
    buttons.forEach((button, index) => {
      button.disabled = false;
      button.textContent = originals[index];
    });
  }
}

function debounce(fn, delay) {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, delay);
  };
}

function formatDate(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

function typeName(type) {
  return {
    standard: '标准',
    paper: '论文',
    news: '新闻',
    patent: '专利',
    wechat: '公众号'
  }[type] || type || '资讯';
}

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
  });
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}
