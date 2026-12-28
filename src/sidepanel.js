(function () {
  const summary = window.DEMO_SUMMARY;
  const statusEl = document.getElementById('status');
  let statusTimer = null;

  function showStatus(text, sticky) {
    if (statusTimer) clearTimeout(statusTimer);
    statusEl.textContent = text;
    if (!sticky) statusTimer = setTimeout(() => { statusEl.textContent = ''; }, 2500);
  }

  function renderList(listId, extraId, items, extraText) {
    const ul = document.getElementById(listId);
    ul.replaceChildren();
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

  document.getElementById('source-time').textContent = summary.source.time;
  document.getElementById('source-title').textContent = summary.source.title;
  document.getElementById('source-url').textContent = summary.source.url;
  document.getElementById('topic-line').textContent = summary.topic;
  renderList('key-points', 'key-points-extra', summary.keyPoints, summary.keyPointsExtra);
  renderList('numbers', 'numbers-extra', summary.numbers, summary.numbersExtra);
  renderList('next-steps', 'next-steps-extra', summary.nextSteps, summary.nextStepsExtra);

  document.getElementById('read-btn').addEventListener('click', () => {
    showStatus('演示模式：当前展示假数据骨架，暂未接入真实页面读取。', true);
  });

  document.getElementById('copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(window.buildDemoCopyText(summary));
      showStatus('已复制到剪贴板', false);
    } catch (err) {
      showStatus('复制失败，请手动选中摘要复制', true);
    }
  });
})();
