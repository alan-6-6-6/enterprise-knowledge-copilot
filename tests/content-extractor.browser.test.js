const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');
const EXTRACTOR_PATH = path.join(ROOT, 'src', 'content-extractor.js');
const PAGES = [
  '01-noise-filter.html', '02-multiple-articles.html', '03-fallback-threshold.html',
  '04-word-boundary.html', '05-numbers.html', '06-empty-key-points.html',
  '07-cross-section-highlight.html', '08-prohibition-first.html', '09-empty-body.html',
  '10-rule-refinements.html', '11-topic-footer.html'
];

test('AC-7 真实 Chromium：01～11 正文提取均不读密码框、表单输入值、SHOULD_NOT_BE_READ_* 与 HIDDEN_TEXT_*', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const name of PAGES) {
      const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
      const external = [];
      page.on('request', (req) => {
        if (!req.url().startsWith(baseUrl)) external.push(req.url());
      });
      await page.goto(`${baseUrl}/test-pages/${name}`);
      // 07/08 静态测试页本身没有敏感标记，注入统一哨兵确保 01～09 每页都实证 AC-7
      const tag = name.replace(/[^A-Za-z0-9]/g, '_');
      await page.evaluate((t) => {
        const box = document.createElement('div');
        box.innerHTML = `<input type="password" value="SHOULD_NOT_BE_READ_SENTINEL_${t}">` +
          `<input type="text" value="FORM_VALUE_SENTINEL_${t}">` +
          `<div style="display:none">HIDDEN_TEXT_SHOULD_NOT_BE_READ_SENTINEL_${t}</div>`;
        document.body.appendChild(box);
      }, tag);
      const before = await page.evaluate(() => document.body.innerHTML);
      // 从每个测试页实际 DOM 收集敏感标记与表单控件值
      const secrets = await page.evaluate(() => {
        const distinct = new Set();
        const fieldOnlyValues = new Set();
        const naturalValues = new Set();
        const html = document.documentElement.outerHTML;
        for (const m of html.matchAll(/SHOULD_NOT_BE_READ_[A-Z0-9_]+|HIDDEN_TEXT_[A-Z0-9_]+|FORM_VALUE_SENTINEL_[A-Z0-9_]+/g)) {
          distinct.add(m[0]);
        }
        const bodyText = document.body.innerText;
        for (const el of document.querySelectorAll('input, textarea, select')) {
          const values = [el.getAttribute('value'), el.value, el.textContent];
          for (const v of values) {
            if (!v || !v.trim()) continue;
            const s = v.trim();
            // 区分「仅表单持有的值」与「正文自然共现的短词」（如 01 搜索框的「差旅」）
            if (el.type === 'password' || !bodyText.includes(s)) fieldOnlyValues.add(s);
            else naturalValues.add(s);
          }
          for (const attr of ['placeholder', 'aria-label']) {
            const v = el.getAttribute(attr);
            if (v && v.trim()) distinct.add(v.trim());
          }
        }
        return { distinct: [...distinct], fieldOnlyValues: [...fieldOnlyValues], naturalValues: [...naturalValues] };
      });
      await page.addScriptTag({ path: EXTRACTOR_PATH });
      const result = await page.evaluate(() => window.ContentExtractor.extractArticle(document));
      const after = await page.evaluate(() => document.body.innerHTML);

      assert.equal(before, after, `${name} 不得修改原网页 DOM`);
      assert.deepEqual(external, [], `${name} 不得发起外部请求`);
      assert.ok(!/[<>]/.test(result.text), `${name} 正文应为纯文字`);
      for (const secret of secrets.distinct) {
        assert.ok(!result.text.includes(secret), `${name} 不得读取：${secret}`);
      }
      for (const value of secrets.fieldOnlyValues) {
        assert.ok(!result.text.includes(value), `${name} 不得读取表单专有值：${value}`);
      }
      const lines = result.text.split('\n').map((l) => l.trim());
      for (const value of secrets.naturalValues) {
        assert.ok(!lines.includes(value), `${name} 不得把表单值作为正文行读取：${value}`);
      }
      assert.ok(!/SHOULD_NOT_BE_READ_|HIDDEN_TEXT_/.test(result.text), `${name} 读到密码框或隐藏文字`);
      assert.ok(!result.text.includes('版权所有'), `${name} 读到页脚`);
      assert.equal(result.title, await page.title());
      assert.ok(result.reason.length > 0, `${name} 应记录提取理由`);
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-2 / AC-22 / AC-23 / AC-21：01 保留标题、发布日期、适用范围句，排除全部噪音', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/test-pages/01-noise-filter.html`);
    await page.addScriptTag({ path: EXTRACTOR_PATH });
    const r = await page.evaluate(() => window.ContentExtractor.extractArticle(document));
    assert.equal(r.title, '员工差旅报销管理办法 - 制度库');
    assert.equal(r.selection, 'main');
    assert.match(r.text, /员工差旅报销管理办法/);
    assert.match(r.text, /发布日期：2026-11-02/);
    assert.match(r.text, /生效日期：2026-12-01/);
    assert.match(r.text, /本制度适用于全体正式员工，外包人员参照执行。/);
    for (const noise of ['首页', '制度库', '帮助中心', '相关制度', '考勤与休假规定',
      '首页 / 制度库 / 财务制度 / 差旅报销', '分享到', '版权所有']) {
      assert.ok(!r.text.includes(noise), `不应包含噪音：${noise}`);
    }
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-24：02 三个 article 标题与标记按 DOM 顺序各出现一次，无噪音', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/test-pages/02-multiple-articles.html`);
    await page.addScriptTag({ path: EXTRACTOR_PATH });
    const r = await page.evaluate(() => window.ContentExtractor.extractArticle(document));
    const keys = ['公告一：2026 年一季度系统维护', 'ARTICLE-ONE-2026-01',
      '公告二：2026 年二季度权限调整', 'ARTICLE-TWO-2026-06',
      '公告三：2026 年四季度归档规则', 'ARTICLE-THREE-2026-12'];
    let last = -1;
    for (const k of keys) {
      const idx = r.text.indexOf(k);
      assert.ok(idx > last, `${k} 缺失或顺序错误`);
      assert.equal(r.text.split(k).length - 1, 1, `${k} 应恰好出现一次`);
      last = idx;
    }
    assert.ok(!r.text.includes('侧栏推荐'));
    assert.ok(!r.text.includes('客服电话'));
    assert.ok(!r.text.includes('首页 / 帮助中心 / 公告'));
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-25：03 语义区不足 120 字触发回退全页，保留真实正文并排除噪音', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/test-pages/03-fallback-threshold.html`);
    await page.addScriptTag({ path: EXTRACTOR_PATH });
    const r = await page.evaluate(() => window.ContentExtractor.extractArticle(document));
    assert.equal(r.selection, 'fallback');
    assert.match(r.reason, /120/);
    assert.match(r.text, /2026 年春节假期值班安排/);
    assert.match(r.text, /2026-02-15 至 2026-02-23/);
    assert.match(r.text, /8100/);
    assert.ok(!r.text.includes('热门问题'));
    assert.ok(!r.text.includes('版权所有'));
    assert.ok(!r.text.includes('首页 / 帮助中心 / 行政服务'));
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('真实 Chromium：计算样式隐藏、未展开 details 与噪声节点均排除', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/test-pages/04-word-boundary.html`);
    await page.evaluate(() => {
      const extra = document.createElement('div');
      extra.innerHTML = '<span style="visibility:hidden">VISIBILITY_HIDDEN_MARK</span>' +
        '<span style="opacity:0">OPACITY_ZERO_MARK</span>' +
        '<span aria-hidden="true">ARIA_HIDDEN_MARK</span>' +
        '<div hidden>HIDDEN_ATTR_MARK</div>' +
        '<details><summary>折叠标题</summary><p>DETAILS_CLOSED_MARK</p></details>' +
        '<input type="password" value="PASSWORD_MARK">' +
        '<textarea>TEXTAREA_MARK</textarea>';
      document.querySelector('main').appendChild(extra);
    });
    await page.addScriptTag({ path: EXTRACTOR_PATH });
    const result = await page.evaluate(() => window.ContentExtractor.extractArticle(document));
    for (const mark of ['VISIBILITY_HIDDEN_MARK', 'OPACITY_ZERO_MARK', 'ARIA_HIDDEN_MARK',
      'HIDDEN_ATTR_MARK', 'DETAILS_CLOSED_MARK', 'PASSWORD_MARK', 'TEXTAREA_MARK', '侧栏：术语索引']) {
      assert.ok(!result.text.includes(mark), `不应包含 ${mark}`);
    }
    assert.match(result.text, /权限组与字段映射术语说明/);
    await page.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('真实 Chromium：精确 token 白名单不误删 has-sidebar / with-footer，站点级 header 排除', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><title>T</title></head><body>
      <header><nav>站点导航</nav><input type="search" value="关键字"></header>
      <div class="layout has-sidebar with-footer" id="wrap">
        <div class="sidebar">SIDEBAR_NOISE</div>
        <div class="nav-extra">KEPT_BY_EXACT_TOKEN</div>
        <main><article><header><h1>制度标题</h1><p>发布日期：2026-01-01</p></header>
          <p>这是一段足够长的正文说明文字，用来保证语义正文区超过一百二十个可见非空白字符的阈值，从而不会触发回退全页，确保文章标题与发布日期保留。</p>
        </article></main>
      </div>
      <div class="site-footer">FOOTER_NOISE</div>
      <div style="display:none">HIDDEN_NOISE</div>
    </body></html>`);
    await page.addScriptTag({ path: EXTRACTOR_PATH });
    const r = await page.evaluate(() => window.ContentExtractor.extractArticle(document));
    assert.match(r.text, /KEPT_BY_EXACT_TOKEN/);
    assert.match(r.text, /制度标题/);
    assert.match(r.text, /发布日期：2026-01-01/);
    assert.ok(!r.text.includes('SIDEBAR_NOISE'));
    assert.ok(!r.text.includes('FOOTER_NOISE'));
    assert.ok(!r.text.includes('HIDDEN_NOISE'));
    assert.ok(!r.text.includes('站点导航'));
    assert.ok(!r.text.includes('关键字'));
    await page.close();
  } finally {
    await browser.close();
  }
});
