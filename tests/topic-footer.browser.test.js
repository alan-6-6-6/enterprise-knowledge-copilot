const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');
const EXTRACTOR = path.join(ROOT, 'src', 'content-extractor.js');
const RULES = path.join(ROOT, 'src', 'summary-rules.js');
const ICP_H1 = '京ICP备05070218号-3 京公网安备 11010202001001号';
const FOOTER_H2 = '版权声明与网站支持IPv6';
const BODY_H1 = '差旅补贴与报销凭证管理规范';
const TITLE_CLEAN = '政务服务制度汇编与办理指引';

async function load(baseUrl, browser, query = '') {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  const external = [];
  page.on('request', (req) => {
    if (!req.url().startsWith(baseUrl)) external.push(req.url());
  });
  await page.goto(`${baseUrl}/test-pages/11-topic-footer.html${query}`);
  const before = await page.evaluate(() => document.body.innerHTML);
  await page.addScriptTag({ path: EXTRACTOR });
  await page.addScriptTag({ path: RULES });
  const result = await page.evaluate(() => {
    const art = window.ContentExtractor.extractArticle(document);
    return {
      title: art.title,
      headings: art.headings,
      topic: window.SummaryRules.buildTopic(art),
      selection: art.selection
    };
  });
  const after = await page.evaluate(() => document.body.innerHTML);
  await page.close();
  return { result, external, before, after };
}

test('AC-59 / AC-60：11 页真实 Chromium 不采用备案号 h1 与页脚标题，回退 <title> 去站点后缀', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { result, external, before, after } = await load(baseUrl, browser);
    assert.equal(before, after, '不得修改原网页 DOM');
    assert.deepEqual(external, [], '不得发起外部请求');
    assert.equal(result.title, '政务服务制度汇编与办理指引 | 中国政府网');
    assert.ok(result.headings.some((h) => h.tag === 'H1' && h.text === ICP_H1),
      '视觉页脚的备案号 h1 应被采集为元数据，供主题规则排除');
    assert.ok(!result.headings.some((h) => h.text === FOOTER_H2),
      '<footer> 内标题不进入主题候选');
    assert.equal(result.topic, TITLE_CLEAN);
    assert.ok(!result.topic.includes('ICP备') && !result.topic.includes('公网安备'));
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-61：11?with-h1=1 真实 Chromium 采用正文合格 h1，不回退 <title>', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const { result, external, before, after } = await load(baseUrl, browser, '?with-h1=1');
    assert.equal(before, after, '不得修改原网页 DOM');
    assert.deepEqual(external, [], '不得发起外部请求');
    assert.equal(result.headings[0].tag, 'H1');
    assert.equal(result.headings[0].text, BODY_H1);
    assert.ok(result.headings.some((h) => h.text === ICP_H1));
    assert.equal(result.topic, BODY_H1);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
