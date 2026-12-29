(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SummaryRules = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const EMPTY_NEXT_STEPS = '原文未写明具体下一步，请查看页面原文确认。';
  const EXTRA_NEXT_STEPS = (n) => `另有 ${n} 条相关要求，请查看原文`;
  const ACTION = /(请(?!求)|需要|需(?!求)|应当|应于|应在|应向|须于|须在|必须|提交|联系|申请|审批|审核|办理|上传|填写|报送|回复|确认|拨打|预约|登记|附[上下]?|提供)/;
  const NEG = /(无需|不得|禁止|不需要)/;
  const PROHIBIT = /(不得|禁止)/;
  const SCOPE = /(适用于|适用范围|参照执行)/;
  const SENTENCE_END = /[。！？!?]/;
  const META_LINE = /^(发布日期|生效日期)[：:]/;
  const NUMBERED_ITEM = /^\d+[.、)]\s*/;
  const SITE_SUFFIX = /[-—|｜]\s*[^-—|｜]+$/;
  const EMPTY_TOPIC = '未能识别页面主题。';
  const EMPTY_KEY_POINTS = '未提取到关键要点，请查看原文。';
  const EXTRA_KEY_POINTS = (n) => `另有 ${n} 条要点，请查看原文`;
  const EMPTY_NUMBERS = '未发现数字或时间信息。';
  const EXTRA_NUMBERS = (n) => `另有 ${n} 条相关要求，请查看原文`;
  const VALID_NUMBER = [
    /\d{4}-\d{1,2}-\d{1,2}/,
    /\d{1,2}\s*月\s*\d{1,2}\s*日/,
    /\d{1,2}[:：]\d{2}/,
    /[¥￥]\s*\d+/,
    /\d+(?:\.\d+)?\s*(?:元|小时|分钟|天|人|条|名|个|%|％)/,
    /\d+\s*个工作日/,
    /[一二三四五六七八九十两]+\s*个工作日/
  ];
  const REF_NUMBER = /第\s*[\d一二三四五六七八九十]+\s*[条款页节]|\d+(?:\.\d+)?\s*节/g;

  function splitSentences(text) {
    const out = [];
    for (const rawLine of String(text || '').split('\n')) {
      const line = rawLine.trim();
      if (!line || META_LINE.test(line)) continue;
      // 按句末标点切分，保留原标点，不截断、不改写、不拼接
      const parts = line.split(/(?<=[。！？!?])/);
      for (const part of parts) {
        const s = part.trim();
        if (s) out.push(s);
      }
    }
    return out;
  }

  // 小标题与列表编号不是完整原句
  function isHeading(sentence) {
    if (NUMBERED_ITEM.test(sentence)) return true;
    if (SENTENCE_END.test(sentence)) return false;
    return sentence.length <= 16;
  }

  function isNextStep(sentence) {
    if (isHeading(sentence)) return false;
    return ACTION.test(sentence) || NEG.test(sentence);
  }

  function buildNextSteps(text, limit) {
    const max = limit === undefined ? 3 : limit;
    const matched = splitSentences(text).filter(isNextStep);
    const items = matched.slice(0, max).map((s) => ({ text: s, constraint: PROHIBIT.test(s) }));
    const rest = matched.length - items.length;
    return {
      items,
      extra: items.length === 0 ? EMPTY_NEXT_STEPS : (rest > 0 ? EXTRA_NEXT_STEPS(rest) : ''),
      total: matched.length
    };
  }

  // 页面主题：正文首个 h1 → 首个 h2 → title 去站点后缀 → 固定提示
  function buildTopic(page) {
    const headings = Array.isArray(page && page.headings) ? page.headings : [];
    const h1 = headings.find((h) => h.tag === 'H1' && String(h.text || '').trim());
    if (h1) return h1.text.trim();
    const h2 = headings.find((h) => h.tag === 'H2' && String(h.text || '').trim());
    if (h2) return h2.text.trim();
    const title = String((page && page.title) || '').trim();
    if (!title) return EMPTY_TOPIC;
    return title.replace(SITE_SUFFIX, '').trim() || EMPTY_TOPIC;
  }

  // 关键要点：优先级「不得/禁止 → 适用范围 → 列表项 → 8～60 字短段」，选满 3 条
  // 显示顺序：约束句置顶，其余按原文顺序；禁令豁免「已在下一步显示则排除」
  function buildKeyPoints(page) {
    const text = (page && page.text) || '';
    const listItems = new Set(((page && page.listItems) || []).map((s) => String(s).trim()));
    const sentences = splitSentences(text);
    const shownNext = new Set(buildNextSteps(text).items.map((i) => i.text));
    const candidates = [];
    sentences.forEach((s, index) => {
      if (isHeading(s)) return;
      if (s.length < 8 || s.length > 120) return;
      const constraint = PROHIBIT.test(s);
      if (shownNext.has(s) && !constraint) return;
      let priority = 0;
      if (constraint) priority = 4;
      else if (SCOPE.test(s)) priority = 3;
      else if (listItems.has(s)) priority = 2;
      else if (s.length <= 60) priority = 1;
      candidates.push({ text: s, index, priority, constraint });
    });
    const chosen = candidates.slice()
      .sort((a, b) => b.priority - a.priority || a.index - b.index)
      .slice(0, 3);
    const ordered = chosen.slice()
      .sort((a, b) => (a.constraint === b.constraint ? a.index - b.index : (a.constraint ? -1 : 1)))
      .map(({ text: t, constraint }) => ({ text: t, constraint }));
    const rest = candidates.length - ordered.length;
    return {
      items: ordered,
      extra: ordered.length === 0 ? EMPTY_KEY_POINTS : (rest > 0 ? EXTRA_KEY_POINTS(rest) : ''),
      total: candidates.length
    };
  }

  // 数字与时间：完整原句、按原文顺序去重，排除列表编号与条款/页码/节号，元数据行不占名额
  function hasValidNumber(sentence) {
    if (isHeading(sentence)) return false;
    const withoutRefs = sentence.replace(REF_NUMBER, '');
    return VALID_NUMBER.some((re) => re.test(withoutRefs));
  }

  function buildNumbers(page, limit) {
    const text = typeof page === 'string' ? page : ((page && page.text) || '');
    const max = limit === undefined ? 5 : limit;
    const meta = [];
    for (const raw of String(text).split('\n')) {
      const s = raw.trim();
      if (META_LINE.test(s)) meta.push(s);
    }
    const matched = [];
    const seen = new Set();
    for (const s of splitSentences(text)) {
      if (!hasValidNumber(s) || seen.has(s)) continue;
      seen.add(s);
      matched.push({ text: s, constraint: PROHIBIT.test(s) });
    }
    const items = matched.slice(0, max);
    const rest = matched.length - items.length;
    return {
      meta,
      items,
      extra: items.length === 0 && meta.length === 0
        ? EMPTY_NUMBERS
        : (rest > 0 ? EXTRA_NUMBERS(rest) : ''),
      total: matched.length
    };
  }

  // 复制文本：标题 + 网址 + 四部分，顺序与文字均与屏幕一致，不含徽标文字
  function buildCopyText(page, summary) {
    const lines = [];
    lines.push(`标题：${(page && page.title) || ''}`);
    lines.push(`网址：${(page && page.url) || ''}`);
    lines.push('');
    lines.push('页面主题');
    lines.push((summary && summary.topic) || '');
    lines.push('');
    for (const [title, part] of [
      ['关键要点', summary && summary.key],
      ['数字与时间', summary && summary.nums],
      ['下一步', summary && summary.next]
    ]) {
      lines.push(title);
      for (const line of (part && part.meta) || []) lines.push(line);
      for (const item of (part && part.items) || []) lines.push(item.text);
      if (part && part.extra) lines.push(part.extra);
      lines.push('');
    }
    return lines.join('\n').trimEnd();
  }

  return {
    buildCopyText,
    EMPTY_NEXT_STEPS, EXTRA_NEXT_STEPS, EMPTY_TOPIC, EMPTY_KEY_POINTS, EXTRA_KEY_POINTS,
    EMPTY_NUMBERS, EXTRA_NUMBERS,
    ACTION, NEG, PROHIBIT, SCOPE,
    splitSentences, isHeading, isNextStep, buildNextSteps, buildTopic, buildKeyPoints,
    hasValidNumber, buildNumbers
  };
});
