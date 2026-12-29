const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures/extracted-text.json');
const { buildNumbers } = require('../src/summary-rules.js');

const T01 = fixtures['01-noise-filter.html'];
const T04 = fixtures['04-word-boundary.html'];
const T05 = fixtures['05-numbers.html'];

test('AC-37：01 先显示不占名额的发布日期/生效日期，再显示 5 条计数命中与「另有 1 条」', () => {
  const r = buildNumbers(T01);
  assert.deepEqual(r.meta, ['发布日期：2026-11-02\u3000生效日期：2026-12-01']);
  assert.deepEqual(r.items.map((i) => i.text), [
    '为规范出差费用报销，自 2026-12-01 起执行以下标准。',
    '员工应在出差结束后 15 个工作日内提交报销单，逾期需说明原因。',
    '市内交通每次上限 80 元，需附行程单。',
    '一线城市住宿每晚上限 600 元，其他城市每晚上限 400 元。',
    '出差补贴按自然日计算，每日 120 元。'
  ]);
  assert.equal(r.extra, '另有 1 条相关要求，请查看原文');
  assert.equal(r.total, 6);
});

test('AC-36 / AC-38：05 按顺序显示 4 句原文，排除编号条款与页码，不显示「另有」', () => {
  const r = buildNumbers(T05);
  assert.deepEqual(r.items.map((i) => i.text), [
    '2026-12-01 起启用新报名流程，报名截止时间为 09:30。',
    '依据《员工手册》第九条与第 3 条规定，课程费用上限为 80 元，一线城市面授住宿 ¥600 每晚。',
    '报名后须在三个工作日内完成确认，取消报名需在五个工作日内通知。',
    '满意度达到 50% 以上的课程可申请复训，出勤率低于 30% 的不计入年度学时。'
  ]);
  assert.equal(r.extra, '');
  assert.ok(!r.items.some((i) => i.text.includes('第 12 页')));
  assert.ok(!r.items.some((i) => /^\d+\.\s/.test(i.text)));
});

test('AC-35：04 无数字或时间信息时显示固定提示', () => {
  const r = buildNumbers(T04);
  assert.deepEqual(r.items, []);
  assert.equal(r.extra, '未发现数字或时间信息。');
});

test('AC-26：01 四部分规则均产出实际内容', () => {
  const { buildTopic, buildKeyPoints, buildNextSteps } = require('../src/summary-rules.js');
  assert.ok(buildTopic(T01));
  assert.ok(buildKeyPoints(T01).items.length > 0);
  assert.ok(buildNumbers(T01).items.length > 0);
  assert.ok(buildNextSteps(T01.text).items.length > 0);
});
