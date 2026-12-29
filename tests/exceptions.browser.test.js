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

async function openPanel(browser, baseUrl, setup, arg) {
  const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
  const errors = [];
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.addInitScript(setup, arg);
  await panel.goto(`${baseUrl}/src/sidepanel.html`);
  return { panel, errors };
}

test('AC-4 / AC-5 / AC-40：不能读取页面与空正文页均有明确提示、加载态结束且复制禁用', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const empty = await extract(browser, baseUrl, '09-empty-body.html');

    // AC-4：chrome://extensions
    {
      const { panel, errors } = await openPanel(browser, baseUrl, (payload) => {
        window.chrome = {
          runtime: { id: 'test-extension' },
          permissions: { contains: async () => true, request: async () => true },
          tabs: { query: async () => [{ id: 1, title: 'Extensions', url: 'chrome://extensions/' }] },
          scripting: { executeScript: async () => [{ result: payload }] }
        };
      }, empty);
      await panel.locator('#read-btn').click();
      await panel.waitForFunction(() => !document.getElementById('message-block').hidden);
      assert.equal(await panel.locator('#message-title').textContent(), '当前页面不能读取');
      assert.equal(await panel.locator('#loading-block').isHidden(), true);
      assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
      assert.deepEqual(errors, [], '控制台无异常');
      await panel.close();
    }

    // AC-5：09-empty-body.html
    {
      const { panel } = await openPanel(browser, baseUrl, ({ empty, url }) => {
        window.chrome = {
          runtime: { id: 'test-extension' },
          permissions: { contains: async () => true, request: async () => true },
          tabs: { query: async () => [{ id: 2, title: empty.title, url }] },
          scripting: { executeScript: async () => [{ result: empty }] }
        };
      }, { empty, url: `${baseUrl}/test-pages/09-empty-body.html` });
      await panel.locator('#read-btn').click();
      await panel.waitForFunction(() => !document.getElementById('message-block').hidden);
      assert.equal(await panel.locator('#message-title').textContent(), '当前页面没有可读取的正文内容。');
      assert.equal(await panel.locator('#loading-block').isHidden(), true);
      assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
      await panel.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-10 / AC-11 / AC-40：拒绝授权显示固定提示，重试重新申请授权，全程复制禁用', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { panel } = await openPanel(browser, baseUrl, () => {
      window.__requests = 0;
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: {
          contains: async () => false,
          request: async () => { window.__requests++; return false; }
        },
        tabs: { query: async () => [{ id: 3, title: 'T', url: 'http://127.0.0.1:8000/test-pages/01-noise-filter.html' }] },
        scripting: { executeScript: async () => [{ result: { text: '' } }] }
      };
    });
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => window.__requests === 1);
    assert.equal(await panel.locator('#status').textContent(),
      '未获得网站内容权限，无法读取当前页面。再次点击『读取当前页面』可重新申请授权。');
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => window.__requests === 2);
    assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-6：连续快速点两次只保留最后一次请求的一份摘要', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const e01 = await extract(browser, baseUrl, '01-noise-filter.html');
    const e06 = await extract(browser, baseUrl, '06-empty-key-points.html');
    const { panel } = await openPanel(browser, baseUrl, ({ e01, e06 }) => {
      window.__execCount = 0;
      window.chrome = {
        runtime: { id: 'test-extension' },
        permissions: { contains: async () => true, request: async () => true },
        tabs: { query: async () => [{ id: 4, title: 'T', url: 'http://127.0.0.1:8000/test-pages/06-empty-key-points.html' }] },
        scripting: {
          executeScript: async () => {
            window.__execCount++;
            if (window.__execCount === 1) {
              await new Promise((r) => setTimeout(r, 300));
              return [{ result: e01 }];
            }
            return [{ result: e06 }];
          }
        }
      };
    }, { e01, e06 });
    await panel.locator('#read-btn').click();
    await panel.locator('#read-btn').click();
    await panel.waitForFunction(() => window.__execCount === 2);
    await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);
    await panel.waitForTimeout(400);
    assert.equal(await panel.locator('#topic-line').textContent(), '版本更新说明', '不得显示第一次请求的旧摘要');
    assert.equal(await panel.locator('#key-points li').count(), 0, '只保留最后一次请求的一份摘要');
    await panel.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-51 / AC-40：脚本出错与 5 秒超时结束加载、显示重试入口、复制禁用，重试成功', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const e01 = await extract(browser, baseUrl, '01-noise-filter.html');
    // 脚本出错 → 点击重试成功
    {
      const { panel } = await openPanel(browser, baseUrl, ({ e01 }) => {
        window.__fail = true;
        window.chrome = {
          runtime: { id: 'test-extension' },
          permissions: { contains: async () => true, request: async () => true },
          tabs: { query: async () => [{ id: 5, title: e01.title, url: 'http://127.0.0.1:8000/test-pages/01-noise-filter.html' }] },
          scripting: {
            executeScript: async () => {
              if (window.__fail) throw new Error('InjectionFailed');
              return [{ result: e01 }];
            }
          }
        };
      }, { e01 });
      await panel.locator('#read-btn').click();
      await panel.waitForFunction(() => !document.getElementById('error-block').hidden);
      assert.equal(await panel.locator('#error-block .state-title').textContent(), '读取失败，请重试。');
      assert.equal(await panel.locator('#loading-block').isHidden(), true);
      assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
      await panel.evaluate(() => { window.__fail = false; });
      await panel.locator('#retry-btn').click();
      await panel.waitForFunction(() => !document.getElementById('copy-btn').disabled);
      assert.equal(await panel.locator('#error-block').isHidden(), true);
      await panel.close();
    }
    // 5 秒超时
    {
      const { panel } = await openPanel(browser, baseUrl, () => {
        window.chrome = {
          runtime: { id: 'test-extension' },
          permissions: { contains: async () => true, request: async () => true },
          tabs: { query: async () => [{ id: 6, title: 'T', url: 'http://127.0.0.1:8000/test-pages/01-noise-filter.html' }] },
          scripting: { executeScript: () => new Promise(() => {}) }
        };
      });
      const started = Date.now();
      await panel.locator('#read-btn').click();
      assert.equal(await panel.locator('#loading-block').isVisible(), true);
      assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
      await panel.waitForFunction(() => !document.getElementById('error-block').hidden, null, { timeout: 7000 });
      const elapsed = Date.now() - started;
      assert.ok(elapsed >= 4500 && elapsed <= 7000, `应在约 5 秒后结束加载，实际 ${elapsed}ms`);
      assert.equal(await panel.locator('#error-block .state-title').textContent(), '读取失败，请重试。');
      assert.equal(await panel.locator('#loading-block').isHidden(), true);
      assert.equal(await panel.locator('#retry-btn').isVisible(), true);
      assert.equal(await panel.locator('#copy-btn').isDisabled(), true);
      await panel.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
