// 轻量随查：只读取约几 KB 的主题词索引，首屏无需先导入整部工具书。
const TYPE_PRIORITY = { scenario: 1, concept: 2, simulation: 3 };
const GENERIC = new Set(['怎么办', '怎么办啊', '好难', '好烦', '不知道', '不知道怎么办', '怎么选', '如何选择', '纠结', '没方向', '帮帮我', '要不要', '我该怎么办']);
let cached = null;

const normalize = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
async function loadIndex() {
  if (!cached) cached = fetch('./data/quick-search.json').then((response) => { if (!response.ok) throw new Error('quick index unavailable'); return response.json(); });
  return cached;
}

function policyFor(policies, normalized) {
  const has = (terms = []) => terms.some((term) => normalized.includes(normalize(term)));
  if (policies.crisis && has(policies.crisis.terms) && !/(不想死|不想自杀|没有想死|不是想死|不想伤害自己)/.test(normalized)) return { mode: 'crisis', ...policies.crisis };
  if (policies.safetyReferral && has(policies.safetyReferral.terms)) return { mode: 'safety', ...policies.safetyReferral };
  if (policies.boundaryOnly && has(policies.boundaryOnly.terms)) return { mode: 'boundary-only', ...policies.boundaryOnly };
  if (policies.outOfScope && has(policies.outOfScope.terms)) return { mode: 'out-of-scope', ...policies.outOfScope };
  for (const entry of policies.unmapped || []) if (has(entry.terms)) return { mode: 'unmapped', title: '这个处境暂未单列', message: entry.message };
  if (policies.boundaryWithResults && has(policies.boundaryWithResults.terms)) return { mode: 'boundary-with-results', ...policies.boundaryWithResults };
  return null;
}

function scoreDoc(doc, normalized) {
  let score = 0; const reasons = [];
  const add = (reason) => { if (reason && !reasons.includes(reason)) reasons.push(reason); };
  const scorePairs = (pairs, weight, reasonPrefix) => {
    for (const [text, value] of pairs || []) {
      if (!value) continue;
      if (normalized === value) { score += weight + 26; add(`${reasonPrefix}：${text}`); }
      else if (value.length >= 2 && normalized.includes(value)) { score += weight + Math.min(value.length * 3, 24); add(`${reasonPrefix}：${text}`); }
      else if (normalized.length >= 2 && value.includes(normalized)) { score += weight - 16 + Math.min(normalized.length * 2, 14); add(`${reasonPrefix}：${text}`); }
    }
  };
  scorePairs(doc.terms, 124, '相关说法'); scorePairs(doc.tags, 78, '主题');
  return { score, reasons };
}

export async function renderQuickSearch({ query, status, onSearch, onFull }) {
  const q = String(query ?? '').trim().slice(0, 120); const normalized = normalize(q);
  if (!normalized) return { needFull: true };
  const index = await loadIndex(); const policies = index.policies || {};
  let policy = policyFor(policies, normalized);
  const terminal = ['crisis', 'safety', 'boundary-only', 'out-of-scope', 'unmapped'];
  if (policy && terminal.includes(policy.mode)) return show({ query: q, mode: policy.mode, policy, results: [], suggestions: [] }, { status, onSearch, onFull });
  let ranked = index.docs.map((doc) => ({ doc, ...scoreDoc(doc, normalized) })).filter((item) => item.score > 0);
  ranked.sort((a, b) => b.score - a.score || TYPE_PRIORITY[a.doc.type] - TYPE_PRIORITY[b.doc.type] || a.doc.title.localeCompare(b.doc.title, 'zh-CN'));
  let results = ranked.slice(0, 10).map((item) => ({ ...item.doc, score: item.score, reasons: item.reasons.slice(0, 4) }));
  const supportTerm = (policies.support?.terms || []).find((term) => normalized.includes(normalize(term)));
  if (supportTerm && (!results.length || normalized.length <= normalize(supportTerm).length + 3)) return show({ query: q, mode: 'support', policy: { mode: 'support', ...policies.support }, results: [], suggestions: quickSuggestions(index) }, { status, onSearch, onFull });
  if (GENERIC.has(normalized)) return show({ query: q, mode: 'generic', policy: { mode: 'generic', title: '还差一点具体信息', message: '只输入“怎么办”很难判断该查哪一境。可以补一个正在发生的事实：是已经投入很多、预算只够保一部分，还是别人催你马上表态？' }, results: [], suggestions: quickSuggestions(index) }, { status, onSearch, onFull });
  if (!results.length) {
    if (policy?.mode === 'boundary-with-results') return show({ query: q, mode: 'boundary-only', policy, results: [], suggestions: [] }, { status, onSearch, onFull });
    return { needFull: true };
  }
  return show({ query: q, mode: policy ? policy.mode : 'results', policy: policy || null, results, suggestions: [], total: results.length }, { status, onSearch, onFull });
}

