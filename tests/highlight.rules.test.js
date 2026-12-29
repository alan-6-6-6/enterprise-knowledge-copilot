const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures/extracted-text.json');
const { buildKeyPoints, buildNumbers, buildNextSteps, PROHIBIT } = require('../src/summary-rules.js');

const T01 = fixtures['01-noise-filter.html'];
const T07 = fixtures['07-cross-section-highlight.html'];
const T08 = fixtures['08-prohibition-first.html'];

function allItems(page) {
  return [
    ...buildKeyPoints(page).items,
    ...buildNumbers(page).items,
    ...buildNextSteps(page.text).items
  ];
}

test('AC-30：01 关键要点第 1 条为禁令句置顶且高亮，否定词原样保留', () => {
  const key = buildKeyPoints(T01).items;
  assert.equal(key[0].text, '不得使用大额现金垫付，禁止拆分报销单。');
  assert.equal(key[0].constraint, true);
  assert.ok(key[0].text.includes('不得') && key[0].text.includes('禁止'));
});

test('AC-53：07 三栏中含「不得/禁止」的原句全部标记高亮，不限于关键要点', () => {
  const bySection = {
    keyPoints: buildKeyPoints(T07).items,
    numbers: buildNumbers(T07).items,
    nextSteps: buildNextSteps(T07.text).items
  };
  const assertIn = (section, sentence) => {
    const found = bySection[section].find((i) => i.text === sentence);
    assert.ok(found, `${section} 缺少：${sentence}`);
    assert.equal(found.constraint, true, `${section} 未高亮：${sentence}`);
  };
  assertIn('keyPoints', '不得使用大额现金垫付，禁止拆分报销单。');
  assertIn('keyPoints', '单次报销金额超过 5000 元时不得由本人自行审批。');
  assertIn('keyPoints', '禁止将差旅补贴转入非本人账户。');
  assertIn('numbers', '单次报销金额超过 5000 元时不得由本人自行审批。');
  assertIn('nextSteps', '不得使用大额现金垫付，禁止拆分报销单。');
  assertIn('nextSteps', '单次报销金额超过 5000 元时不得由本人自行审批。');
  for (const item of allItems(T07)) {
    assert.equal(Boolean(item.constraint), PROHIBIT.test(item.text));
  }
});

test('AC-54：08 第一句同时出现在关键要点置顶第 1 条与下一步第 1 条，均高亮', () => {
  const key = buildKeyPoints(T08).items;
  const next = buildNextSteps(T08.text).items;
  const sentence = '不得使用大额现金垫付，禁止拆分报销单。';
  assert.equal(key[0].text, sentence);
  assert.equal(key[0].constraint, true);
  assert.equal(next[0].text, sentence);
  assert.equal(next[0].constraint, true);
});
