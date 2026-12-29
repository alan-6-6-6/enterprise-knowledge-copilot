(function () {
  const ORIGINS = ['<all_urls>'];

  async function ensureHostPermission() {
    const has = await chrome.permissions.contains({ origins: ORIGINS });
    if (has) return true;
    return chrome.permissions.request({ origins: ORIGINS });
  }

  // 作为 chrome.scripting.executeScript 的 func 注入；必须自包含，不引用外部变量。
  function extractVisiblePageText() {
    const SKIP_TAGS = new Set([
      'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'INPUT', 'TEXTAREA',
      'SELECT', 'OPTION', 'BUTTON', 'SVG', 'CANVAS', 'IFRAME', 'OBJECT',
      'EMBED', 'VIDEO', 'AUDIO'
    ]);
    const BLOCK_TAGS = new Set([
      'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'CAPTION', 'DD',
      'DETAILS', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FOOTER', 'H1', 'H2',
      'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL',
      'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TD', 'TH', 'TR', 'UL'
    ]);
    const lines = [];
    let inline = '';

    function flush() {
      const text = inline.replace(/\s+/g, ' ').trim();
      if (text) lines.push(text);
      inline = '';
    }

    function isHidden(el) {
      if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
      if (parseFloat(style.opacity || '1') === 0) return true;
      return false;
    }

    function walk(node) {
      if (node.nodeType === 3) {
        inline += node.nodeValue;
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node;
      if (SKIP_TAGS.has(el.tagName) || isHidden(el)) return;
      const isBlock = BLOCK_TAGS.has(el.tagName);
      if (isBlock) flush();
      for (const child of el.childNodes) walk(child);
      if (isBlock) flush();
    }

    walk(document.body || document.documentElement);
    flush();
    return { text: lines.join('\n') };
  }

  function formatTime(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
      `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  async function readCurrentTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || typeof tab.url !== 'string' || !/^https?:\/\//i.test(tab.url)) {
      const err = new Error('当前页面不能读取');
      err.code = 'UNREADABLE_PAGE';
      throw err;
    }
    const extractFn = (window.ContentExtractor && window.ContentExtractor.extractArticle) || extractVisiblePageText;
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractFn
    });
    const first = results && results[0];
    if (!first || first.error) {
      const err = new Error(first && first.error ? String(first.error) : 'InjectionFailed');
      err.code = 'READ_FAILED';
      throw err;
    }
    const payload = first.result || {};
    const text = typeof payload === 'string' ? payload : (payload.text || '');
    return {
      tabId: tab.id,
      title: tab.title || payload.title || '',
      url: tab.url,
      text,
      readAt: formatTime(new Date()),
      selection: payload.selection || '',
      reason: payload.reason || '',
      headings: Array.isArray(payload.headings) ? payload.headings : [],
      listItems: Array.isArray(payload.listItems) ? payload.listItems : [],
      charCount: payload.charCount !== undefined ? payload.charCount : text.replace(/\s+/g, '').length
    };
  }

  window.PageReader = { ensureHostPermission, readCurrentTab, extractVisiblePageText, formatTime };
})();
