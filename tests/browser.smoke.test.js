const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

test('真实浏览器自检：可见性、密码框与隐藏内容可判别', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/test-pages/01-noise-filter.html`);

    assert.equal(await page.title(), '员工差旅报销管理办法 - 制度库');
    assert.equal(await page.locator('h1').first().textContent(), '员工差旅报销管理办法');

    const password = page.locator('input[type="password"]').first();
    assert.equal(await password.inputValue(), 'SHOULD_NOT_BE_READ_001');

    const hidden = page.locator('div[style*="display:none"]').first();
    assert.equal(await hidden.isVisible(), false);
    assert.match(await hidden.textContent(), /HIDDEN_TEXT_SHOULD_NOT_BE_READ_001/);

    const visibleBlock = page.locator('article p').first();
    assert.equal(await visibleBlock.isVisible(), true);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
