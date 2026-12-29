(function () {
  // 自包含函数：作为 chrome.scripting.executeScript 的 func 注入，不引用外层变量
  function extractArticle(doc) {
    const rootDoc = doc || document;
    const win = rootDoc.defaultView || window;
    const NOISE_TAGS = new Set(['NAV', 'ASIDE', 'FOOTER']);
    const NOISE_ROLES = new Set(['navigation', 'complementary', 'contentinfo']);
    const NOISE_NAMES = new Set([
      'nav', 'navbar', 'topbar', 'sidebar', 'side-bar', 'footer', 'breadcrumb',
      'share-bar', 'sharebar', 'site-header', 'site-nav', 'site-footer'
    ]);
    const SKIP_TAGS = new Set([
      'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'INPUT', 'TEXTAREA', 'SELECT',
      'OPTION', 'BUTTON', 'SVG', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO'
    ]);
    const BLOCK_TAGS = new Set([
      'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BR', 'CAPTION', 'DD',
      'DETAILS', 'DIV', 'DL', 'DT', 'FIGCAPTION', 'FOOTER', 'H1', 'H2',
      'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL',
      'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TD', 'TH', 'TR', 'UL'
    ]);
    const THRESHOLD = 120;

    function hasNoiseToken(el) {
      const tokens = [];
      if (el.classList) {
        for (const t of el.classList) tokens.push(t);
      } else if (typeof el.getAttribute === 'function') {
        const cls = el.getAttribute('class');
        if (cls) tokens.push(...cls.split(/\s+/));
      }
      const id = typeof el.getAttribute === 'function' ? el.getAttribute('id') : '';
      if (id) tokens.push(id);
      return tokens.some((t) => NOISE_NAMES.has(t));
    }

    function isHidden(el) {
      if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
      const style = win.getComputedStyle(el);
      if (!style) return false;
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
      if (parseFloat(style.opacity || '1') === 0) return true;
      return false;
    }

    function isSiteHeader(el) {
      if (el.tagName !== 'HEADER') return false;
      let parent = el.parentElement;
      while (parent && parent !== rootDoc.body) {
        if (parent.tagName === 'ARTICLE' || parent.tagName === 'MAIN') return false;
        parent = parent.parentElement;
      }
      if (el.querySelector('nav, [role="navigation"]')) return true;
      if (hasNoiseToken(el)) return true;
      if (!el.querySelector('h1, h2, h3, h4, h5, h6')) return true;
      return false;
    }

    function skipSubtree(el) {
      if (el.tagName === 'DETAILS' && !el.hasAttribute('open')) return true;
      if (SKIP_TAGS.has(el.tagName)) return true;
      if (NOISE_TAGS.has(el.tagName)) return true;
      const role = (el.getAttribute('role') || '').toLowerCase();
      if (NOISE_ROLES.has(role)) return true;
      if (hasNoiseToken(el)) return true;
      if (isHidden(el)) return true;
      if (isSiteHeader(el)) return true;
      return false;
    }

    function isInFooter(el) {
      let cur = el;
      while (cur && cur !== rootDoc.body && cur.nodeType === 1) {
        if (cur.tagName === 'FOOTER') return true;
        const role = (cur.getAttribute('role') || '').toLowerCase();
        if (role === 'contentinfo') return true;
        const cls = cur.getAttribute('class') || '';
        const id = cur.getAttribute('id') || '';
        if (/(^|[\s_-])(footer|site-footer|page-footer)([\s_-]|$)/i.test(cls + ' ' + id)) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function collect(root, withMeta) {
      const lines = [];
      const headings = [];
      const listItems = [];
      let inline = '';
      function flush() {
        // 保留全角空格（如「发布日期：…　生效日期：…」），其余空白归一为半角空格
        const text = inline.replace(/\u3000/g, '\uE000').replace(/\s+/g, ' ').trim()
          .replace(/\uE000/g, '\u3000');
        if (text) lines.push(text);
        inline = '';
      }
      function walk(node) {
        if (node.nodeType === 3) {
          inline += node.nodeValue;
          return;
        }
        if (node.nodeType !== 1) return;
        const el = node;
        if (skipSubtree(el)) return;
        if (withMeta && /^H[1-6]$/.test(el.tagName)) {
          const t = collect(el, false).text.replace(/\n/g, ' ').trim();
          if (t) headings.push({ tag: el.tagName, text: t, inFooter: isInFooter(el) });
        }
        if (withMeta && el.tagName === 'LI') {
          const t = collect(el, false).text.replace(/\n/g, ' ').trim();
          if (t) listItems.push(t);
        }
        const isBlock = BLOCK_TAGS.has(el.tagName);
        if (isBlock) flush();
        for (const child of el.childNodes) walk(child);
        if (isBlock) flush();
      }
      walk(root);
      flush();
      const text = lines.join('\n');
      return {
        text, charCount: text.replace(/\s+/g, '').length,
        headings, listItems
      };
    }

    function resultOf(part, selection, reason) {
      return {
        title: part.title, text: part.text, charCount: part.charCount,
        headings: part.headings, listItems: part.listItems,
        selection, reason
      };
    }

    const title = rootDoc.title || '';
    const main = rootDoc.querySelector('main, [role="main"]');
    if (main && !skipSubtree(main)) {
      const semantic = collect(main, true);
      semantic.title = title;
      if (semantic.charCount >= THRESHOLD) {
        return resultOf(semantic, 'main', '采用 main 语义正文区');
      }
      const fallback = collect(rootDoc.body, true);
      fallback.title = title;
      return resultOf(fallback, 'fallback',
        `语义正文区 ${semantic.charCount} 字，低于 ${THRESHOLD} 字阈值，回退全页`);
    }

    const articles = Array.from(rootDoc.querySelectorAll('article')).filter((a) => !skipSubtree(a));
    if (articles.length) {
      const lines = [];
      const headings = [];
      const listItems = [];
      let count = 0;
      for (const article of articles) {
        const part = collect(article, true);
        if (part.text) lines.push(part.text);
        count += part.charCount;
        headings.push(...part.headings);
        listItems.push(...part.listItems);
      }
      const text = lines.join('\n');
      if (count >= THRESHOLD) {
        return resultOf({ title, text, charCount: count, headings, listItems },
          'articles', `采用全部 ${articles.length} 个 article 按 DOM 顺序合并`);
      }
      const fallback = collect(rootDoc.body, true);
      fallback.title = title;
      return resultOf(fallback, 'fallback',
        `article 正文 ${count} 字，低于 ${THRESHOLD} 字阈值，回退全页`);
    }

    const fallback = collect(rootDoc.body, true);
    fallback.title = title;
    return resultOf(fallback, 'fallback', '未找到语义正文区，回退全页');
  }

  window.ContentExtractor = { extractArticle };
})();
