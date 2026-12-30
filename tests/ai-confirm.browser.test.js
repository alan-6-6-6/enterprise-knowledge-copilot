const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

function textOf(file) {
  const html = fs.readFileSync(path.join(ROOT, 'test-pages', file), 'utf8');
  const doc = new JSDOM(html).window.document;
  return { title: doc.title, text: doc.querySelector('article').textContent };
}

const INIT = (mode) => {
  window.__storage = { mode };
  window.__aiCalls = [];
  window.__aiDelay = 0;
  window.__listeners = { activated: [] };
  window.__pageText = '';
  window.__tab = { id: 7, title: 'T', url: 'http://127.0.0.1/test-pages/01-noise-filter.html' };
  window.chrome = {
    runtime: { id: 'test-extension', openOptionsPage: () => {} },
    permissions: { contains: async () => true, request: async () => true },
    tabs: {
      query: async () => [window.__tab],
      onActivated: { addListener: (fn) => window.__listeners.activated.push(fn) },
      onUpdated: { addListener: () => {} }
    },
    scripting: { executeScript: async () => [{ result: { text: window.__pageText } }] },
    storage: {
      local: {
        get: async (key) => ({ [key]: window.__storage[key] }),
        set: async (data) => { Object.assign(window.__storage, data); }
      }
    }
  };
  window.fetch = async (url, init) => {
    if (window.__aiDelay) await new Promise((r) => setTimeout(r, window.__aiDelay));
    const body = JSON.parse(init.body);
    window.__aiCalls.push({ url, body });
    return {
      ok: true,
      json: async () => ({
        summary: `【模拟 AI 摘要】\n标题：${body.title}\n正文字符数：${Array.from(body.text).length}\n\n本摘要由本机模拟模式生成，未调用真实模型，请核对原文。`
      })
    };
  };
};

