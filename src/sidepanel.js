(function () {
  const IS_EXTENSION = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id &&
    chrome.permissions && chrome.tabs && chrome.scripting;
  const statusEl = document.getElementById('status');
  const footMeta = document.getElementById('foot-meta');
  const readBtn = document.getElementById('read-btn');
  const copyBtn = document.getElementById('copy-btn');
  let statusTimer = null;
  let currentCopy = null;
  let source = null;
  let stale = false;
  let requestId = 0;
  let activeTabId = null;

  function showStatus(text, sticky) {
    if (statusTimer) clearTimeout(statusTimer);
    statusEl.textContent = text;
    if (!sticky) statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 2500);
  }

  function renderList(listId, extraId, items, extraText, prefixLines) {
    const ul = document.getElementById(listId);
    ul.replaceChildren();
    for (const line of prefixLines || []) {
      const li = document.createElement('li');
      li.appendChild(document.createTextNode(line));
      ul.appendChild(li);
    }
    for (const item of items) {
      const li = document.createElement('li');
      if (item.constraint) {
        li.className = 'constraint';
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = '重点';
        li.appendChild(badge);
      }
      li.appendChild(document.createTextNode(item.text));
      ul.appendChild(li);
    }
    document.getElementById(extraId).textContent = extraText || '';
  }

  if (!IS_EXTENSION) {
    // 独立打开的 HTML 预览：仍按 C 版定样渲染假数据骨架
    const summary = window.DEMO_SUMMARY;
    document.getElementById('source-time').textContent = summary.source.time;
    document.getElementById('source-title').textContent = summary.source.title;
    document.getElementById('source-url').textContent = summary.source.url;
    document.getElementById('topic-line').textContent = summary.topic;
    renderList('key-points', 'key-points-extra', summary.keyPoints, summary.keyPointsExtra);
    renderList('numbers', 'numbers-extra', summary.numbers, summary.numbersExtra);
    renderList('next-steps', 'next-steps-extra', summary.nextSteps, summary.nextStepsExtra);

    readBtn.addEventListener('click', () => {
      showStatus('演示模式：当前展示假数据骨架，暂未接入真实页面读取。', true);
    });

    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.buildDemoCopyText(summary));
        showStatus('已复制到剪贴板', false);
      } catch (err) {
        showStatus('复制失败，请手动选中摘要复制', true);
      }
    });
    return;
  }

  // 扩展环境：真实读取链路，摘要规则尚未接入前先展示当前页标题、网址与正文
  function setSummaryVisible(visible) {
    document.querySelectorAll('.topic-card, .summary-card').forEach((el) => {
      el.hidden = !visible;
    });
  }

  function setRawText(text) {
    document.getElementById('raw-card').hidden = false;
    document.getElementById('raw-text').textContent = text;
  }

  // 四部分固定规则齐备，按 C 版顺序渲染；复制文本与屏幕内容同源
  function renderSummary(page) {
    const rules = window.SummaryRules;
    const key = rules.buildKeyPoints(page);
    const nums = rules.buildNumbers(page);
    const next = rules.buildNextSteps(page.text);
    const topic = rules.buildTopic(page);
    document.getElementById('topic-line').textContent = topic;
    renderList('key-points', 'key-points-extra', key.items, key.extra);
    renderList('numbers', 'numbers-extra', nums.items, nums.extra, nums.meta);
    renderList('next-steps', 'next-steps-extra', next.items, next.extra);
    setSummaryVisible(true);
    document.getElementById('raw-card').hidden = true;
    currentCopy = rules.buildCopyText(page, { topic, key, nums, next });
  }

  function setSource(source) {
    document.getElementById('source-time').textContent = source.readAt || '';
    document.getElementById('source-title').textContent = source.title || '';
    document.getElementById('source-url').textContent = source.url || '';
  }

  function setCopyEnabled(enabled, meta) {
    copyBtn.disabled = !enabled;
    footMeta.textContent = meta;
    copyBtn.className = enabled ? 'btn on' : 'btn off';
  }

  function setDim(dimmed) {
    document.querySelectorAll('#source-card, .topic-card, .summary-card, #raw-card')
      .forEach((el) => el.classList.toggle('dim', dimmed));
  }

  function setStale(isStale) {
    stale = isStale;
    const banner = document.getElementById('stale-banner');
    banner.hidden = !isStale;
    if (isStale && source) {
      document.getElementById('stale-text').textContent =
        `下方摘要仍属于《${source.title}》（${source.url}），点击『读取当前页面』更新`;
    }
    setDim(isStale);
    if (isStale) setCopyEnabled(false, '旧摘要 · 复制不可用');
    else if (currentCopy) setCopyEnabled(true, '摘要已生成 · 可点击复制');
  }

  function isSameSource(tab) {
    return Boolean(source && tab && source.tabId === tab.id && source.url === tab.url);
  }

  async function syncCurrentTab() {
    if (!source || !chrome.tabs || !chrome.tabs.query) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    activeTabId = tab.id;
    setStale(!isSameSource(tab));
  }

  if (chrome.tabs && chrome.tabs.onActivated && chrome.tabs.onUpdated) {
    chrome.tabs.onActivated.addListener(() => { syncCurrentTab(); });
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo && changeInfo.url && source && tabId === activeTabId) {
        syncCurrentTab();
      }
    });
  }

  setSummaryVisible(false);
  setSource({ title: '尚未读取页面', url: '', readAt: '' });
  setRawText('点击「读取当前页面」读取当前标签页的标题、网址与正文。');
  setCopyEnabled(false, '尚未生成摘要 · 复制不可用');

  // 权限申请直接在按钮 click 事件里发起，不经 service worker 转发
  readBtn.addEventListener('click', async () => {
    const myId = ++requestId;
    currentCopy = null;
    stale = false;
    document.getElementById('stale-banner').hidden = true;
    setDim(false);
    setSummaryVisible(false);
    document.getElementById('raw-card').hidden = true;
    showStatus('正在读取当前页面…', true);
    setCopyEnabled(false, '读取中…');
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      const requestedTabId = active && active.id;
      activeTabId = requestedTabId;
      const granted = await window.PageReader.ensureHostPermission();
      if (!granted) {
        showStatus('未获得网站内容权限，无法读取当前页面。再次点击『读取当前页面』可重新申请授权。', true);
        setCopyEnabled(false, '未获得权限 · 复制不可用');
        return;
      }
      const page = await window.PageReader.readCurrentTab();
      if (myId !== requestId) return;
      if (!page.text || !page.text.trim()) {
        setSummaryVisible(false);
        document.getElementById('raw-card').hidden = false;
        setSource(page);
        setRawText('当前页面没有可读取的正文内容。');
        showStatus('', false);
        setCopyEnabled(false, '空内容 · 复制不可用');
        return;
      }
      if (requestedTabId !== undefined && activeTabId !== undefined && requestedTabId !== activeTabId) {
        // 加载中已切换标签页：不把旧请求结果冒充当前页摘要
        setStale(true);
        return;
      }
      source = { tabId: requestedTabId, url: page.url, title: page.title, readAt: page.readAt };
      setSource(page);
      renderSummary(page);
      setStale(false);
      showStatus('', false);
      setCopyEnabled(true, '摘要已生成 · 可点击复制');
    } catch (err) {
      const message = err && err.code === 'UNREADABLE_PAGE'
        ? '当前页面不能读取'
        : '读取失败，请重试。';
      showStatus(message, true);
      setCopyEnabled(false, '读取失败 · 复制不可用');
    }
  });

  copyBtn.addEventListener('click', async () => {
    if (!currentCopy) {
      showStatus('摘要尚未生成，暂不可复制。', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(currentCopy);
      showStatus('已复制到剪贴板', false);
    } catch (err) {
      showStatus('复制失败，请手动选中摘要复制', true);
    }
  });
})();
