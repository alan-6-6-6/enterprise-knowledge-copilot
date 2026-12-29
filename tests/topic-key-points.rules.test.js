const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures/extracted-text.json');
const { buildTopic, buildKeyPoints } = require('../src/summary-rules.js');

const T01 = fixtures['01-noise-filter.html'];
const T04 = fixtures['04-word-boundary.html'];
const T06 = fixtures['06-empty-key-points.html'];
const T08 = fixtures['08-prohibition-first.html'];

test('AC-26 / 页面主题：正文首个 h1 → 首个 h2 → title 去站点后缀 → 固定提示', () => {
  assert.equal(buildTopic(T01), '员工差旅报销管理办法');
  assert.equal(buildTopic(T04), '权限组与字段映射术语说明');
  assert.equal(buildTopic({ title: '某某制度 - 制度库', headings: [], text: '' }), '某某制度');
  assert.equal(buildTopic({ title: '', headings: [], text: '' }), '未能识别页面主题。');
});

test('AC-45：01 关键要点按优先级选 3 条、约束句置顶、其余按原文顺序，超出提示「另有 3 条要点」', () => {
  const r = buildKeyPoints(T01);
  assert.deepEqual(r.items.map((i) => i.text), [
    '不得使用大额现金垫付，禁止拆分报销单。',
    '本制度适用于全体正式员工，外包人员参照执行。',
    '一线城市住宿每晚上限 600 元，其他城市每晚上限 400 元。'
  ]);
  assert.equal(r.extra, '另有 3 条要点，请查看原文');
});

test('AC-46：下一步已显示的 3 句均不含禁令，不重复进入关键要点', () => {
  const r = buildKeyPoints(T01);
  const next = ['员工应在出差结束后 15 个工作日内提交报销单，逾期需说明原因。',
    '市内交通每次上限 80 元，需附行程单。',
    '电子发票可直接上传，无需提交纸质发票。'];
  for (const s of next) {
    assert.ok(!r.items.some((i) => i.text === s), `不应重复：${s}`);
  }
});

test('AC-44：06 关键要点为空时保留固定提示', () => {
  const r = buildKeyPoints(T06);
  assert.deepEqual(r.items, []);
  assert.equal(r.extra, '未提取到关键要点，请查看原文。');
});

test('禁令豁免：08 第一句已在下一步显示，仍置顶进入关键要点', () => {
  const r = buildKeyPoints(T08);
  assert.equal(r.items[0].text, '不得使用大额现金垫付，禁止拆分报销单。');
});
