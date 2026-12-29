const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

async function extract(browser, baseUrl, name) {
  const p = await browser.newPage();
  await p.goto(`${baseUrl}/test-pages/${name}`);
  await p.addScriptTag({ path: path.join(ROOT, 'src', 'content-extractor.js') });
  const r = await p.evaluate(() => window.ContentExtractor.extractArticle(document));
  await p.close();
  return r;
}

test('AC-15～AC-20：来源卡片、跨标签/同标签切换提示、旧摘要降级与恢复、加载中切换', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const e01 = await extract(browser, baseUrl, '01-noise-filter.html');
    const e02 = await extract(browser, baseUrl, '02-multiple-articles.html');
    const url01 = `${baseUrl}/test-pages/01-noise-filter.html`;
    const url02 = `${baseUrl}/test-pages/02-multiple-articles.html`;

    const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
    await panel.addInitScript(({ e01, e02, url01, url02 }) => {
      window.__tab = { id: 7, title: '员工差旅报销管理办法 - 制度库', url: url01 };
      window.__listeners = { activated: [], updated: [] };
      window.__switchDuringRead = false;
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: { contains: async () => true, request: async () => true },
        tabs: {
          query: async () => [window.__tab],
          onActivated: { addListener: (fn) => window.__listeners.activated.push(fn) },
          onUpdated: { addListener: (fn) => window.__listeners.updated.push(fn) }
        },
        scripting: {
          executeScript: async () => {
            if (window.__switchDuringRead) {
              window.__switchDuringRead = false;
              window.__tab = { id: 8, title: '帮助中心 - 三期公告合辑', url: url02 };
              for (const fn of window.__listeners.activated) fn({ tabId: 8 });
            }
            return [{ result: { ...e01, tabId: 7 } }];
          }
        }
      };
      window.__data = { e01, e02 };
    }, { e01, e02, url01, url02 });
    await panel.goto(`${baseUrl}/src/sidepanel.html`);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);

    // AC-15：来源卡片含标题、网址、读取时间
    assert.equal(await panel.locator('#source-title').textContent(), '员工差旅报销管理办法 - 制度库');
    assert.equal(await panel.locator('#source-url').textContent(), url01);
    assert.ok((await panel.locator('#source-time').textContent()).length > 0);
    assert.equal(await panel.locator('#stale-banner').isHidden(), true);

    // AC-16 / AC-17：切到 02，显示切换提示、旧摘要角标、整体降级、复制禁用
    await panel.evaluate((url02) => {
      window.__tab = { id: 8, title: '帮助中心 - 三期公告合辑', url: url02 };
      for (const fn of window.__listeners.activated) fn({ tabId: 8 });
    }, url02);
    await panel.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    const bannerText = await panel.locator('#stale-banner').textContent();
    assert.ok(bannerText.startsWith(
      `当前标签页已切换，下方摘要仍属于《员工差旅报销管理办法 - 制度库》（${url01}），点击『读取当前页面』更新`),
      `切换提示应与 AC-16 逐字一致：${bannerText}`);
    assert.equal(await panel.locator('.stale-badge').textContent(), '旧摘要');
    assert.equal(await panel.locator('#source-card').evaluate((el) => el.classList.contains('dim')), true);
    assert.equal(await panel.locator('.summary-card').first().evaluate((el) => el.classList.contains('dim')), true);
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);

    // AC-18：切回 01 且网址未变，自动恢复
    await panel.evaluate((url01) => {
      window.__tab = { id: 7, title: '员工差旅报销管理办法 - 制度库', url: url01 };
      for (const fn of window.__listeners.activated) fn({ tabId: 7 });
    }, url01);
    await panel.waitForFunction(() => document.getElementById('stale-banner').hidden);
    assert.equal(await panel.locator('#source-card').evaluate((el) => el.classList.contains('dim')), false);
    assert.equal(await panel.locator('#copy-btn').isDisabled(), false);

    // AC-19：同标签页跳转到新网址，同样降级并禁用复制
    await panel.evaluate((url02) => {
      const tab = { id: 7, title: '帮助中心 - 三期公告合辑', url: url02 };
      window.__tab = tab;
      for (const fn of window.__listeners.updated) fn(7, { url: url02 }, tab);
    }, url02);
    await panel.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);

    // AC-20：加载过程中切到另一标签页，旧请求结果不冒充新页摘要
    await panel.evaluate((url01) => {
      window.__tab = { id: 7, title: '员工差旅报销管理办法 - 制度库', url: url01 };
      for (const fn of window.__listeners.activated) fn({ tabId: 7 });
    }, url01);
    await panel.waitForFunction(() => document.getElementById('stale-banner').hidden);
    await panel.evaluate(() => { window.__switchDuringRead = true; });
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
    assert.equal(await panel.locator('#source-title').textContent(), '员工差旅报销管理办法 - 制度库');
    assert.equal(await panel.locator('#loading-block').isHidden(), true);
    assert.equal(await panel.locator('#error-block').isHidden(), true);
    assert.equal(await panel.locator('#status').textContent(), '');
    assert.equal(await panel.locator('.summary-card').first().isHidden(), false);
    assert.equal(await panel.locator('.summary-card').first().evaluate((el) => el.classList.contains('dim')), true);
    assert.equal(await panel.locator('#foot-meta').textContent(), '旧摘要 · 复制不可用');
    assert.ok((await panel.locator('#stale-banner').textContent()).startsWith(
      '当前标签页已切换，下方摘要仍属于《员工差旅报销管理办法 - 制度库》'));
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-20：首次读取期间切换标签页，结束加载态并提示切换，不出现空白旧摘要', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const e01 = await extract(browser, baseUrl, '01-noise-filter.html');
    const url01 = `${baseUrl}/test-pages/01-noise-filter.html`;
    const url02 = `${baseUrl}/test-pages/02-multiple-articles.html`;
    const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
    await panel.addInitScript(({ e01, url01, url02 }) => {
      window.__tab = { id: 7, title: '员工差旅报销管理办法 - 制度库', url: url01 };
      window.__listeners = { activated: [], updated: [] };
      window.__switchDuringRead = true;
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: { contains: async () => true, request: async () => true },
        tabs: {
          query: async () => [window.__tab],
          onActivated: { addListener: (fn) => window.__listeners.activated.push(fn) },
          onUpdated: { addListener: (fn) => window.__listeners.updated.push(fn) }
        },
        scripting: {
          executeScript: async () => {
            if (window.__switchDuringRead) {
              window.__switchDuringRead = false;
              window.__tab = { id: 8, title: '帮助中心 - 三期公告合辑', url: url02 };
              for (const fn of window.__listeners.activated) fn({ tabId: 8 });
            }
            return [{ result: { ...e01, tabId: 7 } }];
          }
        }
      };
    }, { e01, url01, url02 });
    await panel.goto(`${baseUrl}/src/sidepanel.html`);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('message-block').hidden);
    const msg = '已切换到其他标签页，请点击『读取当前页面』更新';
    assert.equal(await panel.locator('#message-title').textContent(), msg);
    assert.equal(await panel.locator('#status').textContent(), msg);
    assert.equal(await panel.locator('#loading-block').isHidden(), true);
    assert.equal(await panel.locator('#stale-banner').isHidden(), true);
    assert.equal(await panel.locator('#topic-line').isHidden(), true);
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
    assert.equal(await panel.locator('#foot-meta').textContent(), '尚未生成摘要 · 复制不可用');
    // 切回原标签页重新读取后恢复正常摘要态
    await panel.evaluate((url01) => {
      window.__tab = { id: 7, title: '员工差旅报销管理办法 - 制度库', url: url01 };
      for (const fn of window.__listeners.activated) fn({ tabId: 7 });
    }, url01);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);
    assert.equal(await panel.locator('#message-block').isHidden(), true);
    assert.equal(await panel.locator('#status').textContent(), '');
    assert.equal(await panel.locator('#source-title').textContent(), '员工差旅报销管理办法 - 制度库');
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('空内容态清除来源，切换标签页不串出旧摘要提示', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const url01 = `${baseUrl}/test-pages/09-empty-body.html`;
    const url02 = `${baseUrl}/test-pages/02-multiple-articles.html`;
    const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
    await panel.addInitScript(({ url01, url02 }) => {
      window.__tab = { id: 7, title: '空白正文测试页', url: url01 };
      window.__listeners = { activated: [], updated: [] };
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: { contains: async () => true, request: async () => true },
        tabs: {
          query: async () => [window.__tab],
          onActivated: { addListener: (fn) => window.__listeners.activated.push(fn) }
        },
        scripting: {
          executeScript: async () => [{ result: { title: '空白正文测试页', url: url01, text: '', readAt: '2026-12-28 10:00' } }]
        }
      };
      window.__url02 = url02;
    }, { url01, url02 });
    await panel.goto(`${baseUrl}/src/sidepanel.html`);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('message-block').hidden);
    assert.equal(await panel.locator('#message-title').textContent(), '当前页面没有可读取的正文内容。');
    await panel.evaluate(() => {
      window.__tab = { id: 8, title: '帮助中心 - 三期公告合辑', url: window.__url02 };
      for (const fn of window.__listeners.activated) fn({ tabId: 8 });
    });
    assert.equal(await panel.locator('#stale-banner').isHidden(), true);
    assert.equal(await panel.locator('#message-title').textContent(), '当前页面没有可读取的正文内容。');
    assert.equal(await panel.locator('#foot-meta').textContent(), '空内容 · 复制不可用');
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
