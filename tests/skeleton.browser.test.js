const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('./helpers/http-server');

test('C 版骨架（360px / 320px）：来源卡片、四部分、约束高亮与底部固定栏', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 780 } });
      const externalRequests = [];
      page.on('request', (req) => {
        if (!req.url().startsWith(baseUrl)) externalRequests.push(req.url());
      });
      await page.goto(`${baseUrl}/src/sidepanel.html`);

      assert.equal(await page.locator('#read-btn').textContent(), '读取当前页面');
      assert.equal(await page.locator('#copy-btn').textContent(), '复制摘要');
      assert.match(await page.locator('#source-card').textContent(), /读取来源/);
      assert.match(await page.locator('#source-card').textContent(), /员工差旅报销管理办法 - 制度库/);

      const order = await page.locator('.topic-label, .sec-title').evaluateAll((els) =>
        els.map((el) => el.textContent.trim()));
      assert.deepEqual(order, ['页面主题', '关键要点', '数字与时间', '下一步']);

      const firstKeyPoint = page.locator('#key-points li').first();
      assert.match(await firstKeyPoint.textContent(), /不得使用大额现金垫付，禁止拆分报销单。/);
      assert.equal(await firstKeyPoint.locator('.badge').textContent(), '重点');
      const borderColor = await firstKeyPoint.evaluate((el) => getComputedStyle(el).borderLeftColor);
      assert.equal(borderColor, 'rgb(220, 38, 38)');

      assert.match(await page.locator('#key-points-extra').textContent(), /另有 3 条要点，请查看原文/);
      assert.match(await page.locator('#numbers').textContent(), /每日 120 元/);
      assert.match(await page.locator('#numbers-extra').textContent(), /另有 1 条相关要求，请查看原文/);
      assert.match(await page.locator('#next-steps').textContent(), /无需提交纸质发票/);

      // 底部留白：滚动到底后最后一张卡片不被固定复制栏遮挡
      const layout = await page.evaluate(() => {
        const scroll = document.querySelector('.scroll');
        const foot = document.querySelector('.foot');
        scroll.scrollTop = scroll.scrollHeight;
        const cards = scroll.querySelectorAll('.card');
        const last = cards[cards.length - 1].getBoundingClientRect();
        return { lastBottom: last.bottom, footTop: foot.getBoundingClientRect().top };
      });
      assert.ok(layout.lastBottom <= layout.footTop + 1, `内容被复制栏遮挡：${JSON.stringify(layout)}`);

      assert.deepEqual(externalRequests, [], '骨架演示不得发起外部网络请求');
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('C 版骨架交互：读取按钮为演示提示，复制按钮给出成功提示', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 360, height: 780 },
      permissions: ['clipboard-write']
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/src/sidepanel.html`);

    await page.locator('#read-btn').click();
    assert.match(await page.locator('#status').textContent(), /演示模式/);

    assert.equal(await page.locator('#copy-btn').isDisabled(), false);
    await page.locator('#copy-btn').click();
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('已复制到剪贴板'));
    assert.ok(!(await page.locator('#copy-btn').textContent()).includes('✓'));
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('C 版五态在 360px / 320px 下均无横向溢出', async () => {
  const { server, baseUrl } = await startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 780 } });
      await page.goto(`${baseUrl}/src/sidepanel.html`);
      for (const state of ['normal', 'loading', 'error', 'empty', 'stale']) {
        const layout = await page.evaluate((state) => {
          for (const id of ['loading-block', 'error-block', 'message-block', 'stale-banner']) {
            document.getElementById(id).hidden = true;
          }
          if (state === 'loading') document.getElementById('loading-block').hidden = false;
          if (state === 'error') document.getElementById('error-block').hidden = false;
          if (state === 'empty') {
            document.getElementById('message-title').textContent = '当前页面没有可读取的正文内容。';
            document.getElementById('message-block').hidden = false;
          }
          if (state === 'stale') {
            document.getElementById('stale-text').textContent =
              '下方摘要仍属于《员工差旅报销管理办法 - 制度库》（http://127.0.0.1:8000/test-pages/01-noise-filter.html），点击『读取当前页面』更新';
            document.getElementById('stale-banner').hidden = false;
          }
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth
          };
        }, state);
        assert.ok(layout.scrollWidth <= layout.clientWidth,
          `${width}px ${state} 态出现横向溢出：${JSON.stringify(layout)}`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
