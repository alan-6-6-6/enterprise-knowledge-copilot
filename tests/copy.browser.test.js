const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

async function openPanel(browser, baseUrl, name) {
  const target = await browser.newPage();
  await target.goto(`${baseUrl}/test-pages/${name}`);
  await target.addScriptTag({ path: path.join(ROOT, 'src', 'content-extractor.js') });
  const extracted = await target.evaluate(() => window.ContentExtractor.extractArticle(document));
  await target.close();

  const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
  await panel.addInitScript((payload) => {
    window.__copied = null;
    window.__failCopy = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          if (window.__failCopy) throw new DOMException('NotAllowedError');
          window.__copied = text;
        }
      }
    });
    window.chrome = {
      runtime: { id: 'test-extension' },
      permissions: { contains: async () => true, request: async () => true },
      tabs: { query: async () => [{ id: 1, title: payload.title, url: payload.url }] },
      scripting: { executeScript: async () => [{ result: payload }] }
    };
  }, { ...extracted, url: `${baseUrl}/test-pages/${name}` });
  await panel.goto(`${baseUrl}/src/sidepanel.html`);
  return panel;
}

test('AC-39 / AC-43 / AC-47 / AC-52：复制文本与屏幕四部分一致，含全部「另有 N」提示，按钮无 ✓', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const panel = await openPanel(browser, baseUrl, '01-noise-filter.html');
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true, '未生成摘要时禁用');
    assert.equal(await panel.locator('#copy-btn').textContent(), '复制摘要');
    assert.ok(!(await panel.locator('#copy-btn').textContent()).includes('✓'));

    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);
    assert.equal(await panel.locator('#status').textContent(), '', '复制前不显示成功提示');

    await panel.locator('#copy-btn').click();
    const copied = await panel.evaluate(() => window.__copied);
    assert.ok(copied.startsWith('标题：员工差旅报销管理办法 - 制度库\n网址：'));
    const order = ['页面主题', '关键要点', '数字与时间', '下一步'];
    let last = -1;
    for (const title of order) {
      const idx = copied.indexOf(title);
      assert.ok(idx > last, `${title} 顺序错误`);
      last = idx;
    }
    assert.equal(copied.split('另有 1 条相关要求，请查看原文').length - 1, 2);
    assert.ok(copied.includes('另有 3 条要点，请查看原文'));
    assert.ok(!copied.includes('重点'), '复制文本不含徽标');
    for (const id of ['key-points', 'numbers', 'next-steps']) {
      const items = await panel.locator(`#${id} li`).allInnerTexts();
      for (const li of items) {
        assert.ok(copied.includes(li.replace(/^重点/, '')), `屏幕条目未出现在复制文本：${li}`);
      }
    }
    assert.equal(await panel.locator('#status').textContent(), '已复制到剪贴板');
    await panel.waitForFunction(() => document.getElementById('status').textContent === '', null, { timeout: 4000 });
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-41 / AC-42：复制失败显示常驻提示，成功提示 2～3 秒后消失', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const panel = await openPanel(browser, baseUrl, '01-noise-filter.html');
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);
    await panel.evaluate(() => { window.__failCopy = true; });
    await panel.locator('#copy-btn').click();
    assert.equal(await panel.locator('#status').textContent(), '复制失败，请手动选中摘要复制');
    await panel.waitForTimeout(2700);
    assert.equal(await panel.locator('#status').textContent(), '复制失败，请手动选中摘要复制', '失败提示保留到下次操作');
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
