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
      await panel.addInitScript(({ title, url, text }) => {
        window.chrome = {
          runtime: { id: 'test-extension' },
          permissions: { contains: async () => true, request: async () => true },
          tabs: { query: async () => [{ id: 1, title, url }] },
          scripting: { executeScript: async () => [{ result: { title, text } }] }
        };
      }, { title: extracted.title, url: `${baseUrl}/test-pages/${name}`, text: extracted.text });
      await panel.goto(`${baseUrl}/src/sidepanel.html`);
      await panel.locator('#read-btn').click();
      await panel.waitForFunction(() => document.getElementById('next-steps').textContent.length > 0 ||
        document.getElementById('next-steps-extra').textContent.length > 0);
      const items = await panel.locator('#next-steps li').allTextContents();
      assert.deepEqual(items.map((s) => s.replace(/^重点/, '')), expected, `${name} 下一步条目`);
      assert.equal(await panel.locator('#next-steps-extra').textContent(), extra, `${name} 超出/空态提示`);
      assert.equal(await panel.locator('#raw-card').isHidden(), true, `${name} 不应显示原始正文卡片`);
      await panel.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
