const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

test('AC-55～AC-58：真实 Chromium 渲染 10 页，核对正反例、元信息行与禁令高亮', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const name = '10-rule-refinements.html';
    const target = await browser.newPage();
    await target.goto(`${baseUrl}/test-pages/${name}`);
    await target.addScriptTag({ path: path.join(ROOT, 'src', 'content-extractor.js') });
    const extracted = await target.evaluate(() => window.ContentExtractor.extractArticle(document));
    await target.close();

    const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
    const errors = [];
    panel.on('pageerror', (e) => errors.push(e.message));
    await panel.addInitScript((payload) => {
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: { contains: async () => true, request: async () => true },
        tabs: { query: async () => [{ id: 1, title: payload.title, url: payload.url }] },
        scripting: { executeScript: async () => [{ result: payload }] }
      };
    }, { ...extracted, url: `${baseUrl}/test-pages/${name}` });
    await panel.goto(`${baseUrl}/src/sidepanel.html`);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => document.getElementById('key-points').textContent.includes('禁止拆分报销单'));

    const key = (await panel.locator('#key-points li').allTextContents()).map((s) => s.replace(/^重点/, ''));
    assert.deepEqual(key, [
      '禁止拆分报销单',
      '为规范费用报销与凭证管理，特制定本补充规则，适用于全体正式员工，外包人员参照执行。',
      '一线城市住宿上限'
    ]);
    assert.ok(!key.includes('差旅补贴怎么计算？'));
    assert.ok(!key.includes('审批流程'));
    assert.ok(!key.includes('差旅费用报销与凭证归档的详细规范补充说明'));

    const banned = panel.locator('#key-points li').filter({ hasText: '禁止拆分报销单' }).first();
    assert.equal(await banned.locator('.badge').textContent(), '重点');
    const style = await banned.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, borderLeft: s.borderLeftColor, color: s.color };
    });
    assert.equal(style.bg, 'rgb(254, 242, 242)');
    assert.equal(style.borderLeft, 'rgb(220, 38, 38)');
    assert.equal(style.color, 'rgb(153, 27, 27)');

    const nums = (await panel.locator('#numbers li').allTextContents()).map((s) => s.replace(/^重点/, ''));
    assert.equal(nums[0], '更新时间：2026-11-05 09:30:00');
    assert.equal(nums[1], '更新日期：2026-11-06');
    assert.equal(nums.length, 4);
    assert.equal(nums[2], '如需在出差前申请预借款，应提前三个工作日办理。');

    const next = (await panel.locator('#next-steps li').allTextContents()).map((s) => s.replace(/^重点/, ''));
    assert.deepEqual(next, [
      '报销需经部门负责人签字，再提交财务复核。',
      '市内交通需附行程单，需提交电子发票。',
      '如需在出差前申请预借款，应提前三个工作日办理。'
    ]);
    const screen = await panel.locator('#content').innerText();
    for (const neg of [
      '本平台提供在线查询能力，供员工日常查阅制度使用。',
      '员工需要掌握最新的报销标准与口径，可逐项核对。',
      '系统需保持服务可用，并在维护前发布公告。'
    ]) {
      assert.ok(!screen.includes(neg), `单独「提供/需要/需」不得出现在摘要：${neg}`);
    }
    assert.deepEqual(errors, []);
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
