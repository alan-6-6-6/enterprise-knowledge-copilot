const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

test('AC-27 / AC-34 / AC-31：真实 Chromium 读取 01 与 04 后侧边栏渲染「下一步」', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [name, expected, extra] of [
      ['01-noise-filter.html', [
        '员工应在出差结束后 15 个工作日内提交报销单，逾期需说明原因。',
        '市内交通每次上限 80 元，需附行程单。',
        '电子发票可直接上传，无需提交纸质发票。'
      ], '另有 1 条相关要求，请查看原文'],
      ['04-word-boundary.html', [], '原文未写明具体下一步，请查看页面原文确认。']
    ]) {
      const target = await browser.newPage();
      await target.goto(`${baseUrl}/test-pages/${name}`);
      await target.addScriptTag({ path: path.join(ROOT, 'src', 'content-extractor.js') });
      const extracted = await target.evaluate(() => window.ContentExtractor.extractArticle(document));
      await target.close();

      const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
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
      await panel.waitForFunction(() => document.getElementById('next-steps').textContent.length > 0 ||
        document.getElementById('next-steps-extra').textContent.length > 0);
      const items = await panel.locator('#next-steps li').allTextContents();
      assert.deepEqual(items.map((s) => s.replace(/^重点/, '')), expected, `${name} 下一步条目`);
      assert.equal(await panel.locator('#next-steps-extra').textContent(), extra, `${name} 超出/空态提示`);
      assert.equal(await panel.locator('#topic-line').textContent(), extracted.headings[0].text, `${name} 页面主题`);
      if (name.startsWith('01')) {
        assert.deepEqual((await panel.locator('#key-points li').allTextContents()).map((s) => s.replace(/^重点/, '')), [
          '不得使用大额现金垫付，禁止拆分报销单。',
          '本制度适用于全体正式员工，外包人员参照执行。',
          '一线城市住宿每晚上限 600 元，其他城市每晚上限 400 元。'
        ]);
        assert.equal(await panel.locator('#key-points-extra').textContent(), '另有 3 条要点，请查看原文');
        const nums = (await panel.locator('#numbers li').allTextContents()).map((s) => s.replace(/^重点/, ''));
        assert.equal(nums[0], '发布日期：2026-11-02\u3000生效日期：2026-12-01');
        assert.equal(nums.length, 6);
        assert.equal(nums[5], '出差补贴按自然日计算，每日 120 元。');
        assert.equal(await panel.locator('#numbers-extra').textContent(), '另有 1 条相关要求，请查看原文');
      } else {
        assert.equal(await panel.locator('#numbers-extra').textContent(), '未发现数字或时间信息。');
      }
      assert.equal(await panel.locator('#raw-card').isHidden(), true, `${name} 不应显示原始正文卡片`);
      await panel.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
