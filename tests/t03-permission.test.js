const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createExtensionDom(overrides = {}) {
  const html = read('src/sidepanel.html');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'chrome-extension://test/sidepanel.html' });
  const calls = [];
  let granted = false;
  const chrome = {
    runtime: { id: 'test-extension' },
    permissions: {
      contains: async (q) => {
        calls.push(['contains', q]);
        return overrides.granted !== undefined ? overrides.granted : granted;
      },
      request: async (q) => {
        calls.push(['request', q]);
        granted = true;
        return overrides.requestResult !== undefined ? overrides.requestResult : true;
      }
    },
    tabs: {
      query: async (q) => {
        calls.push(['tabs.query', q]);
        return typeof overrides.tabsResult === 'function' ? overrides.tabsResult()
          : (overrides.tabsResult || [{ id: 7, title: '员工差旅报销管理办法 - 制度库', url: 'http://127.0.0.1:8000/test-pages/01-noise-filter.html' }]);
      }
    },
    scripting: {
      executeScript: async (arg) => {
        calls.push(['scripting.executeScript', arg]);
        return overrides.executeScriptResult || [{ result: { text: '员工差旅报销管理办法\n为规范出差费用报销...' } }];
      }
    }
  };
  dom.window.chrome = chrome;
  dom.window.eval(read('src/summary-rules.js'));
  dom.window.eval(read('src/page-reader.js'));
  dom.window.eval(read('src/sidepanel.js'));
  return { dom, calls };
}

