(function () {
  const MODE_KEY = 'mode';
  const VALID = new Set(['local', 'enterprise']);
  const LABEL = { local: '本地摘要', enterprise: '企业后端' };
  const radios = Array.from(document.querySelectorAll('input[name="mode"]'));
  const statusEl = document.getElementById('options-status');
  const hasStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  function storageGet(key) {
    return new Promise((resolve) => {
      try {
        const result = chrome.storage.local.get(key, (value) => resolve(value || {}));
        if (result && typeof result.then === 'function') {
          result.then((value) => resolve(value || {}), () => resolve({}));
        }
      } catch (err) {
        resolve({});
      }
    });
  }

  function storageSet(data) {
    return new Promise((resolve) => {
      try {
        const result = chrome.storage.local.set(data, () => resolve());
        if (result && typeof result.then === 'function') {
          result.then(() => resolve(), () => resolve());
        }
      } catch (err) {
        resolve();
      }
    });
  }

  function applyMode(mode) {
    const value = VALID.has(mode) ? mode : 'local';
    for (const radio of radios) radio.checked = radio.value === value;
    return value;
  }

  async function load() {
    if (!hasStorage) {
      applyMode('local');
      statusEl.textContent = '独立预览：当前显示默认模式';
      return;
    }
    const data = await storageGet(MODE_KEY);
    applyMode(data[MODE_KEY]);
    statusEl.textContent = '';
  }

  for (const radio of radios) {
    radio.addEventListener('change', async () => {
      if (!radio.checked || !VALID.has(radio.value)) return;
      applyMode(radio.value);
      if (!hasStorage) {
        statusEl.textContent = '独立预览：仅展示界面，未写入设置';
        return;
      }
      await storageSet({ [MODE_KEY]: radio.value });
      statusEl.textContent = `已保存：${LABEL[radio.value]}`;
    });
  }

  load();
})();
