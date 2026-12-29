const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

test('真实浏览器：可见正文提取不读密码框、表单值与隐藏内容，且不改原页 DOM', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/test-pages/01-noise-filter.html`);
    const before = await page.evaluate(() => document.body.innerHTML);
    await page.addScriptTag({ path: path.join(ROOT, 'src', 'page-reader.js') });
    const text = await page.evaluate(() => window.PageReader.extractVisiblePageText().text);
    const after = await page.evaluate(() => document.body.innerHTML);

    assert.equal(before, after, '不得修改原网页 DOM');
    assert.match(text, /员工差旅报销管理办法/);
    assert.match(text, /为规范出差费用报销/);
    assert.ok(!text.includes('SHOULD_NOT_BE_READ_001'), '不得读取密码框');
    assert.ok(!text.includes('HIDDEN_TEXT_SHOULD_NOT_BE_READ_001'), '不得读取隐藏内容');
    assert.ok(!text.includes('搜索制度（不应被读取）'), '不得读取表单输入占位');
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('真实浏览器侧边栏：点击才授权与注入，渲染当前页标题、网址与正文，无外部请求', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
    const page = await context.newPage();
    const externalRequests = [];
    page.on('request', (req) => {
      if (!req.url().startsWith(baseUrl)) externalRequests.push(req.url());
    });
    await page.addInitScript((targetUrl) => {
      window.__calls = [];
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: {
          contains: async (q) => { window.__calls.push(['contains', q]); return false; },
          request: async (q) => { window.__calls.push(['request', q]); return true; }
        },
        tabs: {
          query: async (q) => {
            window.__calls.push(['tabs.query', q]);
            return [{ id: 7, title: '员工差旅报销管理办法 - 制度库', url: targetUrl }];
          }
        },
        scripting: {
          executeScript: async (arg) => {
            window.__calls.push(['scripting.executeScript', arg.target.tabId]);
            return [{ result: { text: '员工差旅报销管理办法\n为规范出差费用报销，自 2026-12-01 起执行以下标准。' } }];
          }
        }
      };
    }, `${baseUrl}/test-pages/01-noise-filter.html`);

    await page.goto(`${baseUrl}/src/sidepanel.html`);
    assert.deepEqual(await page.evaluate(() => window.__calls), [], '静置时不得申请权限或注入脚本');

    await page.locator('#read-btn').click();
    await page.waitForFunction(() => document.getElementById('source-title').textContent.length > 0);
    const calls = await page.evaluate(() => window.__calls);
    assert.deepEqual(calls.map((c) => c[0]), ['tabs.query', 'contains', 'request', 'tabs.query', 'scripting.executeScript']);
    assert.match(await page.locator('#source-title').textContent(), /员工差旅报销管理办法 - 制度库/);
    assert.match(await page.locator('#source-url').textContent(), /01-noise-filter\.html/);
    assert.equal(await page.locator('#raw-card').isHidden(), true);
    assert.equal(await page.locator('#next-steps-extra').textContent(), '原文未写明具体下一步，请查看页面原文确认。');
    assert.deepEqual(externalRequests, [], '不得发起外部网络请求');
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
