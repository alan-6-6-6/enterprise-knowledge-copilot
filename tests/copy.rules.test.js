const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('./fixtures/extracted-text.json');
const { buildCopyText, buildTopic, buildKeyPoints, buildNumbers, buildNextSteps } = require('../src/summary-rules.js');

const T01 = fixtures['01-noise-filter.html'];
const URL = 'http://127.0.0.1:8000/test-pages/01-noise-filter.html';

function screenSummary(page) {
  return {
    topic: buildTopic(page),
    key: buildKeyPoints(page),
    nums: buildNumbers(page),
    next: buildNextSteps(page.text)
  };
}

test('AC-39：复制文本为标题 + 网址 + 四部分纯文本，顺序与屏幕一致', () => {
  const summary = screenSummary(T01);
  const copy = buildCopyText({ title: T01.title, url: URL }, summary);
  assert.ok(!/[<>]/.test(copy), '应为纯文本');
  assert.ok(copy.startsWith(`标题：${T01.title}\n网址：${URL}\n`));
  const order = ['页面主题', '关键要点', '数字与时间', '下一步'];
  let last = -1;
  for (const title of order) {
    const idx = copy.indexOf(title);
    assert.ok(idx > last, `${title} 顺序不对`);
    last = idx;
  }
  assert.ok(copy.indexOf('页面主题') < copy.indexOf('关键要点'));
  assert.ok(copy.indexOf('关键要点') < copy.indexOf('数字与时间'));
  assert.ok(copy.indexOf('数字与时间') < copy.indexOf('下一步'));
  assert.ok(copy.includes(`页面主题\n${summary.topic}`));
  for (const section of [summary.key, summary.nums, summary.next]) {
    for (const item of section.items) assert.ok(copy.includes(item.text), `缺少条目：${item.text}`);
    if (section.extra) assert.ok(copy.includes(section.extra));
  }
  for (const line of summary.nums.meta) assert.ok(copy.includes(line));
  assert.ok(!copy.includes('重点'), '复制内容不含徽标文字');
});

test('AC-43 / AC-47：复制文本包含「另有 1 条相关要求，请查看原文」与「另有 3 条要点，请查看原文」', () => {
  const copy = buildCopyText({ title: T01.title, url: URL }, screenSummary(T01));
  assert.equal(copy.split('另有 1 条相关要求，请查看原文').length - 1, 2);
  assert.ok(copy.includes('另有 3 条要点，请查看原文'));
});

test('AC-52：按钮文案始终为「复制摘要」，不含 ✓', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'sidepanel.html'), 'utf8');
  assert.match(html, /id="copy-btn"[^>]*>复制摘要<\/button>/);
  assert.ok(!html.includes('✓'));
});