test('改良版 C 权限：安装时不请求 host，点击时才由侧边栏直接申请', () => {
  const manifest = JSON.parse(read('src/manifest.json'));
  assert.deepEqual(manifest.permissions, ['sidePanel', 'scripting', 'storage']);
  assert.deepEqual(manifest.optional_host_permissions, ['<all_urls>']);
  assert.ok(!manifest.permissions.includes('<all_urls>'));
  assert.equal(manifest.options_ui.page, 'options.html');

  const sw = read('src/service-worker.js');
  assert.ok(!/permissions\.request|permissions\.contains/.test(sw), 'service worker 不得转发权限申请');

  const sidepanel = read('src/sidepanel.js');
  assert.match(sidepanel, /read-btn[\s\S]*addEventListener\(['"]click['"]/);
  assert.ok(/ensureHostPermission|permissions\.request/.test(sidepanel), '侧边栏点击事件应直接发起权限申请');
});

test('首次点击：contains=false → request 一次 → 读取当前标签页标题、网址与正文', async () => {
  const { dom, calls } = createExtensionDom();
  const { document } = dom.window;
  assert.equal(calls.length, 0, '静置时不得注入脚本或申请权限');

  document.getElementById('read-btn').click();
  await new Promise((r) => setTimeout(r, 30));

  const names = calls.map((c) => c[0]);
  assert.deepEqual(names, ['tabs.query', 'contains', 'request', 'tabs.query', 'scripting.executeScript']);
  assert.equal(calls[0][1].active, true);
  assert.equal(calls[0][1].currentWindow, true);
  assert.deepEqual(Array.from(calls[1][1].origins), ['<all_urls>']);
  assert.deepEqual(Array.from(calls[2][1].origins), ['<all_urls>']);
  assert.equal(calls[3][1].active, true);
  assert.equal(calls[3][1].currentWindow, true);
  assert.equal(calls[4][1].target.tabId, 7);
  assert.equal(typeof calls[4][1].func, 'function');

  assert.equal(document.getElementById('source-title').textContent, '员工差旅报销管理办法 - 制度库');
  assert.match(document.getElementById('source-url').textContent, /01-noise-filter\.html/);
  assert.equal(document.getElementById('topic-line').textContent, '员工差旅报销管理办法');
  assert.equal(document.getElementById('raw-card').hidden, true);
  assert.equal(document.getElementById('next-steps-extra').textContent, '原文未写明具体下一步，请查看页面原文确认。');
  assert.ok(document.getElementById('source-time').textContent.length > 0);
  dom.window.close();
});

test('已授权后再点击：contains=true，不再 request，直接读当前标签页', async () => {
  const { dom, calls } = createExtensionDom({ granted: true });
  const { document } = dom.window;
  document.getElementById('read-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls.map((c) => c[0]), ['tabs.query', 'contains', 'tabs.query', 'scripting.executeScript']);
  assert.ok(!calls.some((c) => c[0] === 'request'));
  dom.window.close();
});

test('拒绝授权：不读取页面，显示可重试提示', async () => {
  const { dom, calls } = createExtensionDom({ granted: false, requestResult: false });
  const { document } = dom.window;
  document.getElementById('read-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls.map((c) => c[0]), ['tabs.query', 'contains', 'request']);
  assert.match(document.getElementById('status').textContent, /未获得网站内容权限/);
  assert.ok(!calls.some((c) => c[0] === 'scripting.executeScript'));
  dom.window.close();
});

test('换标签页再点：读到新标签页标题与网址（AC-3 / AC-13）', async () => {
  const tabs = [
    { id: 7, title: '员工差旅报销管理办法 - 制度库', url: 'http://127.0.0.1:8000/test-pages/01-noise-filter.html' },
    { id: 8, title: '帮助中心 - 三期公告合辑', url: 'http://127.0.0.1:8000/test-pages/02-multiple-articles.html' }
  ];
  let current = 0;
  const { dom, calls } = createExtensionDom({ granted: true, tabsResult: () => [tabs[current]] });
  const { document } = dom.window;
  document.getElementById('read-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(document.getElementById('source-title').textContent, tabs[0].title);
  assert.equal(document.getElementById('source-url').textContent, tabs[0].url);

  current = 1;
  document.getElementById('read-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(document.getElementById('source-title').textContent, tabs[1].title);
  assert.equal(document.getElementById('source-url').textContent, tabs[1].url);
  assert.deepEqual(calls.filter((c) => c[0] === 'scripting.executeScript').map((c) => c[1].target.tabId), [7, 8]);
  dom.window.close();
});

test('注入失败：显示读取失败，不误报为空页', async () => {
  const { dom } = createExtensionDom({ granted: true, executeScriptResult: [{ error: 'Cannot access contents of the page' }] });
  const { document } = dom.window;
  document.getElementById('read-btn').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.match(document.getElementById('status').textContent, /读取失败，请重试/);
  assert.equal(document.getElementById('raw-text').textContent, '点击「读取当前页面」读取当前标签页的标题、网址与正文。');
  dom.window.close();
});

test('不联网、不落盘正文：读取脚本无任何存储调用，侧边栏仅读模式选择，企业后端模式仅连接本机后端', () => {
  const reader = read('src/page-reader.js');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(reader), 'page-reader.js 不得联网');
  assert.ok(!/localStorage|sessionStorage|IndexedDB/.test(reader), 'page-reader.js 不得落盘');
  assert.ok(!/chrome\.storage/.test(reader), 'page-reader.js 不得调用存储');

  const sidepanel = read('src/sidepanel.js');
  assert.match(sidepanel, /chrome\.storage\.local\.get\(['"]mode['"]/);
  assert.ok(!/chrome\.storage\.local\.set/.test(sidepanel), '侧边栏只读模式，不写存储');
  assert.ok(!/localStorage|sessionStorage|IndexedDB/.test(sidepanel), '侧边栏不得落盘');
  // 第 2 轮企业后端模式：仅一处向本机后端的请求，不直连任何第三方
  const fetches = sidepanel.match(/fetch\([^)]*\)/g) || [];
  assert.equal(fetches.length, 1);
  assert.match(fetches[0], /AI_BACKEND_URL/);
  assert.match(sidepanel, /AI_BACKEND_URL = ['"]http:\/\/127\.0\.0\.1:8787\/api\/summarize['"]/);
  assert.ok(!/XMLHttpRequest|WebSocket|sendBeacon/.test(sidepanel));
});
