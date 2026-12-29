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
  const SENTENCE_END = /[。！？；!?]/;
  const META_LINE = /^(发布日期|生效日期)[：:]/;
  const NUMBERED_ITEM = /^\d+[.、)]\s*/;

  function splitSentences(text) {
    const out = [];
    for (const rawLine of String(text || '').split('\n')) {
      const line = rawLine.trim();
      if (!line || META_LINE.test(line)) continue;
      // 按句末标点切分，保留原标点，不截断、不改写、不拼接
      const parts = line.split(/(?<=[。！？；!?])/);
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

  return {
    EMPTY_NEXT_STEPS, EXTRA_NEXT_STEPS,
    ACTION, NEG, PROHIBIT,
    splitSentences, isHeading, isNextStep, buildNextSteps
  };
});
