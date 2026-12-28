const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const PAGE = path.resolve(__dirname, '..', 'test-pages', '01-noise-filter.html');

test('jsdom 纯规则环境自检：能解析测试页标题与正文块', () => {
  const dom = new JSDOM(fs.readFileSync(PAGE, 'utf8'));
  const h1 = dom.window.document.querySelector('h1');
  const blocks = dom.window.document.querySelectorAll('article p, article li');
  assert.equal(h1.textContent.trim(), '员工差旅报销管理办法');
  assert.ok(blocks.length >= 3, '应能解析到正文块');
});
