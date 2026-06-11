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
  sidebarToggle: document.querySelector('#sidebarToggle'),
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
els.sidebarToggle.addEventListener('click', toggleSidebar);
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

function renderTimeline() {
  els.summaryLine.textContent = state.canManage
    ? `${state.items.length} news`
    : `${state.items.length} news`;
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
            <div class="meta">${formatDate(item.publishedAt)}</div>
            <h3>${escapeHtml(item.title)}</h3>
          </div>
          <a class="link" href="${escapeAttr(item.originalUrl)}" target="_blank" rel="noreferrer">原文链接</a>
        </div>
        <p>${escapeHtml(item.summary || buildFallbackSummary(item))}</p>
        <div class="badges">
          <span class="badge type">${escapeHtml(typeName(item.type))}</span>
          <span class="badge source">${escapeHtml(source?.name || item.sourceId || 'Unknown')}</span>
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
  applySidebarPreference();
  if (!state.canManage) {
    els.summaryLine.textContent = `${state.items.length} news`;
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
  if (!q) return true;
  const sourceName = state.sources.find((candidate) => candidate.id === item.sourceId)?.name || '';
  const haystack = [item.title, item.summary, item.originalUrl, sourceName, ...(item.tags || [])].join(' ').toLowerCase();
  return haystack.includes(q);
}

function buildFallbackSummary(item) {
  return `This item covers ${item.title} and is included for standards and research tracking across 3GPP, O-RAN, and AI-RAN topics.`;
}

function toggleSidebar() {
  const shell = document.querySelector('.shell');
  const collapsed = !shell.classList.contains('sidebar-collapsed');
  localStorage.setItem('ran-intel-sidebar-collapsed', collapsed ? '1' : '0');
  applySidebarPreference();
}

function applySidebarPreference() {
  const shell = document.querySelector('.shell');
  const collapsed = localStorage.getItem('ran-intel-sidebar-collapsed') === '1';
  shell.classList.toggle('sidebar-collapsed', collapsed);
  els.sidebarToggle.textContent = collapsed ? '>' : '<';
  els.sidebarToggle.title = collapsed ? '展开侧边栏' : '收起侧边栏';
  els.sidebarToggle.setAttribute('aria-label', els.sidebarToggle.title);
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
