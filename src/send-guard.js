// 发送前限长与脱敏：预览与实际发送共用同一份结果，保证逐字一致。
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SendGuard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX_TITLE = 200;
  const MAX_TEXT = 8000;

  function limitChars(value, max) {
    const chars = Array.from(typeof value === 'string' ? value : '');
    return {
      text: chars.slice(0, max).join(''),
      truncated: chars.length > max,
      length: chars.length
    };
  }

  function redact(text) {
    return String(text || '')
      .replace(/\d{17}[\dXx]/g, '[身份证号已脱敏]')
      .replace(/1[3-9]\d{9}/g, (match) => `${match.slice(0, 3)}****${match.slice(-4)}`)
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[邮箱已脱敏]');
  }

  function escapeDelimiters(text) {
    return String(text || '')
      .replace(/<\/?page_content>/gi, '')
      .replace(/<\/?system>/gi, '');
  }

  function prepare(input) {
    const titleRaw = limitChars(input && input.title, MAX_TITLE);
    const textRaw = limitChars(input && input.text, MAX_TEXT);
    // 与后端 server/sanitize.js 同序：限长 → 去定界符 → 脱敏 → 再限长（保证替换后仍不超限）
    return {
      title: limitChars(redact(escapeDelimiters(titleRaw.text)), MAX_TITLE).text,
      text: limitChars(redact(escapeDelimiters(textRaw.text)), MAX_TEXT).text,
      titleTruncated: titleRaw.truncated,
      textTruncated: textRaw.truncated,
      titleLength: titleRaw.length,
      textLength: textRaw.length
    };
  }

  return { MAX_TITLE, MAX_TEXT, limitChars, redact, escapeDelimiters, prepare };
});
