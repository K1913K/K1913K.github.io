const cache = new WeakMap();

export function normalizeText(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

const GENERIC = new Set(['怎么办', '怎么办啊', '好难', '好烦', '不知道', '不知道怎么办', '怎么选', '如何选择', '纠结', '没方向', '帮帮我', '要不要', '我该怎么办']);
const TYPE_PRIORITY = { scenario: 1, concept: 2, simulation: 3, exercise: 4, reading: 5, chapter: 6, paragraph: 7 };
const TYPE_LABEL = { scenario: '困境', concept: '概念', simulation: '推演', exercise: '练习', reading: '精读', chapter: '原典', paragraph: '原文段落' };

function textField(name, value, weight) {
  return { name, text: String(value ?? ''), normalized: normalizeText(value), weight };
}

function curatedFields(entry) {
  const terms = (entry?.terms || []).map((text, index) => ({ name: '人工检索词', text, normalized: normalizeText(text), weight: 124, curated: true, index }));
  const tags = (entry?.tags || []).map((text, index) => ({ name: '人工标签', text, normalized: normalizeText(text), weight: 78, curated: true, tag: true, index }));
  return [...terms, ...tags];
}

export function buildSearchIndex(content) {
  const key = content.package;
  if (cache.has(key)) return cache.get(key);
  const p = content.package;
  const search = content.search || { records: {} };
  const docs = [];

  for (const chapter of p.chapters) {
    docs.push({
      id: chapter.chapter_id, type: 'chapter', title: `${chapter.chapter_no}. ${chapter.title}`, subtitle: `${chapter.paragraphs.length} 段锁定原文 · 同号白话`, url: `#/chapter/${chapter.chapter_id}`,
      fields: [textField('篇名', chapter.title, 112)], lexicon: []
    });
  }

  for (const item of p.dilemmas) {
    docs.push({
      id: item.id, type: 'scenario', title: item.title, subtitle: `困境 ${item.category} · ${item.utterances?.[0] || ''}`, url: `#/scenario/${item.id}`,
      fields: [
        textField('标题', item.title, 82), textField('口语', (item.utterances || []).join(' '), 66), textField('情境', item.case, 37),
        textField('路径', (item.paths || []).map((route) => `${route.name} ${route.when_valid} ${route.first_step} ${route.action_tip}`).join(' '), 31),
        textField('提问', (item.unknowns || []).map((unknown) => `${unknown.question} ${unknown.check}`).join(' '), 25)
      ],
      lexicon: curatedFields(search.records?.[item.id])
    });
  }

  for (const item of p.concepts) {
    docs.push({
      id: item.id, type: 'concept', title: item.term, subtitle: '概念对照 · 带不可迁移边界', url: `#/concept/${item.id}`,
      fields: [textField('术语', item.term, 105), textField('定义', item.definition, 61), textField('迁移动作', item.bridge?.action, 42), textField('不可迁移', item.non_transfer, 28)],
      lexicon: curatedFields(search.records?.[item.id])
    });
  }

  for (const item of p.simulations) {
    docs.push({
      id: item.id, type: 'simulation', title: item.title, subtitle: '四节点条件推演 · 明示假设 · 可复原', url: `#/sim/${item.id}`,
      fields: [textField('标题', item.title, 85), textField('目的', item.purpose, 52), textField('案例', item.case, 43), textField('节点', (item.nodes || []).map((node) => `${node.title} ${node.scene}`).join(' '), 29)],
      lexicon: curatedFields(search.records?.[item.id] || search.records?.[item.record_id])
    });
  }

  for (const item of p.exercises) {
    docs.push({
      id: item.id, type: 'exercise', title: item.title, subtitle: `练习 ${item.code} · 三条条件路径`, url: `#/practice/${item.id}`,
      fields: [textField('标题', item.title, 83), textField('目标', item.objective, 55), textField('题干', `${item.prompt} ${(item.facts || []).join(' ')}`, 45), textField('路径', (item.paths || []).map((route) => `${route.name} ${route.text}`).join(' '), 33)],
      lexicon: curatedFields(search.records?.[item.id] || search.records?.[item.code])
    });
  }

  for (const item of p.close_readings) {
    docs.push({
      id: item.record_id, type: 'reading', title: item.title, subtitle: `精读 · ${item.anchors?.join('、') || ''}`, url: `#/reading/${item.record_id}`,
      fields: [textField('标题', item.title, 83), textField('引文', item.original_text, 60), textField('读通', item.read, 37), textField('用稳', item.use_stable, 34)], lexicon: []
    });
  }

  for (const item of p.original_records) {
    const plain = item.blocks?.find((block) => block.voice === 'author_explanation')?.text || '';
    docs.push({
      id: item.paragraph_id, type: 'paragraph', title: item.title, subtitle: item.paragraph_id, url: `#/chapter/${item.paragraph_id.slice(0, 5)}?p=${item.paragraph_id}`,
      fields: [textField('原文', item.reading_text, 72), textField('白话', plain, 49)], lexicon: []
    });
  }

  const index = { docs, byId: new Map(docs.map((doc) => [`${doc.type}:${doc.id}`, doc])) };
  cache.set(key, index);
  return index;
}

function evaluatePolicy(search, normalized) {
  const policies = search?.policies || {};
  const hasAny = (terms = []) => terms.some((term) => normalized.includes(normalizeText(term)));

  if (policies.crisis && hasAny(policies.crisis.terms) && !/(不想死|不想自杀|没有想死|不是想死|不想伤害自己)/.test(normalized)) return { mode: 'crisis', ...policies.crisis };
  if (policies.safetyReferral && hasAny(policies.safetyReferral.terms)) return { mode: 'safety', ...policies.safetyReferral };
  if (policies.boundaryOnly && hasAny(policies.boundaryOnly.terms)) return { mode: 'boundary-only', ...policies.boundaryOnly };
  if (policies.outOfScope && hasAny(policies.outOfScope.terms)) return { mode: 'out-of-scope', ...policies.outOfScope };
  for (const entry of policies.unmapped || []) if (hasAny(entry.terms)) return { mode: 'unmapped', title: '这个处境暂未纳入首版', message: entry.message };
  if (policies.boundaryWithResults && hasAny(policies.boundaryWithResults.terms)) return { mode: 'boundary-with-results', ...policies.boundaryWithResults };
  return null;
}

function scoreDoc(doc, normalized) {
  let score = 0;
  const reasons = [];
  const addReason = (reason) => { if (reason && !reasons.includes(reason)) reasons.push(reason); };

  for (const field of [...doc.lexicon, ...doc.fields]) {
    if (!field.normalized) continue;
    if (normalized === field.normalized) {
      score += field.weight + 26;
      if (field.curated) addReason(field.tag ? `标签：${field.text}` : `词典：${field.text}`);
      else if ([ '标题', '术语', '篇名' ].includes(field.name)) addReason(`${field.name}精确命中`);
    } else if (field.curated && field.normalized.length >= 2 && normalized.includes(field.normalized)) {
      score += field.weight + Math.min(field.normalized.length * 3, 24);
      addReason(field.tag ? `标签：${field.text}` : `词典：${field.text}`);
    } else if (field.curated && normalized.length >= 2 && field.normalized.includes(normalized)) {
      score += field.weight - 16 + Math.min(normalized.length * 2, 14);
      addReason(field.tag ? `标签：${field.text}` : `词典：${field.text}`);
    } else if (!field.curated && normalized.length >= 2 && field.normalized.includes(normalized)) {
      score += field.weight + Math.min(normalized.length, 12);
      addReason(`${field.name}命中“${field.text.slice(0, 18)}”`);
    }
  }
  return { score, reasons };
}

export function searchContent(content, rawQuery, options = {}) {
  const query = String(rawQuery ?? '').trim().slice(0, 120);
  const normalized = normalizeText(query);
  const index = buildSearchIndex(content);
  const search = content.search || { records: {}, policies: {} };
  const limit = options.limit || 16;
  const suggestions = ['KJ-F1', 'KJ-A1', 'KJ-B1', 'KJ-E1'].map((id) => index.byId.get(`scenario:${id}`)).filter(Boolean).map(publicDoc);
  if (!normalized) return { query, normalized, mode: 'idle', policy: null, results: [], suggestions, total: 0 };

  const policy = evaluatePolicy(search, normalized);
  if (policy && ['crisis', 'safety', 'boundary-only', 'out-of-scope', 'unmapped'].includes(policy.mode)) {
    return { query, normalized, mode: policy.mode, policy, results: [], suggestions, total: 0 };
  }

  const ranked = index.docs.map((doc) => ({ doc, ...scoreDoc(doc, normalized) })).filter((item) => item.score > 0);
  ranked.sort((a, b) => b.score - a.score || TYPE_PRIORITY[a.doc.type] - TYPE_PRIORITY[b.doc.type] || a.doc.title.localeCompare(b.doc.title, 'zh-CN'));

  // Keep the result list useful: at most four scenarios and no family flooding the first page.
  const perType = {};
  const kept = [];
  for (const item of ranked) {
    const cap = item.doc.type === 'paragraph' ? 3 : item.doc.type === 'reading' ? 4 : 5;
    perType[item.doc.type] = (perType[item.doc.type] || 0) + 1;
    if (perType[item.doc.type] <= cap) kept.push(item);
    if (kept.length >= limit) break;
  }
  const results = kept.map((item) => ({
    ...publicDoc(item.doc), score: item.score, reasons: item.reasons.slice(0, 4),
    contextNote: item.reasons.some((reason) => reason.includes('词典') || reason.includes('标签')) ? search.contextNotes?.[item.doc.id] || '' : ''
  }));

  const supportTerm = (search.policies?.support?.terms || []).find((term) => normalized.includes(normalizeText(term)));
  if (supportTerm && (!results.length || normalized.length <= normalizeText(supportTerm).length + 3)) {
    return { query, normalized, mode: 'support', policy: { mode: 'support', ...search.policies.support, matchedTerm: supportTerm }, results: [], suggestions: suggestions.slice(0, 3), total: 0 };
  }
  if (GENERIC.has(normalized)) return { query, normalized, mode: 'generic', policy: { mode: 'generic', title: '还差一点具体信息', message: '只输入“怎么办”很难判断该查哪一境。可以补一个正在发生的事实：是已经投入很多、预算只够保一部分，还是别人催你马上表态？' }, results: [], suggestions, total: 0 };
  if (!results.length) {
    // A caution such as “兵法不保证必胜、翻盘” must still appear when no content entry happens to match.
    if (policy?.mode === 'boundary-with-results') return { query, normalized, mode: 'boundary-only', policy, results: [], suggestions, total: 0 };
    return { query, normalized, mode: 'empty', policy: { mode: 'empty', title: '这次没有可靠命中', message: '没有找到对应的处境。可以换一个更具体的动作或原话，也可以从下面几境继续找；本版只按人工词表匹配，不猜词。' }, results: [], suggestions, total: 0 };
  }
  return { query, normalized, mode: policy ? policy.mode : 'results', policy: policy || null, results, suggestions, total: results.length };
}

function publicDoc(doc) {
  return { id: doc.id, type: doc.type, kindLabel: TYPE_LABEL[doc.type], title: doc.title, subtitle: doc.subtitle, url: doc.url };
}

export function groupSearchByType(results) {
  return results.reduce((groups, result) => {
    (groups[result.type] ||= []).push(result);
    return groups;
  }, {});
}
