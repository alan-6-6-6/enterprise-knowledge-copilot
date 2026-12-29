const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

test('AC-49 / AC-50：日志脱敏、无对外网络请求、无存储写入', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const target = await browser.newPage();
    await target.goto(`${baseUrl}/test-pages/01-noise-filter.html`);
    await target.addScriptTag({ path: path.join(ROOT, 'src', 'content-extractor.js') });
    const extracted = await target.evaluate(() => window.ContentExtractor.extractArticle(document));
    await target.close();

    const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
    const logs = [];
    const external = [];
    panel.on('console', (msg) => {
      if (msg.text().startsWith('[copilot]')) logs.push(msg.text().slice('[copilot]'.length).trim());
    });
    panel.on('request', (req) => {
      if (!req.url().startsWith(baseUrl) && !req.url().startsWith('data:')) external.push(req.url());
    });
    await panel.addInitScript(({ extracted, url }) => {
      window.__writes = [];
      window.__failCopy = false;
      window.__failRead = false;
      window.__deny = false;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => { if (window.__failCopy) throw new DOMException('denied', 'NotAllowedError'); } }
      });
      for (const key of ['setItem', 'removeItem', 'clear']) {
        try { localStorage[key] = (...args) => { window.__writes.push(['localStorage', key, ...args]); }; } catch (_) {}
      }
      try { indexedDB.open = (...args) => { window.__writes.push(['indexedDB', ...args]); }; } catch (_) {}
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: {
          contains: async () => !window.__deny,
          request: async () => !window.__deny
        },
        tabs: { query: async () => [{ id: 9, title: extracted.title, url }] },
        scripting: {
          executeScript: async () => {
            if (window.__failRead) throw new Error('InjectionFailed with secret SHOULD_NOT_BE_READ_001');
            return [{ result: extracted }];
          }
        },
        storage: { local: { set: async (...a) => { window.__writes.push(['chrome.storage', ...a]); } } }
      };
    }, { extracted, url: `${baseUrl}/test-pages/01-noise-filter.html` });
    await panel.goto(`${baseUrl}/src/sidepanel.html`);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);
    await panel.locator('#copy-btn').click();
    await panel.evaluate(() => { window.__failCopy = true; });
    await panel.locator('#copy-btn').click();
    await panel.evaluate(() => { window.__failRead = true; });
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => !document.getElementById('error-block').hidden);
    await panel.evaluate(() => { window.__deny = true; });
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => document.getElementById('status').textContent.includes('未获得网站内容权限'));

    const allowed = new Set(['event', 'state', 'durationMs', 'chars', 'errorType']);
    assert.ok(logs.length >= 5, `应记录各事件脱敏日志，实际 ${logs.length} 条`);
    assert.ok(logs.some((l) => JSON.parse(l).state === 'PermissionDenied'), '应记录授权拒绝事件');
    assert.ok(logs.some((l) => {
      const rec = JSON.parse(l);
      return rec.event === 'Copy' && rec.state === 'Failed' &&
        rec.errorType === 'CopyFailed: NotAllowedError';
    }), `复制失败日志应记录与需求示例一致的脱敏错误类型，实际：${logs.join(' | ')}`);
    for (const line of logs) {
      const rec = JSON.parse(line);
      for (const key of Object.keys(rec)) assert.ok(allowed.has(key), `日志含未允许字段：${key}`);
      assert.ok(typeof rec.event === 'string' && typeof rec.state === 'string');
      assert.ok(typeof rec.durationMs === 'number');
      assert.ok(!/SHOULD_NOT_BE_READ_001|员工差旅报销管理办法|01-noise-filter|为规范出差费用报销|标题：|网址：/.test(line),
        `日志出现敏感原值：${line}`);
    }
    assert.deepEqual(external, [], '不得有对外网络请求');
    assert.deepEqual(await panel.evaluate(() => window.__writes), [], '不得写入任何存储');
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
