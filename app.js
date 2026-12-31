import { searchContent, groupSearchByType } from './search-engine.mjs?v=l1.0.2';

const app = document.querySelector('#app');
const toastEl = document.querySelector('#toast');
const KEYS = { font: 'sunzi.fontSize', favorites: 'sunzi.favorites.v1', history: 'sunzi.history.v1', sims: 'sunzi.simulations.v1', exercises: 'sunzi.exercises.v1' };
const CATEGORY = {
  A: { name: '明局', sub: '目标、条件与代价', glyph: '明', desc: '把“想不想”改成“为何值、要付什么、什么条件下不做”。' },
  B: { name: '识势', sub: '信息、比较与时机', glyph: '识', desc: '分清事实、推断与愿望；先找会改变判断的证据，不把一次信号当确定意图。' },
  C: { name: '用优', sub: '资源、聚焦与主动', glyph: '优', desc: '不在最硬处平均用力；把个人长处变成可重复的能力，用边界和次序争取主动。' },
  D: { name: '带队', sub: '目标、授权与执行', glyph: '带', desc: '把共同目标说成可执行的责任；授权同时给边界和反馈，不以威吓代替管理。' },
  E: { name: '应变', sub: '冲突、沟通与谈判', glyph: '变', desc: '先处理情绪与事实，再选回应；边界要明确，升级要有比例并保留记录。' },
  F: { name: '进退', sub: '风险、止损与复盘', glyph: '进', desc: '用未来价值与退出成本决定去留；危机先保全，复盘分开判断、执行与运气。' }
};
const RISK_LABELS = { financial: '财务与合同', legal: '法律与合规', privacy: '隐私与个人信息', discrimination: '公平与反歧视', other: '健康、安全或其他专业判断' };

const state = {
  content: null, catalog: null, refs: null, originals: null, route: parseHash(),
  favorites: readStored(KEYS.favorites, []), history: readStored(KEYS.history, []),
  simRuns: readStored(KEYS.sims, {}), exercisePicks: readStored(KEYS.exercises, {}),
  fontSize: Math.max(17, Math.min(23, Number(readStored(KEYS.font, 19)) || 19)),
  detectedRelease: null, replayQuery: ''
};

