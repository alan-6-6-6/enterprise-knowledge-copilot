const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fixtures = require('./fixtures/extracted-text.json');
const { buildNextSteps, splitSentences } = require('../src/summary-rules.js');

const T01 = fixtures['01-noise-filter.html'].text;
const T04 = fixtures['04-word-boundary.html'].text;

test('AC-27 / AC-28：01 下一步前 3 条为完整原句、按原文顺序、保留否定词', () => {
  const r = buildNextSteps(T01);
  assert.deepEqual(r.items.map((i) => i.text), [
    '员工应在出差结束后 15 个工作日内提交报销单，逾期需说明原因。',
    '市内交通每次上限 80 元，需附行程单。',
    '电子发票可直接上传，无需提交纸质发票。'
  ]);
  assert.ok(r.items[2].text.includes('无需提交纸质发票'), '否定词不得删除');
});

test('AC-29：不得把否定改成要求', () => {
  const r = buildNextSteps(T01);
  const texts = r.items.map((i) => i.text);
  assert.ok(texts.includes('电子发票可直接上传，无需提交纸质发票。'));
  // 「无需提交纸质发票」含子串「需提交纸质发票」，需按完整句判断是否出现肯定化改写
  for (const s of texts) {
    assert.ok(!/^(请|需)提交纸质发票/.test(s), `不得改写为肯定要求：${s}`);
  }
});

test('AC-33 / AC-34：小标题不进入下一步，超出显示「另有 1 条相关要求，请查看原文」', () => {
  const r = buildNextSteps(T01);
  const joined = r.items.map((i) => i.text).join('\n');
  assert.ok(!joined.includes('审批流程'));
  assert.ok(!joined.includes('报销凭证'));
  assert.equal(r.extra, '另有 1 条相关要求，请查看原文');
  assert.equal(r.total, 4);
});

test('AC-31：04 无匹配时显示固定空态提示', () => {
  const r = buildNextSteps(T04);
  assert.deepEqual(r.items, []);
  assert.equal(r.extra, '原文未写明具体下一步，请查看页面原文确认。');
});

test('AC-32：不用单字「应」，对应/相应/应用等不误判为动作句', () => {
  const sentences = splitSentences(T04);
  const r = buildNextSteps(T04);
  for (const s of sentences) {
    for (const bad of ['对应：', '相应：', '应用：', '呼应、', '系统按权限组应用']) {
      if (s.includes(bad)) assert.ok(!r.items.some((i) => i.text === s), `误判：${s}`);
    }
  }
});

test('纯规则：完整原句不截断、不改写、不拼接', () => {
  const sentences = splitSentences(T01);
  const r = buildNextSteps(T01);
  for (const item of r.items) {
    assert.ok(sentences.includes(item.text), `应与原句完全一致：${item.text}`);
  }
});
