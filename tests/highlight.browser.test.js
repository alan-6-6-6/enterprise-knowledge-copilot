const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

const ROOT = path.resolve(__dirname, '..');

test('AC-30 / AC-53 / AC-54：真实 Chromium 三栏约束句均显示红框 +「重点」徽标', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [name, expected] of [
      ['01-noise-filter.html', { 'key-points': 1, numbers: 0, 'next-steps': 0 }],
      ['07-cross-section-highlight.html', { 'key-points': 3, numbers: 1, 'next-steps': 2 }],
      ['08-prohibition-first.html', { 'key-points': 1, numbers: 0, 'next-steps': 1 }]
    ]) {
      const target = await browser.newPage();
      await target.goto(`${baseUrl}/test-pages/${name}`);
      await target.addScriptTag({ path: path.join(ROOT, 'src', 'content-extractor.js') });
      const extracted = await target.evaluate(() => window.ContentExtractor.extractArticle(document));
      await target.close();

      const panel = await browser.newPage({ viewport: { width: 360, height: 780 } });
      await panel.addInitScript((payload) => {
        window.chrome = {
          runtime: { id: 'test-extension' },
          permissions: { contains: async () => true, request: async () => true },
          tabs: { query: async () => [{ id: 1, title: payload.title, url: payload.url }] },
          scripting: { executeScript: async () => [{ result: payload }] }
        };
      }, { ...extracted, url: `${baseUrl}/test-pages/${name}` });
      await panel.goto(`${baseUrl}/src/sidepanel.html`);
      await panel.locator('#read-btn').click();
      await panel.waitForFunction(() => document.getElementById('next-steps').textContent.length > 0 ||
        document.getElementById('next-steps-extra').textContent.length > 0);

      for (const [section, count] of Object.entries(expected)) {
        const constrained = panel.locator(`#${section} li.constraint`);
        assert.equal(await constrained.count(), count, `${name} #${section} 高亮条数`);
        for (let i = 0; i < count; i++) {
          const li = constrained.nth(i);
          const text = await li.innerText();
          assert.ok(text.startsWith('重点'), `${name} #${section} 缺少「重点」徽标`);
          assert.ok(!/重点/.test(text.slice(2)), '徽标只出现一次');
          const style = await li.evaluate((el) => {
            const s = getComputedStyle(el);
            const badge = el.querySelector('.badge');
            const bs = badge ? getComputedStyle(badge) : null;
            return {
              bg: s.backgroundColor, borderLeft: s.borderLeftColor, color: s.color,
              weight: s.fontWeight,
              badgeBg: bs && bs.backgroundColor, badgeColor: bs && bs.color
            };
          });
          assert.equal(style.bg, 'rgb(254, 242, 242)', `${name} 红框底色`);
          assert.equal(style.borderLeft, 'rgb(220, 38, 38)', `${name} 红框左边框`);
          assert.equal(style.color, 'rgb(153, 27, 27)', `${name} 约束文字色`);
          assert.equal(style.weight, '600', `${name} 约束文字加粗`);
          assert.equal(style.badgeBg, 'rgb(220, 38, 38)', `${name} 徽标底色`);
          assert.equal(style.badgeColor, 'rgb(255, 255, 255)', `${name} 徽标白字`);
        }
      }
      if (name.startsWith('08')) {
        assert.equal((await panel.locator('#key-points li.constraint').first().innerText()).includes('不得使用大额现金垫付，禁止拆分报销单。'), true);
        assert.equal((await panel.locator('#next-steps li.constraint').first().innerText()).includes('不得使用大额现金垫付，禁止拆分报销单。'), true);
      }
      await panel.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