function readStored(key, fallback) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } }
function writeStored(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function lines(items, className = '') { return (items || []).map((item) => `<li class="${className}">${esc(item)}</li>`).join(''); }
function toast(message) { toastEl.textContent = message; toastEl.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => toastEl.classList.remove('show'), 2300); }
function fmtDate(iso, withTime = false) { try { return new Intl.DateTimeFormat('zh-CN', withTime ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(iso)); } catch { return String(iso || ''); } }
function parseHash() {
  const raw = (location.hash || '#/').replace(/^#/, '') || '/';
  const at = raw.indexOf('?');
  const path = at >= 0 ? raw.slice(0, at) : raw;
  const query = new URLSearchParams(at >= 0 ? raw.slice(at + 1) : '');
  let parts;
  try { parts = path.split('/').filter(Boolean).map(decodeURIComponent); } catch { parts = []; }
  return { path, parts, query, raw };
}
function navigate(hash) { if (location.hash === hash) { render(); return; } location.hash = hash; }

function buildCatalog(p) {
  const map = new Map();
  const add = (type, id, title, subtitle, route) => {
    const key = `${type}:${id}`;
    const kindLabel = { scenario: '困境', concept: '概念', simulation: '推演', exercise: '练习', reading: '精读', chapter: '原典', paragraph: '段落' }[type];
    map.set(key, { key, type, id, title, subtitle: subtitle || '', route: route || '#/', kindLabel });
  };
  for (const c of p.chapters) add('chapter', c.chapter_id, c.title, `第 ${c.chapter_no} 篇 · ${c.paragraphs.length} 段`, `#/chapter/${encodeURIComponent(c.chapter_id)}`);
  for (const r of p.close_readings) add('reading', r.record_id, r.title, `精读 · ${r.anchors?.[0] || ''}`, `#/reading/${encodeURIComponent(r.record_id)}`);
  for (const x of p.concepts) add('concept', x.id, x.term, '概念对照', `#/concept/${encodeURIComponent(x.id)}`);
  for (const x of p.dilemmas) add('scenario', x.id, x.title, `${x.id} · ${x.category} ${CATEGORY[x.category]?.name || ''}`, `#/scenario/${encodeURIComponent(x.id)}`);
  for (const x of p.simulations) add('simulation', x.id, x.title, '明示假设的条件推演', `#/sim/${encodeURIComponent(x.id)}`);
  for (const x of p.exercises) add('exercise', x.id, x.title, `练习 ${x.code}`, `#/practice/${encodeURIComponent(x.id)}`);
  for (const x of p.original_records) add('paragraph', x.paragraph_id, x.title || x.paragraph_id, x.paragraph_id, `#/chapter/${encodeURIComponent(x.paragraph_id.slice(0, 5))}?p=${encodeURIComponent(x.paragraph_id)}`);
  return map;
}

function buildReferences(p) {
  const byParagraph = new Map();
  const touch = (pid) => { if (!byParagraph.has(pid)) byParagraph.set(pid, { scenarios: [], concepts: [], simulations: [], exercises: [], readings: [] }); return byParagraph.get(pid); };
  const add = (pid, kind, id) => { const entry = touch(pid); if (!entry[kind].includes(id)) entry[kind].push(id); };
  for (const x of p.dilemmas) for (const pid of x.anchors || []) add(pid, 'scenarios', x.id);
  for (const x of p.concepts) for (const pid of x.anchors || []) add(pid, 'concepts', x.id);
  for (const x of p.simulations) for (const pid of x.anchors || []) add(pid, 'simulations', x.id);
  for (const x of p.exercises) for (const pid of x.anchors || []) add(pid, 'exercises', x.id);
  for (const x of p.close_readings) for (const pid of x.anchors || []) add(pid, 'readings', x.record_id);
  return byParagraph;
}

function meta(key) { return state.catalog?.get(key); }
function isFavorite(key) { return state.favorites.some((item) => item.key === key); }
function favButton(key, small = false) {
  const item = meta(key);
  if (!item) return '';
  const active = isFavorite(key);
  return `<button type="button" class="fav-btn btn btn-quiet btn-small${active ? ' is-favorite' : ''}" data-action="toggle-fav" data-key="${esc(key)}" aria-pressed="${active}" aria-label="${active ? '取消收藏' : '收藏'}《${esc(item.title)}》"><span aria-hidden="true">${active ? '★' : '☆'}</span> ${active ? '已收藏' : (small ? '收藏' : '收藏这一条')}</button>`;
}
function anchorLabel(pid) { return state.originals?.get(pid)?.label || pid; }
function anchorHref(pid, fromKey) { return `#/chapter/${encodeURIComponent(pid.slice(0, 5))}?p=${encodeURIComponent(pid)}&from=${encodeURIComponent(fromKey)}`; }
function anchorChips(ids, fromKey) { return `<div class="chip-row">${(ids || []).map((pid) => `<a class="chip chip-anchor" href="${anchorHref(pid, fromKey)}">${esc(anchorLabel(pid))} <span aria-hidden="true">↗</span></a>`).join('')}</div>`; }
function recordCards(keys, title) {
  const cards = keys.map(meta).filter(Boolean);
  if (!cards.length) return '';
  return `<section class="article-section"><h2>${esc(title)}</h2><div class="link-card-grid">${cards.map((item) => `<a class="return-card" href="${item.route}"><small>${item.kindLabel}${item.type === 'scenario' ? ' · ' + esc(item.id) : ''}</small><strong>${esc(item.title)}</strong></a>`).join('')}</div></section>`;
}
function returnCards(refs) { return (refs || []).map((ref) => {
  const item = meta(`scenario:${ref}`) || meta(`exercise:${ref}`) || meta(`simulation:${ref}`) || meta(`reading:${ref}`) || meta(`concept:${ref}`);
  return item ? `<a class="return-card" href="${item.route}"><small>${item.kindLabel}</small><strong>${esc(item.title)}</strong></a>` : '';
}).join(''); }

function shell(inner, active) {
  const version = state.content?.label || '';
  const nav = [['shelves', '#/scenarios', '困境'], ['chapters', '#/chapters', '原典'], ['search', '#/search', '随查'], ['labs', '#/simulations', '推演'], ['exercises', '#/exercises', '练习']];
  return `<header class="site-header"><div class="header-inner">
    <a class="brand" href="#/" aria-label="遇事不慌首页"><span class="brand-seal" aria-hidden="true">孙子<br>兵法</span><span class="brand-copy"><strong>遇事不慌</strong><small>孙子兵法 · 第一册</small></span></a>
    <nav class="main-nav" aria-label="主要导航">${nav.map(([id, href, label]) => `<a data-nav="${id}" href="${href}"${active === id ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <div class="header-tools" aria-label="阅读工具"><button type="button" class="tool-btn tool-font" data-action="font-dec" aria-label="调小字号" title="调小字号">A−</button><button type="button" class="tool-btn tool-font" data-action="font-inc" aria-label="调大字号" title="调大字号">A＋</button><a class="tool-btn tool-label" href="#/favorites" aria-label="我的收藏" title="我的收藏">收藏</a><a class="tool-btn tool-label" href="#/history" aria-label="阅读记录" title="阅读记录">记录</a></div>
  </div></header><main id="main-content" tabindex="-1">${inner}</main>${footer(version)}`;
}

function footer(version) {
    return `<footer class="site-footer"><div class="footer-inner"><div class="footer-brand"><span class="brand-seal" aria-hidden="true">孙子<br>兵法</span><div><strong>遇事不慌 · 孙子兵法</strong><p>有事随查，平时观读，拿不准时把条件走一遍。原文只作准确引用，白话、解释与建议分层呈现。</p></div></div><div class="footer-col"><h3>使用</h3><a href="#/scenarios">六类十八境</a><a href="#/chapters">十三篇原典</a><a href="#/simulations">三组互动推演</a><a href="#/exercises">多路径练习</a></div><div class="footer-col"><h3>本册与数据</h3><a href="#/favorites">我的收藏</a><a href="#/history">阅读记录</a><a href="#/about">版本与边界</a></div></div><div class="footer-bottom"><span>轻量在线学习版 L1.0 · 内容快照 ${esc(version)}｜无需登录，直接阅读、随查与练习</span><span>收藏、记录、字号与学习选择只存当前浏览器，不上传</span></div></footer>`;
}

function render({ keepScroll = false } = {}) {
  if (!state.content) return;
  const y = window.scrollY;
  state.route = parseHash();
  const view = routeView(state.route);
  app.innerHTML = shell(view.html, view.active || routeActive(state.route));
  document.documentElement.style.setProperty('--reading-size', `${state.fontSize}px`);
  document.title = view.title ? `${view.title}｜孙子兵法·遇事不慌` : '孙子兵法 · 遇事不慌';
  if (keepScroll) window.scrollTo(0, y);
  else if (view.focusId) requestAnimationFrame(() => { const target = document.getElementById(view.focusId); if (target) target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); });
  else window.scrollTo(0, 0);
}

function routeActive(route) {
  const head = route.parts[0] || '';
  if (head === 'search') return 'search';
  if (['scenario', 'scenarios'].includes(head)) return 'shelves';
  if (['chapter', 'chapters', 'reading', 'concept', 'concepts'].includes(head)) return 'chapters';
  if (['sim', 'simulations'].includes(head)) return 'labs';
  if (['practice', 'exercises'].includes(head)) return 'exercises';
  return '';
}

function routeView(route) {
  const [head = '', id = ''] = route.parts;
  if (!head) return viewHome();
  if (head === 'search') return viewSearch(route.query.get('q') || '');
  if (head === 'scenarios') return viewScenarios(route.query.get('cat') || '');
  if (head === 'scenario') return viewScenario(decodeParam(id));
  if (head === 'chapters') return viewChapters();
  if (head === 'chapter') return viewChapter(decodeParam(id), route.query);
  if (head === 'reading') return viewReading(decodeParam(id));
  if (head === 'concepts') return viewConcepts();
  if (head === 'concept') return viewConcept(decodeParam(id));
  if (head === 'simulations') return viewSimulations();
  if (head === 'sim') return viewSimulation(decodeParam(id), route.query);
  if (head === 'exercises') return viewExercises(route.query.get('cat') || '');
  if (head === 'practice') return viewPractice(decodeParam(id));
  if (head === 'favorites') return viewFavorites();
  if (head === 'history') return viewHistory();
  if (head === 'about') return viewAbout();
  return { title: '页面不存在', html: `<div class="page narrow"><div class="empty-state"><h1>这一页不在册中</h1><p>链接可能写错了，或维护台更新后内容位置发生了变化。</p><a class="btn btn-primary" href="#/">回到首页</a></div></div>` };
}
function decodeParam(value) { try { return decodeURIComponent(value); } catch { return value; } }

// Home
function viewHome() {
  const p = state.content.package;
  const c = p.counts;
  const quoteRecord = p.original_records.find((record) => record.paragraph_id === 'SZ-04-04');
  const examples = ['已经投了很久，不甘心停', '被当众骂', '预算只够保两条', '对手突然松口'];
  const featured = ['KJ-F1', 'KJ-A1', 'KJ-E1'].map((key) => p.dilemmas.find((item) => item.id === key)).filter(Boolean);
  const paths = [
    ['查', '遇事随查', '用你此刻的说法找相近处境；看它命中了哪些人工词，再决定要不要读下去。', '#/search', 'data-glyph="查"'],
    ['读', '回到原典', '十三篇原文与项目白话同号对照；从任一场景进来，段落会被标出，也能原路返回。', '#/chapters', 'data-glyph="读"'],
    ['练', '把条件走一遍', '推演只用明示规则与初值；练习同时保留三条路径，新证据出现时可以改判。', '#/simulations', 'data-glyph="练"']
  ];
  return { active: '', html: `<section class="hero"><div class="hero-inner"><div class="hero-copy">
      <p class="hero-kicker">第一册 · 孙子兵法 · ${esc(state.content.label)}</p><h1 class="display-title">遇事不慌</h1>
      <p class="hero-sub">把此刻的难处说具体一点。先找到相近的处境，再回原典看条件、代价与边界。</p>
      <form class="hero-search" data-search-form role="search"><label class="sr-only" for="hero-q">描述你此刻的处境</label><input id="hero-q" name="q" type="search" autocomplete="off" maxlength="120" placeholder="比如：已经投了很久，不甘心停"><button class="btn btn-primary" type="submit">查找这一步</button></form>
      <div class="hero-examples"><span>试着这样查</span>${examples.map((q) => `<button type="button" data-search-example="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <ul class="hero-facts" aria-label="首版内容规模"><li><strong>${c.chapters}</strong><span>篇锁定原文</span></li><li><strong>${c.dilemmas}</strong><span>个具体处境</span></li><li><strong>${c.simulations}</strong><span>组可复原推演</span></li><li><strong>${c.exercises}</strong><span>个多路径练习</span></li></ul>
    </div><div class="hero-leaf" aria-label="今日读一页"><div class="leaf-sheet"><div class="leaf-seal" aria-hidden="true">先胜<br>后战</div><div class="leaf-label"><span>今日一页</span><span>军形篇 · ${esc(quoteRecord?.paragraph_id || '')}</span></div><blockquote class="leaf-quote" style="margin-left:0"><span>胜兵先胜而后求战，</span><span>败兵先战而后求胜。</span></blockquote><div class="leaf-source"><span>原文只作准确引用；解释与建议另分层。</span><a href="${anchorHref('SZ-04-04', '')}">读原文与白话 →</a></div></div></div>
    </div></section>
    <section class="home-section section" aria-labelledby="paths-title"><div class="section-heading"><div><p class="eyebrow">三条使用路径</p><h2 class="section-title" id="paths-title">从你现在的需要开始</h2></div></div><div class="path-grid">${paths.map(([index, title, text, href, attr], i) => `<article class="card path-card" ${attr}><span class="path-index">0${i + 1} / ${index}</span><h3>${title}</h3><p>${text}</p><a class="text-link" href="${href}">${i === 0 ? '去查一个处境' : i === 1 ? '展开十三篇' : '先走一遍推演'}</a></article>`).join('')}</div></section>
    <section class="home-section section" aria-labelledby="category-title"><div class="section-heading"><div><p class="eyebrow">六类判断动作</p><h2 class="section-title" id="category-title">先看要处理的是哪一种难</h2><p>类别表示判断重心，不是给人贴标签，也不是六套话术。</p></div><a class="text-link" href="#/scenarios">看全部 ${c.dilemmas} 境</a></div><div class="category-grid">${Object.entries(CATEGORY).map(([letter, item]) => `<article class="card category-card"><div class="category-letter"><b>${letter}</b><span>${item.name} · ${item.sub}</span></div><h3>${p.dilemmas.find((x) => x.id.endsWith(letter + '1'))?.title || item.sub}</h3><p>${item.desc}</p><a class="chip" href="#/scenarios?cat=${letter}">查看 ${letter} 类三境</a></article>`).join('')}</div></section>
    <section class="home-section section" aria-labelledby="featured-title"><div class="section-heading"><div><p class="eyebrow">从常见处进入</p><h2 class="section-title" id="featured-title">先选一个离你最近的处境</h2></div></div><div class="featured-list">${featured.map((item) => `<a class="card card-link scenario-mini" href="#/scenario/${esc(item.id)}"><span class="badge">${esc(item.category)} ${esc(CATEGORY[item.category].name)} · ${esc(item.id)}</span><h3>${esc(item.title)}</h3><p>${esc(item.utterances?.[0] || item.case.slice(0, 54))}</p><span class="text-link">读这个处境</span></a>`).join('')}</div></section>
    <section class="home-section section" aria-labelledby="lab-title"><div class="lab-showcase"><div><p class="eyebrow">互动推演</p><h2 id="lab-title">同一个选择，因前一步不同而改写</h2><p>每组四个节点。先看明示假设与初始状态，再作选择；每一步只按公开规则更新。结果不是现实预测，任何时候都能撤销、重置或凭复原码重放。</p><a class="btn" href="#/simulations">选择一组推演</a></div><div class="lab-list">${p.simulations.map((sim) => `<a class="lab-row" href="#/sim/${esc(sim.id)}"><b>${esc(sim.group || sim.id)}</b><span>${esc(sim.title)}</span><small>${sim.nodes.length} 个节点 →</small></a>`).join('')}</div></div></section>
    <section class="home-section boundary-strip"><span class="boundary-mark" aria-hidden="true">界</span><p>${esc(p.boundary_summary?.[0] || '')} ${esc(p.boundary_summary?.[1] || '')}</p><a class="text-link" href="#/about">看本册边界</a></section>` };
}

// Catalogues
function viewScenarios(category) {
  const p = state.content.package;
  const active = CATEGORY[category] ? category : '';
  const items = p.dilemmas.filter((item) => !active || item.category === active);
  return { active: 'shelves', title: '六类十八境', html: `<div class="page"><header class="page-head"><p class="eyebrow">遇事先把处境说准</p><h1 class="page-title">六类十八境</h1><p class="lede">每一境有两种以上说法、三条条件路径、参考表达与不可越过的边界。先看自己最接近哪一境；若问题实质变了，再转去更合适的一境。</p></header><nav class="filter-tabs" aria-label="按判断类别筛选"><a class="filter-tab${!active ? ' active' : ''}" href="#/scenarios">全部 18</a>${Object.entries(CATEGORY).map(([letter, item]) => `<a class="filter-tab${active === letter ? ' active' : ''}" href="#/scenarios?cat=${letter}">${letter} ${item.name}</a>`).join('')}</nav><div class="listing-grid">${items.map((item) => `<a class="card card-link scenario-card" href="#/scenario/${esc(item.id)}"><div class="card-meta"><span class="badge">${esc(item.id)} · ${esc(item.category)} ${esc(CATEGORY[item.category].name)}</span><span class="small muted">${item.paths.length} 条路径</span></div><h2>${esc(item.title)}</h2><p class="quote">“${esc(item.utterances?.[0] || '')}”</p><footer><span>${esc(CATEGORY[item.category].sub)}</span><span aria-hidden="true">读这一境 →</span></footer></a>`).join('')}</div></div>` };
}

function viewChapters() {
  const p = state.content.package;
  return { active: 'chapters', title: '十三篇原典', html: `<div class="page"><header class="page-head"><p class="eyebrow">锁定底本 · 原文与项目白话同号</p><h1 class="page-title">十三篇原典</h1><p class="lede">《计篇》到《用间篇》，共 ${p.counts.original_paragraphs} 段。原文只逐字引用；白话是项目新译，不代表唯一解释。每段都可以反查相关的精读、困境、推演与练习。</p></header><div class="chapter-grid">${p.chapters.map((c) => `<a class="card card-link chapter-card" href="#/chapter/${esc(c.chapter_id)}"><span class="chapter-no">${String(c.chapter_no).padStart(2, '0')}</span><span><strong>${esc(c.title)}</strong><small>${c.paragraphs.length} 段 · ${c.reading_chars} 字</small></span></a>`).join('')}</div><section class="section"><div class="section-heading"><div><p class="eyebrow">先读概念，再谈迁移</p><h2 class="section-title">十五张概念对照</h2><p>每张都有原文证据、容易误读之处与明确的不可迁移边界。</p></div></div><div class="concept-grid">${p.concepts.map((x) => `<a class="card card-link concept-card" href="#/concept/${esc(x.id)}"><span class="badge badge-green">${esc(x.id)}</span><h2>${esc(x.term)}</h2><p>${esc(x.definition.slice(0, 62))}…</p></a>`).join('')}</div></section></div>` };
}

function viewConcepts() {
  const p = state.content.package;
  return { active: 'chapters', title: '概念对照', html: `<div class="page"><header class="page-head"><p class="eyebrow">古义 · 常见误读 · 现代条件</p><h1 class="page-title">概念对照</h1></header><div class="concept-grid">${p.concepts.map((x) => `<a class="card card-link concept-card" href="#/concept/${esc(x.id)}"><span class="badge badge-green">${esc(x.id)}</span><h2>${esc(x.term)}</h2><p>${esc(x.definition)}</p></a>`).join('')}</div></div>` };
}

function viewSimulations() {
  const p = state.content.package;
  return { active: 'labs', title: '互动推演', html: `<div class="page"><header class="page-head"><p class="eyebrow">教学示意 · 明示假设 · 确定性重放</p><h1 class="page-title">把一条路走一遍</h1><p class="lede">三组推演分别练资源集中、冲突回应与续投止损。它们只展示选定假设下规则如何推演结果；不会估计现实概率，也不能替你做现实决定。</p></header><div class="sim-notice"><span class="seal-symbol">示</span><div><strong>先看这句声明</strong><p>${esc(p.simulations[0].schematic_notice)}</p></div></div><div class="listing-grid section">${p.simulations.map((sim) => `<a class="card card-link scenario-card" href="#/sim/${esc(sim.id)}"><div class="card-meta"><span class="badge badge-green">${esc(sim.group || sim.id)} · 4 节点</span><span class="small muted">${sim.outcomes.length} 种结局</span></div><h2>${esc(sim.title)}</h2><p class="quote">${esc(sim.purpose)}</p><footer><span>${esc(sim.reset_token)}</span><span>进入推演 →</span></footer></a>`).join('')}</div></div>` };
}

function viewExercises(category) {
  const p = state.content.package;
  const active = CATEGORY[category] ? category : '';
  const items = p.exercises.filter((item) => !active || item.category === active);
  return { active: 'exercises', title: '多路径练习', html: `<div class="page"><header class="page-head"><p class="eyebrow">没有情商分，也没有唯一答案</p><h1 class="page-title">多路径练习</h1><p class="lede">先选此刻更倾向的一条路，再看它依赖哪些证据、可能得到什么、要付什么代价，以及什么新事实会让你改判。三条路径都可能在一定条件下成立。</p></header><nav class="filter-tabs" aria-label="按判断类别筛选"><a class="filter-tab${!active ? ' active' : ''}" href="#/exercises">全部 12</a>${Object.entries(CATEGORY).map(([letter, item]) => `<a class="filter-tab${active === letter ? ' active' : ''}" href="#/exercises?cat=${letter}">${letter} ${item.name}</a>`).join('')}</nav><div class="listing-grid">${items.map((item) => `<a class="card card-link scenario-card" href="#/practice/${esc(item.id)}"><div class="card-meta"><span class="badge">${esc(item.code)} · ${esc(item.category)} ${esc(CATEGORY[item.category].name)}</span><span class="small muted">3 条路径</span></div><h2>${esc(item.title)}</h2><p class="quote">${esc(item.objective)}</p><footer><span>${esc(item.transfer_task.slice(0, 20))}…</span><span>开始练习 →</span></footer></a>`).join('')}</div></div>` };
}

// Search
function suggestionCards(items) { return items?.length ? `<div class="suggestion-list">${items.map((item) => `<a class="card card-link suggestion" href="${item.url}"><small>${esc(item.kindLabel)} · ${esc(item.id)}</small><strong>${esc(item.title)}</strong></a>`).join('')}</div>` : ''; }

function policyView(result, suggestions) {
  const mode = result.mode;
  const policy = result.policy || {};
  const tone = ['crisis', 'safety'].includes(mode) ? 'crisis' : mode === 'support' ? 'support' : ['boundary-only', 'boundary-with-results', 'out-of-scope'].includes(mode) ? 'boundary' : 'calm';
  const badge = { crisis: '安全优先', safety: '人身安全优先', support: '先照顾感受', 'boundary-only': '价值边界', 'boundary-with-results': '边界提醒', 'out-of-scope': '范围说明', unmapped: '诚实说明', generic: '请再具体一点', empty: '无结果说明' }[mode] || '检索说明';
  let title = policy.title || (mode === 'empty' ? '没有可靠命中' : '暂时没有合适的兵法内容');
  let message = policy.message || '';
  let suggestionsHtml = '';
  if (['boundary-only', 'boundary-with-results', 'out-of-scope', 'unmapped', 'generic'].includes(mode) && result.suggestions?.length) {
    suggestionsHtml = `<section class="suggestion-block"><h2>${mode === 'boundary-only' ? '若你想处理的是守住边界，可从这些真实处境读起' : '可以从这里继续'}</h2>${suggestionCards(result.suggestions)}</section>`;
  }
  return `<div class="policy-card card ${tone}" role="status"><span class="badge ${tone === 'crisis' ? 'badge-red' : tone === 'boundary' ? '' : 'badge-green'}">${badge}</span><h2>${esc(title)}</h2><p>${esc(message)}</p></div>${suggestionsHtml}`;
}

function viewSearch(query) {
  const result = searchContent(state.content, query);
  const grouped = groupSearchByType(result.results || []);
  const order = ['scenario', 'concept', 'simulation', 'exercise', 'reading', 'chapter', 'paragraph'];
  const groupNames = { scenario: '困境', concept: '概念对照', simulation: '互动推演', exercise: '多路径练习', reading: '重点精读', chapter: '原典篇章', paragraph: '原文与白话' };
  let body = '';
  if (result.mode === 'idle') {
    body = `<div class="empty-state"><h2>把处境说得具体一点</h2><p>可以写一个动作、一句别人说的话，或你正卡住的那一步。首版只按人工词表、标签和原文精确匹配，不猜词，也不假装读心。</p></div>`;
  } else if (['results', 'boundary-with-results'].includes(result.mode)) {
    const policyBanner = result.mode === 'boundary-with-results' ? policyView(result, []) : '';
    body = `${policyBanner}<div class="search-summary"><strong>“${esc(result.query)}”</strong><span>找到 ${result.total} 条可用入口</span></div>${order.filter((type) => grouped[type]?.length).map((type) => `<section class="result-group"><h2>${groupNames[type]}</h2><div class="result-list">${grouped[type].map((item) => `<a class="card card-link result-card" href="${item.url}"><h3><span class="result-kind">${esc(item.kindLabel)}</span>${esc(item.title)}</h3><span class="result-arrow" aria-hidden="true">→</span><p>${esc(item.subtitle)}</p>${item.contextNote ? `<div class="note">${esc(item.contextNote)}</div>` : ''}${item.reasons?.length ? `<div class="match-reasons">${item.reasons.map((reason) => `<span class="match-reason">${esc(reason)}</span>`).join('')}</div>` : ''}</a>`).join('')}</div></section>`).join('')}`;
  } else if (result.mode === 'empty') {
    body = `${policyView(result, [])}<section class="suggestion-block"><h2>或者从这些相关处境继续找</h2>${suggestionCards(result.suggestions)}</section>`;
  } else {
    body = policyView(result, []);
  }
  return { active: 'search', title: '遇事随查', html: `<div class="page"><header class="page-head search-page-head"><p class="eyebrow">人工词表 · 同义词召回 · 每条命中可解释</p><h1 class="page-title">遇事随查</h1><form class="search-box" data-search-form role="search"><label class="sr-only" for="search-q">输入此刻的处境</label><input id="search-q" name="q" type="search" autocomplete="off" maxlength="120" value="${esc(query)}" placeholder="比如：已经投了很久，不甘心停"><button class="btn btn-primary" type="submit">查找</button></form><p class="search-method">首版不调用大模型，不做拼音与自动纠错。命中来自人工整理的标签、规范词与口语变体；结果会标明为什么出现。</p></header>${body}</div>` };
}

// Scenario
function viewScenario(id) {
  const item = state.content.package.dilemmas.find((dilemma) => dilemma.id === id);
  if (!item) return missingView('没有找到这个困境');
  const key = `scenario:${item.id}`;
  const routes = item.paths.map((route, index) => `<article class="card route-card" data-route="${index + 1}"><span class="route-id">${esc(route.id)} · 路径 ${index + 1}</span><h3>${esc(route.name)}</h3><dl class="route-grid"><div class="route-fact full"><dt>何时成立</dt><dd>${esc(route.when_valid)}</dd></div><div class="route-fact"><dt>先做这一步</dt><dd>${esc(route.first_step)}</dd></div><div class="route-fact"><dt>行动提示</dt><dd>${esc(route.action_tip)}</dd></div><div class="route-fact route-benefit"><dt>可能收益</dt><dd>${esc(route.benefit)}</dd></div><div class="route-fact route-cost"><dt>可能代价</dt><dd>${esc(route.cost)}</dd></div><div class="route-fact"><dt>可以继续的信号</dt><dd>${esc(route.continue_signals)}</dd></div><div class="route-fact"><dt>应当停止的信号</dt><dd>${esc(route.stop_conditions)}</dd></div></dl>${anchorChips(route.anchors, key)}</article>`).join('');
  const scripts = item.scripts.map((script, index) => `<article class="script-card"><div class="script-head"><h3>${esc(script.to)}</h3><button type="button" class="btn btn-quiet btn-small" data-action="copy-script" data-copy-target="script-${esc(item.id)}-${index}">复制参考表达</button></div><p class="tip">${esc(script.tip)}</p><blockquote id="script-${esc(item.id)}-${index}">${esc(script.text)}</blockquote></article>`).join('');
  const branches = item.reaction_branches.map((branch, index) => `<article class="card branch-card"><span class="route-id">反应分支 ${index + 1}</span><p class="branch-signal">${esc(branch.signal)}</p><ul class="branch-readings" aria-label="可能的解释">${branch.readings.map((reading) => `<li>${esc(reading)}</li>`).join('')}</ul><dl class="branch-detail"><div><dt>先核实</dt><dd>${esc(branch.verify)}</dd></div><div><dt>可以回应</dt><dd>${esc(branch.reply)}</dd></div></dl></article>`).join('');
  const html = `<article class="page"><header class="article-header"><p class="eyebrow">${esc(item.id)} · ${esc(item.category)} ${esc(CATEGORY[item.category]?.name || '')} · ${esc(CATEGORY[item.category]?.sub || '')}</p><h1 class="article-title">${esc(item.title)}</h1><div class="article-header-actions">${favButton(key)}<a class="btn btn-quiet btn-small" href="${anchorHref(item.anchors[0], key)}">先看原典依据 ${item.anchors.length} 段</a></div><div class="scenario-lead">${item.utterances.map((utterance) => `<p>“${esc(utterance)}”</p>`).join('')}</div></header>
    <div class="article-layout"><div class="article-main">
      <section class="article-section" id="scenario-overview"><div class="lead-box"><h2>先看情境</h2><p>${esc(item.case)}</p></div>${item.risk_flags?.length ? `<div class="notice-danger" role="note"><strong>需要优先处理的风险：</strong>${item.risk_flags.map((flag) => RISK_LABELS[flag] || flag).join('；')}。必要时先咨询相应专业人员或正规渠道。</div>` : ''}</section>
      <section class="article-section"><h2>已经知道与还不知道</h2><h3>已知事实</h3><ul class="fact-list">${lines(item.known)}</ul><h3>先查清的关键未知</h3><div class="question-list">${item.unknowns.map((unknown) => `<div class="question-item"><strong>${esc(unknown.question)}</strong><span>怎么查：${esc(unknown.check)}</span></div>`).join('')}</div></section>
      <section class="article-section"><h2>牵扯到谁，受什么约束</h2><div class="two-column-facts"><div class="plain-panel"><h3>相关的人与正当关切</h3><ul>${lines(item.stakeholders)}</ul></div><div class="plain-panel"><h3>现实约束</h3><ul>${lines(item.constraints)}</ul></div></div></section>
      <section class="article-section"><h2>原典只提供哪些视角</h2>${item.interpretations.map((reading) => `<div class="plain-panel" style="margin-bottom:10px"><p style="margin:0 0 11px">${esc(reading.text)}</p>${anchorChips(reading.anchors, key)}</div>`).join('')}</section>
      <section class="article-section"><div class="lead-box"><h2>怎样在三条路之间选</h2><p>${esc(item.recommendation_rule)}</p></div></section>
      <section class="article-section" id="paths"><h2>三条条件路径</h2><p class="muted">路径不是“上中下策”。先看“何时成立”和“应当停止的信号”，再看第一步是否足够可逆。</p><div class="path-stack">${routes}</div></section>
      <section class="article-section" id="scripts"><h2>可以说出口的表达</h2><p class="muted">参考表达需要按事实、关系与语境改写，不保证对方接受，也不是操控话术。</p><div class="path-stack">${scripts}</div></section>
      <section class="article-section" id="reactions"><h2>对方可能怎样回应</h2><p class="muted">同一种反应往往有不止一种解释。先核实，再回应；以下不是读心结论。</p><div class="path-stack">${branches}</div></section>
      <section class="article-section" id="boundaries"><h2>使用边界与红线</h2><div class="boundary-box"><h3>先看不能越过的线</h3><ul>${lines(item.redlines)}</ul></div><div class="notice-warning" style="margin-top:12px"><strong>使用边界</strong><ul style="margin:8px 0 0;padding-left:1.2em">${lines(item.boundaries)}</ul></div></section>
      <section class="article-section"><h2>提前预防</h2><ul class="fact-list">${lines(item.prevention)}</ul><h2 style="margin-top:30px">带走两个问题</h2><ul class="reflection-list">${lines(item.reflections)}</ul></section>
      <section class="source-section"><h2>带着这境，回到原典</h2><p>以下每一条都定位到锁定段落；从段落页也可以带着上下文返回本境。</p>${anchorChips(item.anchors, key)}</section>
    </div><aside class="article-aside" aria-label="页内导航"><div class="card aside-card aside-nav"><h3>本页</h3><button type="button" data-action="scroll-to" data-target="scenario-overview">先看情境</button><button type="button" data-action="scroll-to" data-target="paths">三条路径</button><button type="button" data-action="scroll-to" data-target="scripts">参考表达</button><button type="button" data-action="scroll-to" data-target="reactions">对方反应</button><button type="button" data-action="scroll-to" data-target="boundaries">边界与红线</button></div><div class="card aside-card"><h3>这不是唯一答案</h3><p>页面给的是条件化判断支架。涉及医疗、法律、财务、劳动或人身安全，先找相应专业人员与正规渠道。</p></div></aside></div></article>`;
  return { title: item.title, html };
}

function missingView(title) {
  return { title, html: `<div class="page narrow"><div class="empty-state"><h1>${esc(title)}</h1><p>这条链接可能来自旧版本，或记录编号已经调整。内容维护台保留历史快照，当前版本里找不到它。</p><a class="btn btn-primary" href="#/">回到首页</a></div></div>` };
}

// Close reading
function viewReading(id) {
  const item = state.content.package.close_readings.find((reading) => reading.record_id === id);
  if (!item) return missingView('没有找到这则精读');
  const key = `reading:${item.record_id}`;
  return { title: item.title, html: `<article class="page narrow"><header class="article-header"><p class="eyebrow">重点精读 · ${esc(item.record_id)} · ${esc(item.anchors.join('、'))}</p><h1 class="article-title">${esc(item.title)}</h1><div class="article-header-actions">${favButton(key)}<a class="btn btn-quiet btn-small" href="${anchorHref(item.anchors[0], key)}">定位原典段落</a></div></header>
    <div class="article-section" style="margin-top:30px"><span class="voice-label">原文 · 逐字引用</span><blockquote class="reading-original">${esc(item.original_text)}<cite>${esc(item.anchors.join('、'))} · 点击下方“定位原典段落”可看上下文与白话</cite></blockquote></div>
    <section class="article-section"><div class="card explanation-block"><span class="voice-label plain">作者解释 · 读通</span><h2>这一段在说什么</h2><p>${esc(item.read)}</p></div><div class="card explanation-block"><span class="voice-label plain">作者解释 · 用稳</span><h2>可以迁移到哪里，哪里不能去</h2><p>${esc(item.use_stable)}</p></div></section>
    <section class="article-section"><h2>原典定位</h2><p class="muted">原文、白话与内部审校信息只来自锁定底本；本页的“读通”“用稳”均是作者解释，不是孙子原话。</p>${anchorChips(item.anchors, key)}</section>
    ${recordCards(item.return_to.map((ref) => (ref.startsWith('KJ-') ? `scenario:${ref}` : `exercise:${ref}`)), '读到这里，可以去处理一个具体处境')}
  </article>` };
}

// Concept
function viewConcept(id) {
  const item = state.content.package.concepts.find((concept) => concept.id === id);
  if (!item) return missingView('没有找到这张概念卡');
  const key = `concept:${item.id}`;
  const html = `<article class="page narrow"><header class="article-header"><p class="eyebrow">概念对照 · ${esc(item.id)}</p><h1 class="article-title">${esc(item.term)}</h1><div class="article-header-actions">${favButton(key)}</div></header>
    <section class="article-section" style="margin-top:30px"><div class="lead-box"><h2>先把古义说准</h2><p>${esc(item.definition)}</p></div></section>
    <section class="article-section"><h2>原典证据</h2>${item.evidence.map((evidence) => `<blockquote class="quote-evidence">“${esc(evidence.quote)}”<footer><a href="${anchorHref(evidence.id, key)}">${esc(evidence.id)} · ${esc(anchorLabel(evidence.id))}</a> · ${esc(evidence.role)}</footer></blockquote>`).join('')}</section>
    <section class="article-section"><h2>容易和什么混淆</h2><table class="contrast-table"><tbody>${item.contrasts.map((contrast) => `<tr><th>对照“${esc(contrast.with)}”</th><td><strong>相同或相近：</strong>${esc(contrast.same)}<br><strong>关键不同：</strong>${esc(contrast.difference)}</td></tr>`).join('')}</tbody></table></section>
    <section class="article-section"><h2>容易误读</h2><div class="notice-warning"><ul class="number-list" style="margin:0">${lines(item.misread)}</ul></div></section>
    <section class="article-section"><h2>今天怎样有限地借用</h2><div class="bridge-grid"><div class="card bridge-item"><h3>行动</h3><p>${esc(item.bridge.action)}</p></div><div class="card bridge-item"><h3>何时适用</h3><p>${esc(item.bridge.when)}</p></div><div class="card bridge-item"><h3>代价</h3><p>${esc(item.bridge.cost)}</p></div><div class="card bridge-item"><h3>何时失效</h3><p>${esc(item.bridge.fail)}</p></div></div></section>
    <section class="article-section"><div class="boundary-box"><h3>不可迁移的边界</h3><p style="margin:0">${esc(item.non_transfer)}</p></div></section>
    <section class="source-section"><h2>回到原典</h2><p>从概念回到具体篇章，检查上下文是否支持这种借用。</p>${anchorChips(item.anchors, key)}</section>
  </article>`;
  return { title: item.term, html };
}

// Practice
function viewPractice(id) {
  const item = state.content.package.exercises.find((exercise) => exercise.id === id || exercise.code === id);
  if (!item) return missingView('没有找到这个练习');
  const key = `exercise:${item.id}`;
  const selectedId = state.exercisePicks[item.id];
  const selectedIndex = item.paths.findIndex((route) => route.id === selectedId);
  const selected = selectedIndex >= 0 ? item.paths[selectedIndex] : null;
  const feedback = selected ? item.feedback.find((entry) => entry.path === selected.id) : null;
  const options = item.paths.map((route, index) => `<button type="button" class="practice-option${selected?.id === route.id ? ' selected' : ''}" data-action="exercise-pick" data-exercise="${esc(item.id)}" data-path="${esc(route.id)}" aria-pressed="${selected?.id === route.id}"><span class="practice-letter">${'ABC'[index]}</span><span><strong>${esc(route.name)}</strong><small>${esc(route.when_valid)}</small></span><span class="choose-mark">${selected?.id === route.id ? '正在查看反馈' : '选这条看反馈'}</span></button>`).join('');
  const feedbackHtml = selected ? `<section class="card practice-feedback" aria-live="polite"><span class="badge badge-red">你选了 ${'ABC'[selectedIndex]} · ${esc(selected.id)}</span><h2>${esc(selected.name)}</h2><p class="feedback-rule">这里没有得分。反馈只说明这条路在什么条件下可用，以及什么新证据会让你改判。</p><div class="practice-feedback-grid"><div class="feedback-cell full"><h3>路径说明</h3><p>${esc(selected.text)}</p></div><div class="feedback-cell"><h3>为什么可能适用</h3><p>${esc(feedback.fit)}</p></div><div class="feedback-cell"><h3>可能得到与需要承担</h3><p><strong>收益：</strong>${esc(selected.likely_benefit)}</p><p><strong>代价：</strong>${esc(selected.likely_cost)}</p></div><div class="feedback-cell"><h3>需要什么证据</h3><p>${esc(selected.evidence_needed)}</p></div><div class="feedback-cell"><h3>接下来观察什么</h3><p>${esc(feedback.observe)}</p></div><div class="feedback-cell full"><h3>什么新事实会让你改判</h3><p>${esc(feedback.switch)}</p><button type="button" class="btn btn-quiet btn-small" data-action="exercise-reset" data-exercise="${esc(item.id)}" style="margin-top:10px">重新比较三条路径</button></div></div><div style="margin-top:17px"><span class="small muted">这条路径回链的原典段落</span>${anchorChips(selected.anchor_refs, key)}</div></section>` : `<div class="notice-safe" role="status" style="margin-top:17px"><strong>先不要急着找“正确答案”。</strong> 选择任一路径后，这里会显示它的适用条件、收益、代价、所需证据与改判信号；你随时可以换另一条。</div>`;
  return { title: item.title, html: `<article class="page"><header class="article-header"><p class="eyebrow">多路径练习 · ${esc(item.code)} · ${esc(item.category)} ${esc(CATEGORY[item.category].name)}</p><h1 class="article-title">${esc(item.title)}</h1><div class="article-header-actions">${favButton(key)}</div></header>
    <section class="article-section" style="margin-top:28px"><div class="card lead-box practice-prompt"><h2>练习目标</h2><p>${esc(item.objective)}</p></div><div class="card practice-prompt"><h2>此刻的题面</h2><p>${esc(item.prompt)}</p></div><div class="practice-facts"><div class="plain-panel"><h3>已知事实</h3><ul>${lines(item.facts)}</ul></div><div class="plain-panel"><h3>关键未知</h3><ul>${lines(item.unknowns)}</ul></div></div><div class="plain-panel" style="margin-top:13px"><h3>不可越过的约束</h3><ul>${lines(item.constraints)}</ul></div></section>
    <section class="practice-choice-intro"><h2>如果你此刻只能主要选一边</h2><p>三条都可能有条件成立。先凭当前事实选一条，再带着反馈回看自己漏了哪项证据。</p></section><div class="practice-paths">${options}</div>${feedbackHtml}
    <section class="card practice-summary"><h2>练完再复盘</h2><div class="quote-evidence" style="font-size:17px">${esc(item.debrief[0] || '')}</div><div class="transfer-task"><h3>带回现实的小任务</h3><p style="margin:0">${esc(item.transfer_task)}</p></div><h3 style="font-family:var(--serif);margin:24px 0 8px">做到这些，说明这次迁移没有走偏</h3><ul class="fact-list">${lines(item.success_criteria)}</ul><div class="notice-warning" style="margin-top:17px"><strong>价值复核</strong><ul style="margin:7px 0 0;padding-left:1.2em">${lines(item.value_review)}</ul></div></section>
    <section class="source-section"><h2>回到原典与相关处境</h2><p>练习检的是判断动作是否迁移，不是背诵篇名。</p>${anchorChips(item.return_to_source, key)}</section>
  </article>` };
}

// Simulation
function optionById(sim, nodeIndex, optionId) { return sim.nodes[nodeIndex]?.options.find((option) => option.id === optionId); }
function normalizeChoices(sim, choices) {
  if (!Array.isArray(choices)) return [];
  const valid = [];
  for (let index = 0; index < Math.min(choices.length, sim.nodes.length); index += 1) {
    if (!optionById(sim, index, choices[index])) break;
    valid.push(choices[index]);
  }
  return valid;
}

function simulate(sim, choices) {
  const schema = Object.fromEntries(sim.state_schema.map((entry) => [entry.key, entry]));
  let current = { ...sim.initial_state };
  const trace = [];
  for (let index = 0; index < choices.length; index += 1) {
    const node = sim.nodes[index];
    const option = optionById(sim, index, choices[index]);
    const rule = sim.transition_rules.find((entry) => entry.node === node.node_id && entry.option === option.id);
    const before = { ...current };
    const after = {};
    for (const key of Object.keys(schema)) after[key] = Math.max(schema[key].min, Math.min(schema[key].max, before[key] + (rule?.updates?.[key] || 0)));
    trace.push({ node, option, before, after, updates: rule?.updates || {} });
    current = after;
  }
  let outcome = null;
  if (choices.length === sim.nodes.length) {
    outcome = sim.outcomes.find((entry) => Object.entries(entry.condition || {}).every(([key, bounds]) => current[key] >= (bounds.min ?? -Infinity) && current[key] <= (bounds.max ?? Infinity))) || null;
  }
  return { state: current, trace, outcome };
}

function statePanel(sim, calc) {
  return `<aside class="card sim-status" aria-label="推演状态"><p class="eyebrow">当前状态 · 仅属于本推演</p><h2>三项假设变量</h2><p class="token">${esc(sim.reset_token)}</p>${sim.state_schema.map((entry) => { const value = calc.state[entry.key]; const initial = sim.initial_state[entry.key]; const last = calc.trace.at(-1); const change = last ? value - last.before[entry.key] : 0; return `<div class="state-row" data-key="${esc(entry.key)}"><div class="state-row-head"><strong>${esc(entry.label)}</strong><span>${value} / ${entry.max}</span></div><div class="state-bar" role="img" aria-label="${esc(entry.label)} ${value}，满值 ${entry.max}"><i style="--value:${value}"></i></div><div class="state-update-note">初值 ${initial}${calc.trace.length ? ` · 最近一步 ${change > 0 ? '+' : ''}${change}` : ' · 尚未选择'}</div></div>`; }).join('')}<div class="sim-controls"><button type="button" class="btn btn-small" data-action="sim-undo" data-sim="${esc(sim.id)}"${calc.trace.length ? '' : ' disabled'}>撤销一步</button><button type="button" class="btn btn-small" data-action="sim-reset" data-sim="${esc(sim.id)}"${calc.trace.length ? '' : ' disabled'}>复原初值</button><button type="button" class="btn btn-quiet btn-small" data-action="sim-copy" data-sim="${esc(sim.id)}">复制复原链接</button></div></aside>`;
}

function viewSimulation(id, query) {
  const sim = state.content.package.simulations.find((item) => item.id === id || item.record_id === id);
  if (!sim) return missingView('没有找到这组推演');
  const key = `simulation:${sim.id}`;
  const replay = query.get('replay');
  if (replay !== null) {
    const choices = normalizeChoices(sim, replay ? replay.split(',') : []);
    state.simRuns[sim.id] = { simId: sim.id, resetToken: sim.reset_token, choices, updatedAt: new Date().toISOString() };
    writeStored(KEYS.sims, state.simRuns);
    history.replaceState(null, '', `#/sim/${encodeURIComponent(sim.id)}`);
  }
  let run = state.simRuns[sim.id];
  if (!run || run.resetToken !== sim.reset_token) { run = { simId: sim.id, resetToken: sim.reset_token, choices: [], updatedAt: new Date().toISOString() }; state.simRuns[sim.id] = run; }
  run.choices = normalizeChoices(sim, run.choices);
  const calc = simulate(sim, run.choices);
  const index = run.choices.length;
  const complete = index === sim.nodes.length;
  const labels = Object.fromEntries(sim.state_schema.map((entry) => [entry.key, entry.label]));
  const effectsHtml = (updates) => Object.entries(updates).map(([key, value]) => `<span class="effect ${value > 0 ? 'plus' : value < 0 ? 'minus' : ''}">${esc(labels[key] || key)} ${value > 0 ? '+' : ''}${value}</span>`).join('');
  let stage = '';
  if (!complete) {
    const node = sim.nodes[index];
    const options = node.options.map((option) => {
      const rule = sim.transition_rules.find((entry) => entry.node === node.node_id && entry.option === option.id);
      return `<button type="button" class="option-card" data-action="sim-choice" data-sim="${esc(sim.id)}" data-option="${esc(option.id)}"><span class="option-head"><span class="option-side">${esc(option.side || '条件选项')}</span><span class="option-effects">${effectsHtml(rule?.updates || {})}</span></span><strong>${esc(option.label)}</strong><span class="option-tip">${esc(option.action_tip)}</span><span class="option-meta"><span><b>何时可考虑：</b>${esc(option.when_valid)}</span><span><b>风险：</b>${esc(option.risk)}</span></span></button>`;
    }).join('');
    stage = `<section class="card sim-node"><span class="node-kicker">节点 ${index + 1} / ${sim.nodes.length} · ${esc(node.node_id)}</span><h2>${esc(node.title)}</h2><p class="scene">${esc(node.scene)}</p><span class="node-time">这一段经过：${esc(node.time_cost)}</span><div class="node-facts"><div><h3>此刻已知</h3><ul>${lines(node.known)}</ul></div><div><h3>仍然未知</h3><ul>${lines(node.unknowns)}</ul></div></div><div><span class="small muted">本节点原典回链</span>${anchorChips(node.anchor_refs, key)}</div><div class="option-stack" role="group" aria-label="请选择一个条件下更合理的动作">${options}</div></section>`;
  } else if (calc.outcome) {
    stage = `<section class="outcome-card" aria-live="polite"><span class="badge badge-green">本次规则推演的落点 · ${esc(calc.outcome.id)}</span><h2>${esc(calc.outcome.label)}</h2><p>${esc(calc.outcome.review)}</p><div class="outcome-state">${sim.state_schema.map((entry) => `<span>${esc(entry.label)} ${calc.state[entry.key]} / ${entry.max}</span>`).join('')}</div></section>`;
  }
  const trace = calc.trace.length ? `<section class="card trace"><h2>你走过的选择</h2>${calc.trace.map((step, stepIndex) => `<div class="trace-item"><b>${stepIndex + 1}</b><div><strong>${esc(step.option.label)}</strong><small>${sim.state_schema.map((entry) => `${esc(entry.label)} ${step.before[entry.key]}→${step.after[entry.key]}`).join(' · ')}</small></div></div>`).join('')}</section>` : '';
  return { title: sim.title, html: `<article class="page"><header class="article-header"><p class="eyebrow">条件推演 · ${esc(sim.group || sim.id)} · ${esc(sim.id)}</p><h1 class="article-title">${esc(sim.title)}</h1><div class="article-header-actions">${favButton(key)}</div><p class="lede">${esc(sim.purpose)}</p></header>
    <div class="sim-notice"><span class="seal-symbol" aria-hidden="true">示</span><div><strong>${esc(sim.schematic_notice)}</strong><p>这是教学示意，不是对现实结果的预测。每一步只执行下方公开规则；现实中的概率、他人反应与偶发因素都没有被估计。</p></div></div>
    <div class="sim-layout"><div class="sim-main"><div class="sim-progress" aria-label="推演进度">${sim.nodes.map((node, nodeIndex) => `<span class="sim-dot ${nodeIndex < index ? 'done' : nodeIndex === index && !complete ? 'current' : complete ? 'done' : ''}">${nodeIndex + 1}</span>${nodeIndex < sim.nodes.length - 1 ? '<span class="sim-line"></span>' : ''}`).join('')}</div>${stage}${trace}
      <div class="assumption-box"><h2>这组推演的明示假设</h2><ul>${lines(sim.assumptions)}</ul><h3 style="font-size:14px;margin:16px 0 7px;font-family:var(--sans)">状态怎样更新</h3><ul>${sim.state_schema.map((entry) => `<li><strong>${esc(entry.label)}</strong>（初值 ${entry.initial}，范围 ${entry.min}—${entry.max}）：${esc(entry.update)}</li>`).join('')}</ul></div>
      <section class="card sim-debrief"><h2>复盘，不找“标准人格”</h2><ul>${lines(sim.debrief)}</ul><p style="margin:0;color:var(--muted);font-size:13px">所有状态与结局均可由同一份初值、规则与选项顺序重新算出。刷新不会丢失本次选择；点“复原初值”或“复制复原链接”可随时重来或交给别人复核。</p></section>
      <section class="source-section"><h2>这套判断从哪里来</h2><p>推演把原典中的条件抽象成教学变量，不代表原文已经给出这些数值。</p>${anchorChips(sim.anchors, key)}</section>
    </div>${statePanel(sim, calc)}</div></article>` };
}

// Chapter reader with two-way links
function viewChapter(chapterId, query) {
  const p = state.content.package;
  const chapter = p.chapters.find((entry) => entry.chapter_id === chapterId);
  if (!chapter) return missingView('没有找到这一篇');
  const focusId = query.get('p');
  const validFocus = focusId && chapter.paragraphs.some((para) => para.paragraph_id === focusId) ? focusId : '';
  const from = query.get('from') || '';
  const fromMeta = from ? meta(from) : null;
  const chapterIndex = p.chapters.findIndex((entry) => entry.chapter_id === chapter.chapter_id);
  const prev = p.chapters[chapterIndex - 1], next = p.chapters[chapterIndex + 1];
  const chapterRefs = chapter.paragraphs.flatMap((para) => state.refs.get(para.paragraph_id)?.scenarios || []);
  const uniqueScenarios = [...new Set(chapterRefs)];
  const chapterReadings = [...new Set(chapter.paragraphs.flatMap((para) => state.refs.get(para.paragraph_id)?.readings || []))];
  const paragraphs = chapter.paragraphs.map((para) => {
    const pid = para.paragraph_id;
    const refs = state.refs.get(pid) || { scenarios: [], concepts: [], simulations: [], exercises: [], readings: [] };
    const original = state.originals.get(pid);
    const readingLinks = refs.readings.map((readingId) => { const item = meta(`reading:${readingId}`); return item ? `<a class="reading-mini" href="${item.route}"><strong>${esc(item.title)}</strong><span aria-hidden="true">读精读 →</span></a>` : ''; }).join('');
    const related = [...refs.scenarios.map((ref) => `scenario:${ref}`), ...refs.simulations.map((ref) => `simulation:${ref}`), ...refs.exercises.map((ref) => `exercise:${ref}`), ...refs.concepts.map((ref) => `concept:${ref}`)].map(meta).filter(Boolean);
    const relatedHtml = related.length ? `<div><h2>从这里可以走向</h2><div class="chip-row">${related.map((item) => `<a class="chip" href="${item.route}">${item.kindLabel} · ${esc(item.title)}</a>`).join('')}</div></div>` : '';
    return `<article class="paragraph-card${validFocus === pid ? ' is-focus' : ''}" id="para-${esc(pid)}" data-paragraph="${esc(pid)}"><header class="paragraph-head"><span class="paragraph-id">${esc(pid)} · ${esc(original?.label || '')}</span>${favButton(`paragraph:${pid}`, true)}</header><div class="voice-original"><span class="voice-label">原文 · 锁定底本</span><p>${esc(para.text)}</p></div><div class="voice-plain"><span class="voice-label plain">项目白话 · 作者解释</span><p>${esc(original?.plain || '')}</p></div>${readingLinks || relatedHtml ? `<div class="paragraph-links">${readingLinks ? `<div><h2>本段精读</h2><div class="path-list" style="display:grid;gap:8px">${readingLinks}</div></div>` : ''}${relatedHtml}</div>` : ''}</article>`;
  }).join('');
  const html = `<div class="page"><header class="chapter-top"><div><p class="eyebrow">原典观读 · ${esc(chapter.chapter_id)} · 第 ${chapter.chapter_no} 篇</p><h1 class="page-title">${esc(chapter.title)}</h1><p class="lede">${chapter.paragraphs.length} 段锁定原文 · ${chapter.reading_chars} 字。每段先读原文，再看项目白话；两者以同一段落编号对齐。</p></div><a class="btn btn-quiet" href="#/chapters">十三篇目录</a></header>
    <nav class="chapter-switcher" aria-label="切换篇章">${p.chapters.map((entry) => `<a href="#/chapter/${esc(entry.chapter_id)}"${entry.chapter_id === chapter.chapter_id ? ' class="active" aria-current="page"' : ''}>${esc(entry.title)}</a>`).join('')}</nav>
    ${fromMeta ? `<div class="from-context"><p>你从 <strong>${esc(fromMeta.kindLabel)}《${esc(fromMeta.title)}》</strong> 的原典回链来到这里${validFocus ? `，已标出 <strong>${esc(validFocus)}</strong>` : ''}。</p><a class="btn btn-small" href="${fromMeta.route}">带着这段返回《${esc(fromMeta.title.length > 16 ? fromMeta.title.slice(0, 16) + '…' : fromMeta.title)}》</a></div>` : ''}
    ${uniqueScenarios.length ? `<div class="card leads"><h2>这一篇会用到的地方</h2><div class="chip-row">${uniqueScenarios.map((sid) => { const item = meta(`scenario:${sid}`); return item ? `<a class="chip" href="${item.route}">${esc(item.id)} · ${esc(item.title)}</a>` : ''; }).join('')}</div></div>` : ''}
    <div class="article-layout"><div class="article-main">${paragraphs}<nav class="chapter-pager" aria-label="上下篇">${prev ? `<a class="card card-link pager-link" href="#/chapter/${esc(prev.chapter_id)}"><small>上一篇</small><strong>← ${esc(prev.title)}</strong></a>` : '<span></span>'}${next ? `<a class="card card-link pager-link next" href="#/chapter/${esc(next.chapter_id)}"><small>下一篇</small><strong>${esc(next.title)} →</strong></a>` : ''}</nav></div>
    <aside class="article-aside" aria-label="本章辅助"><div class="card aside-card"><h3>原文与解释分层</h3><p><strong>原文</strong>只逐字引用锁定底本；<strong>项目白话</strong>是作者解释，不是唯一译法。场景里的参考表达与行动建议也都不是原文结论。</p></div>${chapterReadings.length ? `<div class="card aside-card"><h3>本篇重点精读</h3><ul>${chapterReadings.map((rid) => { const item = meta(`reading:${rid}`); return item ? `<li><a href="${item.route}">${esc(item.title)}</a></li>` : ''; }).join('')}</ul></div>` : ''}<div class="card aside-card"><h3>使用提醒</h3><p>古代战场命题不能直接搬进日常关系、组织竞争或高风险决定。需要迁移时，先读对应概念卡的“不可迁移边界”。</p></div></aside></div></div>`;
  return { title: `${chapter.title} · 原文与白话`, html, focusId: validFocus ? `para-${validFocus}` : '' };
}

// Favorites and history
function viewFavorites() {
  const items = state.favorites.filter((entry) => meta(entry.key)).sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  const body = items.length ? `<div class="library-toolbar"><p>共 ${items.length} 条。收藏条目只保存在这台设备的浏览器里；清除浏览器站点数据会一并清除。</p><a class="text-link" href="#/history">看阅读记录</a></div><div class="library-list">${items.map((entry) => { const item = meta(entry.key); return `<article class="card library-item"><div><small>${esc(item.kindLabel)} · ${esc(item.id)}</small><h2><a href="${item.route}">${esc(item.title)}</a></h2></div><div class="library-actions"><span class="history-date">${fmtDate(entry.savedAt)}</span><button type="button" class="btn btn-quiet btn-small" data-action="remove-favorite" data-key="${esc(entry.key)}">移除</button></div></article>`; }).join('')}</div>` : `<div class="empty-state"><h2>还没有收藏</h2><p>在困境、精读、概念、练习、推演或原典段落上点“收藏”，就能稍后从这里回来。</p><a class="btn btn-primary" href="#/scenarios">去十八境看看</a></div>`;
  return { title: '我的收藏', html: `<div class="page narrow"><header class="page-head"><p class="eyebrow">收藏条目 · 仅存本机</p><h1 class="page-title">我的收藏</h1><p class="lede">把想复看的处境、原句或练习留在这里。收藏只保存在当前浏览器；换设备、换浏览器或清除站点数据后不会自动带回。</p></header>${body}</div>` };
}

function viewHistory() {
  const items = state.history.filter((entry) => meta(entry.key)).sort((a, b) => String(b.visitedAt).localeCompare(String(a.visitedAt)));
  const body = items.length ? `<div class="library-toolbar"><p>最近 ${items.length} 条，同一内容复看只更新时间并记次数。记录只保存在本机。</p><button type="button" class="btn btn-quiet btn-small" data-action="history-clear">清空全部记录</button></div><div class="library-list">${items.map((entry) => { const item = meta(entry.key); return `<article class="card library-item"><div><small>${esc(item.kindLabel)} · ${esc(item.id)}</small><h2><a href="${item.route}">${esc(item.title)}</a></h2></div><div class="library-actions"><span class="history-date">${fmtDate(entry.visitedAt, true)}${entry.count > 1 ? ` · 看过 ${entry.count} 次` : ''}</span><button type="button" class="btn btn-quiet btn-small" data-action="remove-history" data-key="${esc(entry.key)}">删除</button></div></article>`; }).join('')}</div>` : `<div class="empty-state"><h2>还没有阅读记录</h2><p>打开一个困境、一个篇章、一则精读、一组推演或一个练习后，这里会自动留下最近一次到访，便于接着读。</p><a class="btn btn-primary" href="#/chapters">从原典开始</a></div>`;
  return { title: '阅读记录', html: `<div class="page narrow"><header class="page-head"><p class="eyebrow">接着上次读 · 仅存当前浏览器</p><h1 class="page-title">阅读记录</h1><p class="lede">这里只记内容标题与到访时间，方便接着读。搜索词不写入阅读记录，不用于画像或广告，也不会上传。</p></header>${body}</div>` };
}

function viewAbout() {
  const p = state.content.package;
  const count = p.counts;
  return { title: '版本与边界', html: `<div class="page narrow"><header class="page-head"><p class="eyebrow">轻量在线学习版 · 使用说明</p><h1 class="page-title">版本与边界</h1><p class="lede">遇事不慌把《孙子兵法》做成可随查、可观读、可练习的经典工具书。首版只做这一部，不合并《三十六计》。</p></header><div class="stat-grid"><div class="card stat-card"><strong>${count.chapters} 篇</strong><span>${count.original_paragraphs} 段锁定原文与白话</span></div><div class="card stat-card"><strong>${count.close_readings} 则</strong><span>逐字回链的重点精读</span></div><div class="card stat-card"><strong>${count.dilemmas} 境</strong><span>六类各三 · 每条三路径</span></div><div class="card stat-card"><strong>${count.simulations} 组</strong><span>${count.simulation_nodes} 节点 · ${count.exercises} 个练习</span></div></div><div class="about-grid section"><section class="card about-card"><h2>三种自主学法</h2><ul><li><strong>带着事来：</strong>从“遇事随查”写下一步卡住的地方，选一个相近处境，比较三条路径，再回原典核对出处。</li><li><strong>系统观读：</strong>从“原典”读十三篇与重点精读，在白话、作者解释和行动建议之间辨认声部。</li><li><strong>练判断：</strong>用推演逐步比较条件，用多路径练习看每条路的适用条件、代价和改判证据。</li></ul></section><section class="card about-card"><h2>内容声部与证据</h2><p>原文只逐字引用锁定底本；项目白话、精读、情境与行动建议均明确标作作者解释或建议。每条内容保留原典锚点，可从篇章到处境、也可从处境带上下文返回原句。</p><ul><li>内容版本：${esc(p.version)} · ${esc(p.package_id)}</li><li>原文底本：${esc(p.edition_id)} / ${esc(p.source?.base?.base_edition_metadata || '')}</li><li>公开快照：${esc(state.content.releaseId)} · ${esc(state.content.label || '')}</li><li>内容状态：${esc(p.status)}</li></ul></section><section class="card about-card"><h2>推演与练习的边界</h2><p>${esc(p.simulations[0]?.schematic_notice || '')}</p><p>推演状态由初值、固定增量与 0—4 钳制规则确定；全部 16 条选择轨迹都可重放。练习不给情商分、胜负排名或唯一结论，每条反馈都写明新证据如何导致改判。</p></section><section class="card about-card" id="local-data"><h2>学习数据只存当前浏览器</h2><p>本版无需注册或登录。收藏、阅读记录、17—23px 七档字号、推演进度和练习选择只写入当前浏览器的本机存储；没有账号系统、云端同步、第三方统计或广告脚本，也没有把使用数据回传给我们。</p><ul><li>手机、平板和电脑可以分别打开同一个链接自主学习，但各设备保持各自的本机进度。</li><li>换浏览器、换设备或清除本站数据后，原来的收藏与记录不会自动带回。</li><li>无痕窗口关闭后可能清除记录；把页面添加到主屏幕或安装为应用，仍沿用该浏览器中的本机数据。</li><li>首次成功打开后，浏览器会缓存公开内容供离线阅读；内容更新后联网刷新即可取用新版。</li></ul></section><section class="card about-card"><h2>轻量版的内容状态</h2><p>${esc(p.editorial_disposition || '')}</p><ul><li>已完成项目内部的原典校核、三视角编审、结构校验、工程回归和界面走查。</li><li>正式出版级的独立学术签审、版权许可清结与真人学习成效统计，不在本轻量版的完成声明内。</li><li>本版用于自主学习、提前体验和发现问题；如涉及医疗、法律、财务或人身安全，请同时寻求相应专业支持。</li></ul></section></div><div class="notice-warning" style="margin-top:20px"><strong>轻量在线学习版 L1.0 说明</strong>：这是无需登录、数据只留本机的首版在线学习工具，不是可采集学习数据或云端同步的正式发行版。后续若升级为数据化版本，会作为新的明确选择另行提供。</div></div>` };
}

// Engagement and actions
function metaKeyForRoute(route = state.route) {
  const [head = '', id = ''] = route.parts;
  const decoded = decodeParam(id);
  if (head === 'scenario') return `scenario:${decoded}`;
  if (head === 'chapter') return `chapter:${decoded}`;
  if (head === 'reading') return `reading:${decoded}`;
  if (head === 'concept') return `concept:${decoded}`;
  if (head === 'sim') { const sim = state.content.package.simulations.find((entry) => entry.id === decoded || entry.record_id === decoded); return sim ? `simulation:${sim.id}` : ''; }
  if (head === 'practice') { const exercise = state.content.package.exercises.find((entry) => entry.id === decoded || entry.code === decoded); return exercise ? `exercise:${exercise.id}` : ''; }
  return '';
}

function recordVisit() {
  const key = metaKeyForRoute();
  const item = key ? meta(key) : null;
  if (!item) return;
  const at = new Date().toISOString();
  const existing = state.history.find((entry) => entry.key === key);
  if (existing) { existing.visitedAt = at; existing.count = (existing.count || 1) + 1; }
  else state.history.unshift({ key, type: item.type, id: item.id, title: item.title, route: item.route, visitedAt: at, count: 1 });
  state.history.sort((a, b) => String(b.visitedAt).localeCompare(String(a.visitedAt)));
  state.history = state.history.slice(0, 80);
  writeStored(KEYS.history, state.history);
}

async function copyText(text, okMessage) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'; document.body.append(area); area.select(); document.execCommand('copy'); area.remove();
    }
    toast(okMessage);
  } catch { toast('复制没有成功，请手动选择文字。'); }
}

