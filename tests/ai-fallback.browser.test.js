const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');
const { startServer: startBackend } = require('../server/app');

const ROOT = path.resolve(__dirname, '..');
const SECRET = 'sk-test-not-a-real-secret-abcdef123456';
const FIRST_URL = 'http://127.0.0.1/test-pages/07-cross-section-highlight.html';
const OTHER_URL = 'http://127.0.0.1/test-pages/01-noise-filter.html';
const PROHIBITIONS = [
  '不得使用大额现金垫付，禁止拆分报销单。',
  '单次报销金额超过 5000 元时不得由本人自行审批。',
  '禁止将差旅补贴转入非本人账户。'
];

function textOf(file) {
  const html = fs.readFileSync(path.join(ROOT, 'test-pages', file), 'utf8');
  const doc = new JSDOM(html).window.document;
  return { title: doc.title, text: (doc.querySelector('article') || doc.querySelector('main')).textContent };
}

const INIT = (mode) => {
  window.__storage = { mode };
  window.__mockTrigger = '';
  window.__listeners = { activated: [], updated: [] };
  window.__pageText = '';
  window.__tab = { id: 7, title: 'T', url: 'http://127.0.0.1/test-pages/01-noise-filter.html' };
  window.chrome = {
    runtime: { id: 'test-extension', openOptionsPage: () => {} },
    permissions: { contains: async () => true, request: async () => true },
    tabs: {
      query: async () => [window.__tab],
      onActivated: { addListener: (fn) => window.__listeners.activated.push(fn) },
      onUpdated: { addListener: (fn) => window.__listeners.updated.push(fn) }
    },
    scripting: { executeScript: async () => [{ result: { text: window.__pageText } }] },
    storage: {
      local: {
        get: async (key) => ({ [key]: window.__storage[key] }),
        set: async (data) => { Object.assign(window.__storage, data); }
      }
    }
  };
  // 转发到真实本机后端（模拟模式），测试可设置 __mockTrigger 稳定触发超时/超额度/无密钥
  window.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (window.__mockTrigger) body.mockTrigger = window.__mockTrigger;
    const res = await window.__serverCall(body);
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      json: async () => res.body
    };
  };
};

