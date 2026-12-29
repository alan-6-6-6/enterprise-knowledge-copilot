const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'src', 'sidepanel.html'), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'));
const DEMO = fs.readFileSync(path.join(ROOT, 'src', 'demo-summary.js'), 'utf8');

test('MV3 清单声明侧边栏入口与改良版 C 权限', () => {
  assert.equal(MANIFEST.manifest_version, 3);
  assert.equal(MANIFEST.side_panel.default_path, 'sidepanel.html');
  assert.ok(MANIFEST.action, '应声明 action 以便点击图标打开侧边栏');
  assert.deepEqual(MANIFEST.permissions, ['sidePanel', 'scripting', 'storage']);
  assert.deepEqual(MANIFEST.optional_host_permissions, ['<all_urls>']);
  assert.equal(MANIFEST.options_ui.page, 'options.html');
  assert.equal(MANIFEST.options_ui.open_in_tab, true);
});

test('骨架纯结构：读取按钮、四部分顺序、来源卡片与复制按钮文案', () => {
  const dom = new JSDOM(HTML);
  const doc = dom.window.document;
  const text = doc.body.textContent;

  assert.match(text, /读取当前页面/);
  assert.match(text, /读取来源/);

  const titles = Array.from(doc.querySelectorAll('.sec-title')).map((el) => el.textContent.trim());
  assert.deepEqual(titles, ['关键要点', '数字与时间', '下一步']);
  assert.match(text, /页面主题/);
  assert.ok(text.indexOf('页面主题') < text.indexOf('关键要点'), '页面主题应在关键要点之前');

  const copyBtn = doc.querySelector('#copy-btn');
  assert.ok(copyBtn, '应有复制按钮');
  assert.equal(copyBtn.textContent.trim(), '复制摘要');
  assert.ok(!copyBtn.textContent.includes('✓'), '复制按钮文案不含 ✓');
});

test('假数据不含真实读取、联网或存储代码', () => {
  assert.ok(!/fetch\(|XMLHttpRequest|chrome\.storage|localStorage|IndexedDB/.test(DEMO));
});