function changeFont(delta) {
  const next = Math.max(17, Math.min(23, state.fontSize + delta));
  if (next === state.fontSize) { toast(delta > 0 ? '已经是最大字号 23px。' : '已经是最小字号 17px。'); return; }
  state.fontSize = next;
  writeStored(KEYS.font, next);
  document.documentElement.style.setProperty('--reading-size', `${next}px`);
  toast(`正文字号已调为 ${next}px，设置会保存在本机。`);
}

function handleAction(action, target) {
  if (action === 'font-dec') return changeFont(-1);
  if (action === 'font-inc') return changeFont(1);
  if (action === 'toggle-fav' || action === 'remove-favorite') {
    const key = target.dataset.key;
    const item = meta(key);
    if (!item) { toast('这条内容已不在当前版本中。'); return; }
    const exists = isFavorite(key);
    if (exists) state.favorites = state.favorites.filter((entry) => entry.key !== key);
    else state.favorites.unshift({ key, type: item.type, id: item.id, title: item.title, route: item.route, savedAt: new Date().toISOString() });
    writeStored(KEYS.favorites, state.favorites);
    render({ keepScroll: true });
    toast(exists ? '已取消收藏。' : '已收藏，可在页头“收藏”中复看。');
    return;
  }
  if (action === 'copy-script') {
    const text = document.getElementById(target.dataset.copyTarget)?.textContent || '';
    return copyText(text, '参考表达已复制。请按事实与关系改成自己的话。');
  }
  if (action === 'scroll-to') {
    const element = document.getElementById(target.dataset.target);
    return element?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  if (action === 'exercise-pick') {
    state.exercisePicks[target.dataset.exercise] = target.dataset.path;
    writeStored(KEYS.exercises, state.exercisePicks);
    render({ keepScroll: true });
    return;
  }
  if (action === 'exercise-reset') {
    delete state.exercisePicks[target.dataset.exercise];
    writeStored(KEYS.exercises, state.exercisePicks);
    render({ keepScroll: true });
    return;
  }
  if (['sim-choice', 'sim-undo', 'sim-reset'].includes(action)) {
    const sim = state.content.package.simulations.find((entry) => entry.id === target.dataset.sim);
    if (!sim) return;
    let run = state.simRuns[sim.id];
    if (!run || run.resetToken !== sim.reset_token) run = state.simRuns[sim.id] = { simId: sim.id, resetToken: sim.reset_token, choices: [], updatedAt: new Date().toISOString() };
    run.choices = normalizeChoices(sim, run.choices);
    if (action === 'sim-choice') {
      const index = run.choices.length;
      if (index < sim.nodes.length && optionById(sim, index, target.dataset.option)) run.choices.push(target.dataset.option);
    } else if (action === 'sim-undo') run.choices.pop();
    else run.choices = [];
    run.updatedAt = new Date().toISOString();
    writeStored(KEYS.sims, state.simRuns);
    render({ keepScroll: true });
    if (action === 'sim-reset') toast('已复原到初始状态，可从第一个节点重新选择。');
    else if (action === 'sim-undo') toast('已撤销上一步，状态按剩余选择重算。');
    return;
  }
  if (action === 'sim-copy') {
    const sim = state.content.package.simulations.find((entry) => entry.id === target.dataset.sim);
    if (!sim) return;
    const run = state.simRuns[sim.id];
    const choices = normalizeChoices(sim, run?.choices || []);
    const url = `${location.origin}${location.pathname}#/sim/${encodeURIComponent(sim.id)}?replay=${encodeURIComponent(choices.join(','))}`;
    return copyText(url, '复原链接已复制。打开后可按同一规则重放这些选择。');
  }
  if (action === 'remove-history') {
    state.history = state.history.filter((entry) => entry.key !== target.dataset.key);
    writeStored(KEYS.history, state.history);
    render({ keepScroll: true });
    return;
  }
  if (action === 'history-clear') {
    if (!state.history.length) return;
    if (window.confirm('确定清空这台设备上的全部阅读记录吗？收藏不会受影响。')) { state.history = []; writeStored(KEYS.history, state.history); render({ keepScroll: true }); toast('阅读记录已清空。'); }
    return;
  }
  if (action === 'reload-content') { return reloadContent(); }
  if (action === 'reload-app') { location.reload(); }
}

document.addEventListener('click', (event) => {
  const skip = event.target.closest('.skip-link');
  if (skip) {
    event.preventDefault();
    const main = document.getElementById('main-content');
    if (main) { main.focus({ preventScroll: true }); main.scrollIntoView({ block: 'start' }); }
    return;
  }
  const example = event.target.closest('[data-search-example]');
  if (example) { navigate(`#/search?q=${encodeURIComponent(example.dataset.searchExample)}`); return; }
  const target = event.target.closest('[data-action]');
  if (!target || (!app.contains(target) && !target.closest('.update-banner'))) return;
  handleAction(target.dataset.action, target);
});

document.addEventListener('submit', (event) => {
  const form = event.target.closest('form[data-search-form]');
  if (!form) return;
  event.preventDefault();
  const q = String(new FormData(form).get('q') || '').trim();
  navigate(`#/search${q ? `?q=${encodeURIComponent(q)}` : ''}`);
});

window.addEventListener('hashchange', () => {
  state.route = parseHash();
  recordVisit();
  render();
  const main = document.getElementById('main-content');
  if (main) main.focus({ preventScroll: true });
  const announcer = document.querySelector('[data-route-announcer]');
  if (announcer) announcer.textContent = `已打开：${document.title.split('｜')[0]}`;
});

// Loading, update detection and offline shell
function setContent(content) {
  state.content = content;
  state.catalog = buildCatalog(content.package);
  state.refs = buildReferences(content.package);
  const positions = new Map();
  for (const chapter of content.package.chapters) for (const para of chapter.paragraphs) positions.set(para.paragraph_id, { chapterTitle: chapter.title, paragraphNo: para.paragraph_no });
  state.originals = new Map(content.package.original_records.map((record) => {
    const plain = record.plain || '';
    const position = positions.get(record.paragraph_id);
    return [record.paragraph_id, { label: `${position?.chapterTitle || record.title}·第${position?.paragraphNo || '?'}段`, plain, record }];
  }));
}

async function reloadContent() {
  try {
    const response = await fetch('./data/content.json', { cache: 'no-store' });
    const content = await response.json();
    if (!response.ok || !content.package) throw new Error(content.error || '无法读取已发布内容');
    setContent(content);
    state.detectedRelease = null;
    document.querySelector('.update-banner')?.remove();
    if (!location.hash) location.hash = '#/';
    state.route = parseHash();
    render();
    toast(`已刷新到 ${content.label || content.releaseId}。`);
  } catch { toast('当前无法读取最新版本；已保留你正在看的内容。'); }
}

async function checkForUpdate() {
  if (document.hidden || !state.content) return;
  try {
    const response = await fetch('./data/meta.json', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    if (data.activeReleaseId && data.activeReleaseId !== state.content.releaseId) {
      state.detectedRelease = data;
      let banner = document.querySelector('.update-banner');
      if (!banner) { banner = document.createElement('div'); banner.className = 'update-banner'; banner.setAttribute('role', 'status'); document.body.append(banner); }
      banner.innerHTML = `<span>内容已更新为 <strong>${esc(data.active?.label || data.activeReleaseId)}</strong>，刷新后阅读。</span><button type="button" class="btn btn-small" data-action="reload-content">刷新阅读</button>`;
    } else if (state.detectedRelease) { state.detectedRelease = null; document.querySelector('.update-banner')?.remove(); }
  } catch { /* Offline or server stopped: keep current content. */ }
}

function showLoadFailure() {
  app.innerHTML = `<div class="boot-screen"><div class="boot-mark" aria-hidden="true">孙子<br>兵法</div><h1 style="font-family:var(--serif)">暂时打不开册页</h1><p style="max-width:30em;text-align:center">请检查网络后重试。首次打开需要联网；成功载入一次后，浏览器会保存离线阅读所需的内容。</p><button type="button" class="btn btn-primary" data-action="reload-app">重新载入</button></div>`;
}

const LITE_CACHE_RELEASE = 'l1.0.2';
const LITE_DATA_CACHE = 'sunzi-lite-data-' + LITE_CACHE_RELEASE;
const LITE_WECHAT = /MicroMessenger/i.test(navigator.userAgent);

async function init() {
  try {
    const response = await fetch('./data/content.json', { cache: 'no-store' });
    const responseForCache = response.clone();
    const content = await response.json();
    if (!response.ok || !content.package) throw new Error(content.error || 'load failed');
    setContent(content);
    recordVisit();
    render();
    window.__sunziBootCleanup?.();
    if (!LITE_WECHAT && 'caches' in window) {
      try {
        const cache = await caches.open(LITE_DATA_CACHE);
        await cache.put(new URL('./data/content.json', location.href).href, responseForCache);
      } catch { /* 浏览器禁用缓存时仍可在线学习。 */ }
    }
    if (!LITE_WECHAT && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
    }
  } catch (error) {
    console.error(error);
    const status = document.getElementById('boot-progress');
    if (status) status.textContent = '完整内容暂时没有载入，请检查网络后刷新；当前页的公开介绍仍可阅读。';
    else showLoadFailure();
  }
}

init();
