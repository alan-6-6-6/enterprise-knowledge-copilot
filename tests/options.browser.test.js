const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const STORAGE_INIT = () => {
  // window.name 在同一标签页重载后仍保留，用于模拟重启后的持久存储
  window.__storage = window.name ? JSON.parse(window.name) : {};
  window.chrome = {
    runtime: { id: 'test-extension', openOptionsPage: () => { window.__openedOptions = true; } },
    storage: {
      local: {
        get: async (key) => ({ [key]: window.__storage[key] }),
        set: async (data) => {
          Object.assign(window.__storage, data);
          window.name = JSON.stringify(window.__storage);
        }
      }
    }
  };
};

test('AC-68 真实浏览器：设置页选择与重启后模式仍在（360px / 320px 无溢出）', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 320]) {
      const context = await browser.newContext({ viewport: { width, height: 720 } });
      await context.addInitScript(STORAGE_INIT);
      const page = await context.newPage();

      await page.goto(`${baseUrl}/src/options.html`);
      assert.equal(await page.locator('#mode-local').isChecked(), true);
      assert.equal(await page.locator('#mode-enterprise').isChecked(), false);
      assert.equal(await page.locator('.option-hint.local').textContent(), '内容不离开本机');
      assert.equal(await page.locator('.option-hint.warn').textContent(), '需先启动本机后端；确认后内容会发给第三方模型服务商');
      assert.equal(await page.locator('.option-hint.local').isVisible(), true);
      assert.equal(await page.locator('.option-hint.warn').isVisible(), true);

      await page.locator('#mode-enterprise').check();
      assert.match(await page.locator('#options-status').textContent(), /已保存：企业后端/);

      // 模拟浏览器重启：重新加载文档，持久存储仍在
      await page.reload();
      assert.equal(await page.locator('#mode-enterprise').isChecked(), true);
      assert.equal(await page.locator('#mode-local').isChecked(), false);

      await page.locator('#mode-local').check();
      await page.reload();
      assert.equal(await page.locator('#mode-local').isChecked(), true);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `${width}px 不应横向溢出`);
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-68 侧边栏显示当前模式并可打开设置页', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
    await context.addInitScript(() => {
      window.__storage = { mode: 'enterprise' };
      window.chrome = {
        runtime: { id: 'test-extension', openOptionsPage: () => { window.__openedOptions = true; } },
        permissions: { contains: async () => true, request: async () => true },
        tabs: { query: async () => [{ id: 7, title: 'T', url: 'http://127.0.0.1/' }] },
        scripting: { executeScript: async () => [] },
        storage: {
          local: {
            get: async (key) => ({ [key]: window.__storage[key] }),
            set: async (data) => { Object.assign(window.__storage, data); }
          }
        }
      };
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/src/sidepanel.html`);
    await page.waitForFunction(() => document.getElementById('mode-label').textContent === '企业后端');
    await page.locator('#settings-btn').click();
    assert.equal(await page.evaluate(() => window.__openedOptions), true);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