function quickSuggestions(index) { return ['KJ-F1', 'KJ-A1', 'KJ-B1', 'KJ-E1'].map((id) => index.docs.find((doc) => doc.id === id)).filter(Boolean); }

function suggestionsHtml(items) { return items.length ? `<section class="suggestion-block"><h2>或者从这些相关处境继续找</h2><div class="featured-list">${items.map((item) => `<a class="card card-link scenario-mini" href="${esc(item.url)}"><span class="badge">${esc(item.kindLabel)} · ${esc(item.id)}</span><h3>${esc(item.title)}</h3><p>${esc(item.subtitle)}</p><span class="text-link">读这个处境</span></a>`).join('')}</div></section>` : ''; }

function show(result, { status, onSearch, onFull }) {
  const app = document.getElementById('app'); const main = app?.querySelector('main'); if (!main) return { needFull: true };
  const nav = app.querySelector('[data-nav="search"]'); if (nav) nav.setAttribute('aria-current', 'page');
  const terminal = ['crisis', 'safety', 'boundary-only', 'out-of-scope', 'unmapped', 'support', 'generic'].includes(result.mode);
  let body = '';
  if (terminal) {
    const policy = result.policy || {}; const tone = result.mode === 'crisis' ? 'crisis' : ['boundary-only', 'unmapped', 'out-of-scope'].includes(result.mode) ? 'boundary' : 'support';
    const badge = tone === 'crisis' ? '先照顾此刻的安全' : tone === 'boundary' ? '先分清能做什么' : '先把感受放稳';
    body = `<div class="policy-card card ${tone}" role="status"><span class="badge ${tone === 'crisis' ? 'badge-red' : tone === 'boundary' ? '' : 'badge-green'}">${badge}</span><h2>${esc(policy.title || '')}</h2><p>${esc(policy.message || '')}</p></div>${suggestionsHtml(result.suggestions || [])}`;
  } else {
    const banner = result.policy ? `<div class="policy-card card boundary" role="status"><span class="badge">先看边界</span><h2>${esc(result.policy.title || '')}</h2><p>${esc(result.policy.message || '')}</p></div>` : '';
    const total = result.total ?? result.results.length;
    const groups = result.results.reduce((out, item) => { (out[item.kindLabel] ||= []).push(item); return out; }, {});
    body = `${banner}<div class="search-summary"><strong>“${esc(result.query)}”</strong><span>找到 ${total} 条相关内容</span></div>${Object.entries(groups).map(([label, items]) => `<section class="result-group"><h2>${esc(label)}</h2><div class="result-list">${items.map((item) => `<a class="card card-link result-card" href="${esc(item.url)}"><h3><span class="result-kind">${esc(item.kindLabel)}</span>${esc(item.title)}</h3><span class="result-arrow" aria-hidden="true">→</span><p>${esc(item.subtitle)}</p>${item.contextNote ? `<div class="note">${esc(item.contextNote)}</div>` : ''}${item.reasons?.length ? `<div class="match-reasons">${item.reasons.map((reason) => `<span class="match-reason">${esc(reason)}</span>`).join('')}</div>` : ''}</a>`).join('')}</div></section>`).join('')}`;
  }
  main.innerHTML = `<div class="page"><header class="page-head search-page-head"><p class="eyebrow">说出现下的难处 · 找到可走的路</p><h1 class="page-title">遇事随查</h1><form class="search-box" data-search-form role="search"><label class="sr-only" for="search-q">输入此刻的处境</label><input id="search-q" name="q" type="search" autocomplete="off" maxlength="120" value="${esc(result.query)}" placeholder="比如：已经投了很久，不甘心停"><button class="btn btn-primary" type="submit">查找</button></form><p class="search-method">可以写一句对方说过的话，也可以写你此刻卡住的那一步。每个结果都会告诉你它为什么相关，方便你判断是否值得继续读。</p></header>${body}</div>`;
  document.title = '遇事随查｜孙子兵法·遇事不慌'; if (status) status.hidden = true; main.querySelector('[data-search-form]')?.addEventListener('submit', (event) => { event.preventDefault(); const next = String(new FormData(event.currentTarget).get('q') || '').trim(); onSearch(next); });
  return { needFull: false, mode: result.mode, total: result.results.length };
}