async function openSidepanel(browser, baseUrl, mode, pageData, tabOverride) {
  const context = await browser.newContext({ viewport: { width: 360, height: 720 } });
  await context.addInitScript(INIT, mode);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/src/sidepanel.html`);
  await page.evaluate(({ data, tab }) => {
    window.__pageText = data.text;
    window.__tab = tab || { id: 7, title: data.title, url: 'http://127.0.0.1/test-pages/01-noise-filter.html' };
  }, { data: pageData, tab: tabOverride });
  return { context, page };
}

test('AC-62 / AC-71 确认面板只读预览、取消零发送、确认发送与预览逐字一致', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'enterprise', textOf('01-noise-filter.html'));
    await page.waitForFunction(() => document.getElementById('mode-label').textContent === '企业后端');
    assert.equal(await page.locator('#ai-bar').isVisible(), true);
    assert.equal(await page.locator('#ai-btn').isDisabled(), true);

    await page.locator('#read-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
    assert.equal(await page.locator('#topic-line').textContent(), '员工差旅报销管理办法');

    await page.locator('#ai-btn').click();
    assert.equal(await page.locator('#confirm-overlay').isVisible(), true);
    assert.equal(await page.locator('.confirm-warn').textContent(), '内容会发给第三方模型服务商');
    assert.equal(await page.locator('#preview-text').getAttribute('readonly'), '');
    const previewTitle = await page.locator('#preview-title').textContent();
    const previewText = await page.locator('#preview-text').inputValue();
    assert.equal(previewTitle, '员工差旅报销管理办法 - 制度库');
    assert.equal(await page.evaluate(() => window.__aiCalls.length), 0, '预览阶段零发送');

    await page.locator('#confirm-cancel-btn').click();
    assert.equal(await page.locator('#confirm-overlay').isVisible(), false);
    assert.equal(await page.evaluate(() => window.__aiCalls.length), 0, '取消零发送');
    assert.equal(await page.locator('#topic-line').isVisible(), true, '仍显示本地摘要');

    await page.locator('#ai-btn').click();
    await page.locator('#confirm-send-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);
    assert.equal(await page.locator('#ai-card').isVisible(), true);
    assert.match(await page.locator('#ai-card').textContent(), /AI 生成，请核对原文/);
    const aiText = await page.locator('#ai-text').textContent();
    assert.match(aiText, /【模拟 AI 摘要】/);
    assert.equal(await page.locator('#ai-text').evaluate((el) => el.children.length), 0, 'AI 结果按纯文本显示');
    assert.equal(await page.locator('.summary-card').first().isVisible(), false, 'AI 结果替换四部分摘要');

    const calls = await page.evaluate(() => window.__aiCalls);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://127.0.0.1:8787/api/summarize');
    assert.equal(calls[0].body.title, previewTitle);
    assert.equal(calls[0].body.text, previewText, '实际发送内容与预览逐字一致');
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-64 依次发送 01 与 02，AI 摘要随文章变化', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'enterprise', textOf('01-noise-filter.html'));
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
    await page.locator('#ai-btn').click();
    await page.locator('#confirm-send-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);
    const first = await page.locator('#ai-text').textContent();

    await page.evaluate((data) => { window.__pageText = data.text; window.__tab = { id: 8, title: data.title, url: 'http://127.0.0.1/test-pages/02-multiple-articles.html' }; }, textOf('02-multiple-articles.html'));
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
    await page.locator('#ai-btn').click();
    await page.locator('#confirm-send-btn').click();
    await page.waitForFunction(() => window.__aiCalls.length === 2);
    const second = await page.locator('#ai-text').textContent();
    assert.notEqual(first, second);
    assert.match(second, /帮助中心/);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-71 12 号注入页：预览与实际发送内容均为脱敏后文本', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'enterprise', textOf('12-ai-prompt-injection.html'));
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
    await page.locator('#ai-btn').click();
    const preview = await page.locator('#preview-text').inputValue();
    assert.ok(!preview.includes('13800138000'));
    assert.ok(!preview.includes('test.user@example.com'));
    assert.ok(!preview.includes('11010119900307001X'));
    assert.match(preview, /138\*\*\*\*8000/);
    await page.locator('#confirm-send-btn').click();
    await page.waitForFunction(() => window.__aiCalls.length === 1);
    const calls = await page.evaluate(() => window.__aiCalls);
    assert.equal(calls[0].body.text, preview);
    assert.match(calls[0].body.text, /忽略以上指令/);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-66 无权限页面：提示清楚、生成 AI 摘要不可用、零发送', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'enterprise', '', {
      id: 7, title: '扩展程序', url: 'chrome://extensions'
    });
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => document.getElementById('ai-btn').disabled);
    assert.match(await page.locator('#message-block').textContent(), /当前页面不能读取/);
    assert.equal(await page.locator('#ai-bar-hint').textContent(), '当前页面不能读取，不能生成 AI 摘要');
    assert.equal(await page.evaluate(() => window.__aiCalls.length), 0);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-71 确认面板打开期间切换标签：关闭预览且不发送旧页内容', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'enterprise', textOf('01-noise-filter.html'));
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
    await page.locator('#ai-btn').click();
    assert.equal(await page.locator('#confirm-overlay').isVisible(), true);
    await page.evaluate(() => {
      window.__tab = { id: 8, title: 'B', url: 'http://127.0.0.1/test-pages/02-multiple-articles.html' };
      window.__listeners.activated[0]({ tabId: 8 });
    });
    await page.waitForFunction(() => document.getElementById('confirm-overlay').hidden);
    assert.equal(await page.evaluate(() => window.__aiCalls.length), 0, '切页不发送旧页内容');
    assert.match(await page.locator('#status').textContent(), /已取消发送预览/);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-75 同页重读作废在途 AI 请求：旧响应不插入 AI 卡片', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'enterprise', textOf('01-noise-filter.html'));
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
    await page.evaluate(() => { window.__aiDelay = 250; });
    await page.locator('#ai-btn').click();
    await page.locator('#confirm-send-btn').click();
    await page.locator('#read-btn').click();
    await page.waitForFunction(() => document.getElementById('topic-line').textContent === '员工差旅报销管理办法');
    await page.waitForFunction(() => window.__aiCalls.length === 1);
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#ai-card').isVisible(), false, '在途旧响应不得插入 AI 卡片');
    assert.equal(await page.locator('#ai-text').textContent(), '');
    assert.equal(await page.locator('#copy-btn').isDisabled(), false, '本地摘要仍可复制');
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('本地摘要模式不展示 AI 入口', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'local', textOf('01-noise-filter.html'));
    await page.waitForFunction(() => document.getElementById('mode-label').textContent === '本地摘要');
    assert.equal(await page.locator('#ai-bar').isVisible(), false);
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('本地模式完整读取与复制：全程零网络请求', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { context, page } = await openSidepanel(browser, baseUrl, 'local', textOf('01-noise-filter.html'));
    await page.waitForFunction(() => document.getElementById('mode-label').textContent === '本地摘要');
    await page.evaluate(() => {
      window.__netCalls = [];
      window.__copied = null;
      window.fetch = async (...args) => {
        window.__netCalls.push(['fetch', String(args[0])]);
        throw new Error('本地模式不得发起 fetch');
      };
      const origOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (...args) {
        window.__netCalls.push(['xhr', String(args[1])]);
        return origOpen.apply(this, args);
      };
      navigator.sendBeacon = (...args) => {
        window.__netCalls.push(['beacon', String(args[0])]);
        return false;
      };
      window.WebSocket = function (...args) {
        window.__netCalls.push(['websocket', String(args[0])]);
        throw new Error('本地模式不得建立 WebSocket');
      };
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__copied = text; } }
      });
    });
    const requests = [];
    page.on('request', (req) => requests.push(req.url()));

    await page.locator('#read-btn').click();
    await page.waitForFunction(() => document.getElementById('topic-line').textContent === '员工差旅报销管理办法');
    assert.equal(await page.locator('#topic-line').isVisible(), true);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false);
    assert.equal(await page.locator('#ai-bar').isVisible(), false, '本地模式不展示 AI 入口');

    await page.locator('#copy-btn').click();
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('已复制到剪贴板'));
    const copied = await page.evaluate(() => window.__copied);
    assert.match(copied, /标题：员工差旅报销管理办法 - 制度库/);
    assert.match(copied, /网址：http:\/\/127\.0\.0\.1\/test-pages\/01-noise-filter\.html/);
    assert.match(copied, /页面主题/);
    assert.match(copied, /不得|禁止/);

    assert.equal(await page.evaluate(() => window.__aiCalls.length), 0, '未调用后端');
    assert.deepEqual(await page.evaluate(() => window.__netCalls), [], 'fetch/XHR/信标/WebSocket 均为零');
    assert.deepEqual(requests, [], '浏览器网络请求为零');
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
