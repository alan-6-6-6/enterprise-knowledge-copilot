const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('AC-68 设置页纯结构：仅两项模式单选、默认本地、无密钥输入', () => {
  const html = read('src/options.html');
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  const radios = Array.from(doc.querySelectorAll('input[name="mode"]'));

  assert.deepEqual(radios.map((r) => r.value), ['local', 'enterprise']);
  assert.equal(doc.getElementById('mode-local').checked, true);
  assert.equal(doc.getElementById('mode-enterprise').checked, false);
  assert.match(html, /本地摘要（默认）/);
  assert.match(html, /企业后端/);
  assert.match(html, /内容会发给第三方模型服务商/);
  const hints = Array.from(doc.querySelectorAll('.option-hint')).map((el) => el.textContent.trim());
  assert.deepEqual(hints, ['内容不离开本机', '需先启动本机后端；确认后内容会发给第三方模型服务商']);
  assert.equal(doc.querySelectorAll('input[type="password"]').length, 0, '设置页不得填写密钥');
  assert.ok(!/api[_-]?key|密钥输入框|token/i.test(doc.body.textContent.replace(/不保存正文、摘要或密钥/g, '')));
});

test('AC-68 设置页脚本只读写 mode 字段，不联网不落盘正文', () => {
  const code = read('src/options.js');
  assert.match(code, /MODE_KEY = ['"]mode['"]/);
  assert.match(code, /chrome\.storage\.local\.get\(key/);
  assert.match(code, /chrome\.storage\.local\.set\(data/);
  assert.match(code, /storageSet\(\{ \[MODE_KEY\]: radio\.value \}/);
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(code));
  assert.ok(!/localStorage|sessionStorage|IndexedDB/.test(code));
});

test('AC-68 侧边栏设置入口与模式标签', () => {
  const html = read('src/sidepanel.html');
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  assert.ok(doc.getElementById('settings-btn'));
  assert.equal(doc.getElementById('settings-btn').textContent.trim(), '设置');
  assert.equal(doc.getElementById('mode-label').textContent.trim(), '本地摘要');
  assert.match(read('src/sidepanel.js'), /chrome\.runtime\.openOptionsPage\(\)/);
});
