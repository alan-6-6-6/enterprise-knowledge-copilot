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
  const READ_TIMEOUT_MS = 5000;
  const AI_BACKEND_URL = 'http://127.0.0.1:8787/api/summarize';
  const MODE_LABELS = { local: '本地摘要', enterprise: '企业后端' };
  const aiBar = document.getElementById('ai-bar');
  const aiBtn = document.getElementById('ai-btn');
  const aiBarHint = document.getElementById('ai-bar-hint');
  const aiCard = document.getElementById('ai-card');
  const aiText = document.getElementById('ai-text');
  const confirmOverlay = document.getElementById('confirm-overlay');
  const previewTitle = document.getElementById('preview-title');
  const previewText = document.getElementById('preview-text');
  const previewTruncate = document.getElementById('preview-truncate');
  let mode = 'local';
  let lastPageText = '';
  let pendingSend = null;
  let aiBusy = false;
  let aiRequestId = 0;
  let aiConstraints = [];
  let aiSwitchStatus = false;

  // 仅读取模式选择（字符串），不写正文、摘要或密钥
  async function loadMode() {
    if (!IS_EXTENSION || !chrome.storage || !chrome.storage.local) return;
    try {
      const data = await new Promise((resolve) => {
        const result = chrome.storage.local.get('mode', (value) => resolve(value || {}));
        if (result && typeof result.then === 'function') {
          result.then((value) => resolve(value || {}), () => resolve({}));
        }
      });
      mode = MODE_LABELS[data.mode] ? data.mode : 'local';
    } catch (err) {
      mode = 'local';
    }
    document.getElementById('mode-label').textContent = MODE_LABELS[mode];
    aiBar.hidden = mode !== 'enterprise';
    syncAiButton();
  }
  loadMode();

  function safeErrorType(err) {
    const raw = (err && typeof err.code === 'string' && err.code) ||
      (err && err.name) || 'UnknownError';
    return String(raw).replace(/[^A-Za-z0-9_: ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'UnknownError';
  }

  // 脱敏日志：只记事件名、状态、耗时、字符数与错误类型，不记标题/网址/正文/表单值/剪贴板内容
  function logEvent(event, state, startedAt, extra) {
    const record = { event, state, durationMs: Math.max(0, Date.now() - startedAt) };
    if (extra && typeof extra.chars === 'number') record.chars = extra.chars;
    if (extra && extra.errorType) record.errorType = safeErrorType({ code: extra.errorType });
    console.info('[copilot]', JSON.stringify(record));
  }

  function withTimeout(promise, ms) {
    let timer = null;
    const timed = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error('ReadTimeout');
        err.code = 'READ_TIMEOUT';
        reject(err);
      }, ms);
    });
    return Promise.race([promise, timed]).finally(() => { if (timer) clearTimeout(timer); });
  }

  function showStateBlock(kind, title, sub) {
    for (const id of ['loading-block', 'error-block', 'message-block']) {
      document.getElementById(id).hidden = true;
    }
    document.querySelectorAll('.topic-card, .summary-card, #raw-card, #ai-card')
      .forEach((el) => { el.hidden = true; });
    if (kind === 'loading') {
      document.getElementById('loading-block').hidden = false;
    } else if (kind === 'error') {
      document.getElementById('error-block').hidden = false;
    } else if (kind === 'message') {
      document.getElementById('message-title').textContent = title || '';
      document.getElementById('message-sub').textContent = sub || '';
      document.getElementById('message-block').hidden = false;
    }
  }

  function setSourceLabel(text) {
    document.querySelector('.src-label').textContent = text;
  }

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
  // AI 摘要上方保留本地规则识别的含「不得/禁止」原句（去重、按原文顺序），红框 +「重点」徽标
  function renderAiConstraints(text) {
    const host = document.getElementById('ai-constraints');
    host.replaceChildren();
    const items = window.SummaryRules.buildConstraints(text);
    aiConstraints = items.map((item) => item.text);
    if (!items.length) return;
    const box = document.createElement('div');
    box.className = 'ai-constraint-box';
    const label = document.createElement('div');
    label.className = 'ai-constraint-label';
    label.textContent = '原文禁令（不得/禁止）';
    box.appendChild(label);
    const ul = document.createElement('ul');
    ul.className = 'ai-constraint-list';
    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'constraint';
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = '重点';
      li.appendChild(badge);
      li.appendChild(document.createTextNode(item.text));
      ul.appendChild(li);
    }
    box.appendChild(ul);
    host.appendChild(box);
  }

  function renderSummary(page) {
    const rules = window.SummaryRules;
    aiConstraints = rules.buildConstraints(page.text).map((item) => item.text);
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

  function setAiButtonEnabled(enabled, hint) {
    aiBtn.disabled = !enabled;
    aiBtn.className = enabled ? 'btn ai-btn on' : 'btn ai-btn off';
    aiBarHint.textContent = hint || '';
  }

  function canGenerateAi() {
    return mode === 'enterprise' && !aiBusy && Boolean(source) && !stale &&
      Boolean(lastPageText) && hasVisibleSummary();
  }

  function syncAiButton(hint) {
    if (mode !== 'enterprise') {
      setAiButtonEnabled(false, '');
      return;
    }
    if (aiBusy) {
      setAiButtonEnabled(false, 'AI 摘要生成中…');
      return;
    }
    if (canGenerateAi()) setAiButtonEnabled(true, '点此预览并确认后发送');
    else setAiButtonEnabled(false, hint || '读取当前页面后可生成 AI 摘要');
  }

  function openConfirmPanel() {
    if (!canGenerateAi() || !window.SendGuard) return;
    pendingSend = window.SendGuard.prepare({ title: source.title, text: lastPageText });
    previewTitle.textContent = pendingSend.title;
    previewText.value = pendingSend.text;
    const notes = [];
    if (pendingSend.titleTruncated) notes.push(`标题超出 ${window.SendGuard.MAX_TITLE} 字符已截断`);
    if (pendingSend.textTruncated) notes.push(`正文超出 ${window.SendGuard.MAX_TEXT} 字符已截断`);
    previewTruncate.textContent = notes.join('；');
    confirmOverlay.hidden = false;
  }

  function closeConfirmPanel() {
    confirmOverlay.hidden = true;
    pendingSend = null;
  }

  function aiFallbackReason(err) {
    const code = (err && err.code) || (err && err.name) || '';
    if (code === 'NO_API_KEY') return '未配置密钥，已退回本地摘要';
    if (code === 'MODEL_TIMEOUT') return 'AI 摘要超时，已退回本地摘要';
    if (code === 'QUOTA_EXCEEDED') return '今日 AI 调用已达上限，已退回本地摘要';
    if (code === 'ORIGIN_DENIED') return '后端来源校验未通过，已退回本地摘要';
    if (code === 'TypeError') return '后端未启动，已退回本地摘要';
    return '模型调用失败，已退回本地摘要';
  }

  async function sendConfirmed() {
    if (!pendingSend || aiBusy || !canGenerateAi()) return;
    // 预览与实际发送使用同一份脱敏限长结果，逐字一致
    const payload = { title: pendingSend.title, text: pendingSend.text };
    const requestSource = { tabId: source.tabId, url: source.url };
    const myAiId = aiRequestId;
    closeConfirmPanel();
    aiBusy = true;
    syncAiButton();
    setCopyEnabled(false, 'AI 摘要生成中…');
    const startedAt = Date.now();
    try {
      const response = await fetch(AI_BACKEND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.summary !== 'string' || !data.summary.trim()) {
        const code = data.error || 'MODEL_ERROR';
        throw Object.assign(new Error(code), { code });
      }
      if (myAiId !== aiRequestId || stale || !isSameSource(requestSource)) {
        logEvent('AiSummary', 'SourceChanged', startedAt);
        return;
      }
      setSummaryVisible(false);
      document.getElementById('raw-card').hidden = true;
      renderAiConstraints(lastPageText);
      aiText.textContent = data.summary;
      aiCard.hidden = false;
      const copyLines = [`标题：${source.title}`, `网址：${source.url}`, ''];
      if (aiConstraints.length) copyLines.push(...aiConstraints, '');
      copyLines.push(data.summary);
      currentCopy = copyLines.join('\n');
      setCopyEnabled(true, '摘要已生成 · 可点击复制');
      logEvent('AiSummary', 'Ok', startedAt, { chars: data.summary.length });
    } catch (err) {
      if (myAiId === aiRequestId && !stale && isSameSource(requestSource)) {
        // 退回本地四部分摘要并说明具体原因，保持可复制
        aiCard.hidden = true;
        setSummaryVisible(true);
        showStatus(aiFallbackReason(err), true);
        setCopyEnabled(true, '摘要已生成 · 可点击复制');
        syncAiButton();
      }
      logEvent('AiSummary', 'Fallback', startedAt, { errorType: safeErrorType(err) });
    } finally {
      if (myAiId !== aiRequestId) return;
      aiBusy = false;
      syncAiButton(aiCard.hidden ? '读取当前页面后可生成 AI 摘要' : '已生成 AI 摘要，请重新读取页面更新');
    }
  }

  aiBtn.addEventListener('click', openConfirmPanel);
  document.getElementById('confirm-cancel-btn').addEventListener('click', () => {
    closeConfirmPanel();
    showStatus('已取消发送，未向后端发送任何内容', false);
  });
  document.getElementById('confirm-send-btn').addEventListener('click', sendConfirmed);

  function setDim(dimmed) {
    document.querySelectorAll('#source-card, .topic-card, .summary-card, #raw-card, #ai-card')
      .forEach((el) => el.classList.toggle('dim', dimmed));
  }

  function hasVisibleSummary() {
    return Boolean(source) && Array.from(document.querySelectorAll('.topic-card, .summary-card, #ai-card'))
      .some((el) => !el.hidden);
  }

  function clearSource() {
    source = null;
    stale = false;
    document.getElementById('stale-banner').hidden = true;
    document.getElementById('stale-text').textContent = '';
    setDim(false);
  }

  function setStale(isStale) {
    if (isStale) {
      if (!confirmOverlay.hidden) {
        closeConfirmPanel();
        showStatus('当前标签页已切换，已取消发送预览', true);
      }
      // 切页或当前页跳转网址时立即作废在途 AI 请求并结束加载态；
      // 保留已显示的摘要用于旧摘要降级，切回原页且网址未变时恢复
      if (aiBusy) {
        aiRequestId += 1;
        aiBusy = false;
        aiSwitchStatus = true;
        showStatus('当前标签页已切换，已结束 AI 摘要生成', true);
      }
    }
    stale = isStale;
    const banner = document.getElementById('stale-banner');
    const showOldSummary = isStale && hasVisibleSummary();
    banner.hidden = !showOldSummary;
    if (showOldSummary) {
      document.getElementById('stale-text').textContent =
        `下方摘要仍属于《${source.title}》（${source.url}），点击『读取当前页面』更新`;
    }
    setDim(showOldSummary);
    if (isStale) setCopyEnabled(false, showOldSummary ? '旧摘要 · 复制不可用' : '尚未生成摘要 · 复制不可用');
    else {
      if (currentCopy) setCopyEnabled(true, '摘要已生成 · 可点击复制');
      if (aiSwitchStatus) {
        aiSwitchStatus = false;
        showStatus('', false);
      }
    }
    syncAiButton(isStale ? '当前标签页已切换，请重新读取' : undefined);
  }

  function isSameSource(tab) {
    if (!source || !tab) return false;
    const tabId = tab.id !== undefined ? tab.id : tab.tabId;
    return source.tabId === tabId && source.url === tab.url;
  }

  async function syncCurrentTab() {
    if (!source || !chrome.tabs || !chrome.tabs.query) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    activeTabId = tab.id;
    setStale(!isSameSource(tab));
  }

  if (chrome.tabs && chrome.tabs.onActivated && chrome.tabs.onUpdated) {
    chrome.tabs.onActivated.addListener((activeInfo) => {
      // 同步记录当前标签页，避免等待 tabs.query 导致与读取完成的时序竞态
      if (activeInfo && typeof activeInfo.tabId === 'number') activeTabId = activeInfo.tabId;
      syncCurrentTab();
    });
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
  syncAiButton();

  // 权限申请直接在按钮 click 事件里发起，不经 service worker 转发
  readBtn.addEventListener('click', async () => {
    const myId = ++requestId;
    const startedAt = Date.now();
    let settled = false;
    const hadSummary = hasVisibleSummary();
    currentCopy = null;
    lastPageText = '';
    stale = false;
    // 重新读取时作废在途 AI 请求，避免旧响应在加载态插入 AI 卡片
    aiRequestId += 1;
    aiBusy = false;
    closeConfirmPanel();
    syncAiButton('读取中…');
    document.getElementById('stale-banner').hidden = true;
    setDim(false);
    setSourceLabel('当前标签页（正在读取）');
    showStateBlock('loading');
    showStatus('正在读取当前页面…', true);
    setCopyEnabled(false, '读取中…');
    try {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
      const requestedTabId = active && active.id;
      activeTabId = requestedTabId;
      const granted = await window.PageReader.ensureHostPermission();
      if (settled || myId !== requestId) return;
      if (!granted) {
        settled = true;
        clearSource();
        const msg = '未获得网站内容权限，无法读取当前页面。再次点击『读取当前页面』可重新申请授权。';
        showStatus(msg, true);
        showStateBlock('message', msg, '');
        setSourceLabel('读取来源（已读取的页面）');
        setCopyEnabled(false, '未获得权限 · 复制不可用');
        syncAiButton('未获得网站内容权限，不能生成 AI 摘要');
        logEvent('Read', 'PermissionDenied', startedAt);
        return;
      }
      const page = await withTimeout(window.PageReader.readCurrentTab(), READ_TIMEOUT_MS);
      if (settled || myId !== requestId) return;
      settled = true;
      if (requestedTabId !== undefined && activeTabId !== undefined && requestedTabId !== activeTabId) {
        // 加载中已切换标签页：不把旧请求结果冒充当前页摘要，并结束加载态
        setSourceLabel('读取来源（已读取的页面）');
        showStatus('', false);
        if (hadSummary) {
          showStateBlock(null);
          setSummaryVisible(true);
          setStale(true);
        } else {
          const msg = '已切换到其他标签页，请点击『读取当前页面』更新';
          showStatus(msg, true);
          showStateBlock('message', msg, '');
          setStale(false);
          setCopyEnabled(false, '尚未生成摘要 · 复制不可用');
        }
        logEvent('Read', 'TabSwitched', startedAt);
        return;
      }
      if (!page.text || !page.text.trim()) {
        clearSource();
        setSource(page);
        showStatus('', false);
        showStateBlock('message', '当前页面没有可读取的正文内容。', '请换一个包含正文的页面后重试');
        setSourceLabel('读取来源（已读取的页面）');
        setCopyEnabled(false, '空内容 · 复制不可用');
        syncAiButton('当前页面没有可读取的正文内容');
        logEvent('Read', 'EmptyBody', startedAt, { chars: 0 });
        return;
      }
      source = { tabId: requestedTabId, url: page.url, title: page.title, readAt: page.readAt };
      setSource(page);
      setSourceLabel('读取来源（已读取的页面）');
      showStateBlock(null);
      renderSummary(page);
      setStale(false);
      showStatus('', false);
      setCopyEnabled(true, '摘要已生成 · 可点击复制');
      lastPageText = page.text;
      syncAiButton();
      logEvent('Read', 'Ok', startedAt, { chars: page.text.length });
    } catch (err) {
      if (settled || myId !== requestId) return;
      settled = true;
      clearSource();
      const errorType = safeErrorType(err);
      const unreadable = err && err.code === 'UNREADABLE_PAGE';
      const message = unreadable ? '当前页面不能读取' : '读取失败，请重试。';
      showStatus(message, true);
      setSourceLabel('读取来源（已读取的页面）');
      if (unreadable) {
        showStateBlock('message', message, '');
        setCopyEnabled(false, '当前页面不能读取 · 复制不可用');
        syncAiButton('当前页面不能读取，不能生成 AI 摘要');
        logEvent('Read', 'UnreadablePage', startedAt, { errorType });
      } else {
        showStateBlock('error');
        setCopyEnabled(false, '读取失败 · 复制不可用');
        syncAiButton('读取失败，请重试');
        logEvent('Read', 'Failed', startedAt, { errorType });
      }
    }
  });

  document.getElementById('retry-btn').addEventListener('click', () => { readBtn.click(); });

  document.getElementById('settings-btn').addEventListener('click', () => {
    if (IS_EXTENSION && chrome.runtime && chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      showStatus('演示模式：请在已加载的扩展中打开设置页', true);
    }
  });

  copyBtn.addEventListener('click', async () => {
    const startedAt = Date.now();
    if (!currentCopy) {
      showStatus('摘要尚未生成，暂不可复制。', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(currentCopy);
      showStatus('已复制到剪贴板', false);
      logEvent('Copy', 'Ok', startedAt, { chars: currentCopy.length });
    } catch (err) {
      showStatus('复制失败，请手动选中摘要复制', true);
      logEvent('Copy', 'Failed', startedAt, { errorType: `CopyFailed: ${safeErrorType(err)}` });
    }
  });
})();
