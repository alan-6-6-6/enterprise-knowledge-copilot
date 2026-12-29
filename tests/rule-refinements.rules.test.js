const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures/extracted-text.json');
const {
  buildNextSteps, buildKeyPoints, buildNumbers, splitSentences, isNextStep
} = require('../src/summary-rules.js');

const T10 = fixtures['10-rule-refinements.html'];

test('AC-55：单独出现的「提供/需要/需」不触发「下一步」', () => {
  const all = splitSentences(T10.text);
  const next = buildNextSteps(T10.text).items.map((i) => i.text);
  const negatives = [
    '本平台提供在线查询能力，供员工日常查阅制度使用。',
    '员工需要掌握最新的报销标准与口径，可逐项核对。',
    '系统需保持服务可用，并在维护前发布公告。'
  ];
  for (const s of negatives) {
    assert.ok(all.includes(s), `反例句应在正文中：${s}`);
    assert.ok(!next.includes(s), `单独「提供/需要/需」不得进入下一步：${s}`);
  }
});

test('AC-56：「需/需要」后接「经/在/于/先」或动作词仍进「下一步」，完整原句不截断', () => {
  const next = buildNextSteps(T10.text).items.map((i) => i.text);
  assert.deepEqual(next.slice(0, 3), [
    '报销需经部门负责人签字，再提交财务复核。',
    '市内交通需附行程单，需提交电子发票。',
    '如需在出差前申请预借款，应提前三个工作日办理。'
  ]);
  assert.ok(next.every((s) => s.endsWith('。')), '入选句均保留完整原句与原标点');
  // 独立验证「需经/需在/需于/需先」分支：这些句子不含任何动作词、否定词或精确词组
  const allNext = buildNextSteps(T10.text, 20).items.map((i) => i.text);
  for (const s of [
    '报销需经部门负责人签字。',
    '出差需在出发前完成机票预订。',
    '备案需于每月末前完成汇总。',
    '系统需先通过安全检测。'
  ]) {
    assert.ok(splitSentences(T10.text).includes(s), `正例句应在正文中：${s}`);
    assert.equal(isNextStep(s), true, `「需经/需在/需于/需先」应独立命中：${s}`);
    assert.ok(allNext.includes(s), `正例句应进入下一步：${s}`);
  }
});

test('AC-57：更新时间/更新日期按元信息行处理，不进关键要点、不占数字名额', () => {
  const key = buildKeyPoints(T10);
  const nums = buildNumbers(T10);
  assert.deepEqual(nums.meta, [
    '更新时间：2026-11-05 09:30:00',
    '更新日期：2026-11-06'
  ]);
  assert.equal(nums.total, 2, '元信息行不得计入数字命中总数');
  for (const line of nums.meta) {
    assert.ok(!key.items.some((i) => i.text === line), `元信息行不得进入关键要点：${line}`);
    assert.ok(!nums.items.some((i) => i.text === line), `元信息行不得进入数字条目：${line}`);
  }
});

test('AC-58：问句与形似标题独立短行不进关键要点；无标点列表项与禁令保留', () => {
  const key = buildKeyPoints(T10);
  const texts = key.items.map((i) => i.text);
  assert.ok(!texts.includes('差旅补贴怎么计算？'), '问句不得进入关键要点');
  assert.ok(!texts.includes('审批流程'), '形似标题的独立短行不得进入关键要点');
  const h3 = '差旅费用报销与凭证归档的详细规范补充说明';
  assert.ok(T10.headings.some((h) => h.tag === 'H3' && h.text === h3), '应采集 H3 标题');
  assert.ok(!texts.includes(h3), '长 h3 标题不得进入关键要点');
  assert.ok(texts.includes('一线城市住宿上限'), '无句末标点列表项应保留');
  const banned = key.items.find((i) => i.text === '禁止拆分报销单');
  assert.ok(banned, '含「禁止」的无标点列表项应保留');
  assert.equal(banned.constraint, true, '禁令句应标记约束高亮');
});

test('规则修正后 02 页关键要点排除 H2 标题，改选正文原句', () => {
  const key = buildKeyPoints(fixtures['02-multiple-articles.html']);
  assert.deepEqual(key.items.map((i) => i.text), [
    'ARTICLE-ONE-2026-01：知识库检索服务于 2026-01-18 02:00 至 04:00 维护，预计影响 120 分钟。',
    '维护期间仅支持离线查看已缓存文档。',
    '管理员可在后台批量导出权限清单，单次最多 500 条记录。'
  ]);
  assert.equal(key.extra, '另有 1 条要点，请查看原文');
});