async function setup(options = {}) {
  const { server: staticServer, baseUrl } = await startServer();
  const backend = await startBackend({
    port: 0,
    env: {
      MOCK_MODE: '1',
      ALLOWED_EXTENSION_ID: 'test-extension',
      MODEL_TIMEOUT_MS: '300',
      DEEPSEEK_API_KEY: SECRET
    },
    dailyLimit: 20
  });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 360, height: 720 } });
  await context.exposeFunction('__serverCall', async (body) => {
    const res = await fetch(`${backend.baseUrl}/api/summarize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'chrome-extension://test-extension'
      },
      body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  });
  await context.addInitScript(INIT, options.mode || 'enterprise');
  const page = await context.newPage();
  const logs = [];
  page.on('console', (msg) => logs.push(msg.text()));
  await page.goto(`${baseUrl}/src/sidepanel.html`);
  const pageData = options.pageData || textOf('07-cross-section-highlight.html');
  await page.evaluate(({ data, url }) => {
    window.__pageText = data.text;
    window.__tab = { id: 7, title: data.title, url };
  }, { data: pageData, url: options.url || FIRST_URL });
  return {
    page, logs, backend,
    close: async () => {
      await browser.close();
      backend.server.closeAllConnections?.();
      await backend.close();
      staticServer.closeAllConnections?.();
      await new Promise((resolve) => staticServer.close(resolve));
    }
  };
}

async function readAndSend(page) {
  await page.locator('#read-btn').click();
  await page.waitForFunction(() => !document.getElementById('ai-btn').disabled);
  await page.locator('#ai-btn').click();
  await page.locator('#confirm-send-btn').click();
}

function switchTab(page, tabId, url, title) {
  return page.evaluate(({ tabId, url, title }) => {
    window.__tab = { id: tabId, title, url };
    window.__listeners.activated[0]({ tabId });
  }, { tabId, url, title });
}

function navigateCurrentTab(page, url, title) {
  return page.evaluate(({ url, title }) => {
    window.__tab = { id: 7, title, url };
    window.__listeners.updated[0](7, { url }, window.__tab);
  }, { url, title });
}

test('AC-63 AI 摘要上方禁令原句去重保序、红框 + 重点徽标，复制含标题网址禁令与 AI 摘要', async () => {
  const pageData = textOf('07-cross-section-highlight.html');
  // 追加一条与原句完全相同的禁令，验证去重
  pageData.text += `\n${PROHIBITIONS[0]}`;
  const env = await setup({ pageData });
  try {
    const { page } = env;
    await readAndSend(page);
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);

    const box = page.locator('#ai-constraints .ai-constraint-box');
    assert.equal(await box.isVisible(), true);
    const items = page.locator('#ai-constraints li.constraint');
    assert.equal(await items.count(), 3, '重复禁令去重后保留 3 条');
    const texts = [];
    for (let i = 0; i < 3; i += 1) {
      const li = items.nth(i);
      texts.push(await li.textContent());
      assert.equal(await li.locator('.badge').textContent(), '重点');
      assert.equal(await li.evaluate((el) => getComputedStyle(el).borderLeftColor), 'rgb(220, 38, 38)', '红框高亮');
    }
    assert.deepEqual(texts, PROHIBITIONS.map((s) => `重点${s}`), '按原文顺序');
    const boxTop = await box.boundingBox();
    const aiTextTop = await page.locator('#ai-text').boundingBox();
    assert.ok(boxTop.y < aiTextTop.y, '禁令位于 AI 摘要上方');

    await page.evaluate(() => {
      window.__copied = null;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__copied = text; } }
      });
    });
    await page.locator('#copy-btn').click();
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('已复制到剪贴板'));
    const copied = await page.evaluate(() => window.__copied);
    const aiSummary = await page.locator('#ai-text').textContent();
    let pos = 0;
    for (const part of [`标题：${pageData.title}`, `网址：${FIRST_URL}`, ...PROHIBITIONS, aiSummary]) {
      const found = copied.indexOf(part, pos);
      assert.ok(found >= pos, `复制文本按顺序包含：${part.slice(0, 30)}`);
      pos = found + part.length;
    }
  } finally {
    await env.close();
  }
});

test('AC-67 未配密钥：退回本地四部分摘要并说明原因、可复制', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await page.evaluate(() => { window.__mockTrigger = 'no_key'; });
    await readAndSend(page);
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('未配置密钥'));
    assert.equal(await page.locator('#ai-card').isVisible(), false);
    assert.equal(await page.locator('#topic-line').isVisible(), true, '本地四部分摘要可见');
    assert.equal(await page.locator('.summary-card').first().isVisible(), true);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false, '退回后仍可复制');
    assert.equal(await page.locator('#foot-meta').textContent(), '摘要已生成 · 可点击复制');
  } finally {
    await env.close();
  }
});

test('AC-67 后端未启动：退回本地四部分摘要并说明原因、可复制', async () => {
  const env = await setup();
  try {
    const { page } = env;
    env.backend.server.closeAllConnections?.();
    await env.backend.close();
    await readAndSend(page);
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('后端未启动'));
    assert.equal(await page.locator('#ai-card').isVisible(), false);
    assert.equal(await page.locator('#topic-line').isVisible(), true);
    assert.equal(await page.locator('.summary-card').first().isVisible(), true);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false);
  } finally {
    await env.close();
  }
});

test('AC-75 AI 生成中切换标签页：结束加载态、旧摘要降级、结果不显示为新页摘要', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await page.evaluate(() => { window.__mockTrigger = 'timeout'; });
    await readAndSend(page);
    assert.equal(await page.locator('#foot-meta').textContent(), 'AI 摘要生成中…');
    await switchTab(page, 8, OTHER_URL, '另一页');
    await page.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('#foot-meta').textContent(), '旧摘要 · 复制不可用');
    assert.equal(await page.locator('#copy-btn').isDisabled(), true);
    assert.equal(await page.locator('.stale-badge').textContent(), '旧摘要');
    assert.ok(!(await page.locator('#ai-bar-hint').textContent()).includes('生成中'), '加载态已结束');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#ai-card').isVisible(), false, '在途结果未显示为新页摘要');
    assert.equal(await page.locator('#ai-text').textContent(), '');
  } finally {
    await env.close();
  }
});

test('AC-76 AI 生成中当前页跳转网址：结束加载态、旧摘要降级、结果不显示为新网址摘要', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await page.evaluate(() => { window.__mockTrigger = 'timeout'; });
    await readAndSend(page);
    await navigateCurrentTab(page, OTHER_URL, '跳转后的页面');
    await page.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('#foot-meta').textContent(), '旧摘要 · 复制不可用');
    assert.equal(await page.locator('#copy-btn').isDisabled(), true);
    assert.ok(!(await page.locator('#ai-bar-hint').textContent()).includes('生成中'), '加载态已结束');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#ai-card').isVisible(), false);
  } finally {
    await env.close();
  }
});

test('AC-77 AI 摘要已生成后切换标签页：旧摘要降级与角标、禁用复制；切回原页恢复', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await readAndSend(page);
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);
    await switchTab(page, 8, OTHER_URL, '另一页');
    await page.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('.stale-badge').textContent(), '旧摘要');
    assert.equal(await page.locator('#ai-card').evaluate((el) => el.classList.contains('dim')), true);
    assert.equal(await page.locator('#copy-btn').isDisabled(), true);
    await switchTab(page, 7, FIRST_URL, '原页');
    await page.waitForFunction(() => document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false, '切回原页且网址未变时恢复复制');
    assert.equal(await page.locator('#ai-card').isVisible(), true);
  } finally {
    await env.close();
  }
});

test('AC-75 / AC-77 已有 AI 摘要再次生成中切换标签页：旧摘要降级、切回原页恢复', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await readAndSend(page);
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);
    const firstSummary = await page.locator('#ai-text').textContent();
    await page.evaluate(() => { window.__mockTrigger = 'timeout'; });
    await page.locator('#ai-btn').click();
    await page.locator('#confirm-send-btn').click();
    assert.equal(await page.locator('#foot-meta').textContent(), 'AI 摘要生成中…');
    await switchTab(page, 8, OTHER_URL, '另一页');
    await page.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('#foot-meta').textContent(), '旧摘要 · 复制不可用');
    assert.equal(await page.locator('#copy-btn').isDisabled(), true);
    assert.equal(await page.locator('.stale-badge').textContent(), '旧摘要');
    assert.equal(await page.locator('#ai-card').isVisible(), true, '已有 AI 摘要按旧摘要降级展示');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#ai-text').textContent(), firstSummary, '在途超时结果不覆盖旧摘要');
    await switchTab(page, 7, FIRST_URL, '原页');
    await page.waitForFunction(() => document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false, '切回原页恢复复制');
    assert.equal(await page.locator('#ai-card').isVisible(), true);
    assert.equal(await page.locator('#ai-btn').isDisabled(), false, '切回原页恢复 AI 入口');
    assert.ok(!(await page.locator('#status').textContent()).includes('已切换'), '切页状态提示已清除');
  } finally {
    await env.close();
  }
});

test('AC-78 AI 摘要已生成后当前页跳转网址：旧摘要降级与角标、禁用复制；切回原网址恢复', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await readAndSend(page);
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);
    await navigateCurrentTab(page, OTHER_URL, '跳转后的页面');
    await page.waitForFunction(() => !document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('.stale-badge').textContent(), '旧摘要');
    assert.equal(await page.locator('#copy-btn').isDisabled(), true);
    await navigateCurrentTab(page, FIRST_URL, '原标题');
    await page.waitForFunction(() => document.getElementById('stale-banner').hidden);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false);
  } finally {
    await env.close();
  }
});

test('AC-79 模拟模式稳定触发模型超时：退回本地摘要并说明「AI 摘要超时，已退回本地摘要」', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await page.evaluate(() => { window.__mockTrigger = 'timeout'; });
    await readAndSend(page);
    await page.waitForFunction(() => document.getElementById('status').textContent === 'AI 摘要超时，已退回本地摘要');
    assert.equal(await page.locator('#ai-card').isVisible(), false);
    assert.equal(await page.locator('#topic-line').isVisible(), true);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false);
  } finally {
    await env.close();
  }
});

test('AC-80 模拟模式稳定触发当天 20 次额度上限：退回本地摘要并说明额度原因', async () => {
  const env = await setup();
  try {
    const { page } = env;
    await page.evaluate(() => { window.__mockTrigger = 'quota'; });
    await readAndSend(page);
    await page.waitForFunction(() => document.getElementById('status').textContent === '今日 AI 调用已达上限，已退回本地摘要');
    assert.equal(await page.locator('#ai-card').isVisible(), false);
    assert.equal(await page.locator('#topic-line').isVisible(), true);
    assert.equal(await page.locator('#copy-btn').isDisabled(), false);
  } finally {
    await env.close();
  }
});

test('AC-69 插件与后端日志不记录正文、标题、网址与密钥', async () => {
  const pageData = textOf('07-cross-section-highlight.html');
  const env = await setup({ pageData });
  const serverLogs = [];
  const origInfo = console.info;
  console.info = (...args) => { serverLogs.push(args.join(' ')); origInfo(...args); };
  try {
    const { page } = env;
    await readAndSend(page);
    await page.waitForFunction(() => !document.getElementById('ai-card').hidden);
    await page.evaluate(() => { window.__mockTrigger = 'timeout'; });
    await readAndSend(page);
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('AI 摘要超时'));
    const allLogs = [...env.logs, ...serverLogs].join('\n');
    const bodyLines = pageData.text.split('\n').map((s) => s.trim()).filter(Boolean);
    for (const secret of [SECRET, pageData.title, FIRST_URL, ...PROHIBITIONS, ...bodyLines]) {
      assert.ok(!allLogs.includes(secret), `日志不得包含敏感内容：${secret.slice(0, 30)}`);
    }
    assert.ok(serverLogs.some((line) => line.includes('[copilot-server]')));
    assert.ok(env.logs.some((line) => line.includes('[copilot]')));
  } finally {
    console.info = origInfo;
    await env.close();
  }
});
