const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  PORT: '8787',
  BASE_URL: 'https://api.deepseek.com',
  MODEL: 'deepseek-flash',
  MOCK_MODE: '0',
  MODEL_TIMEOUT_MS: '15000'
};

// 模型调用超时 15 秒：本地规则读取 5 秒内完成，远程大模型生成中文摘要通常需 3～10 秒、
// 长文档更久；15 秒兼顾可用性与不长时间挂起，与本地读取超时分开设置。
const DEFAULT_MODEL_TIMEOUT_MS = 15000;

function parseEnv(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function loadConfig(options = {}) {
  const envFile = options.envFile || process.env.ENV_FILE || path.join(__dirname, '.env');
  const fileValues = options.env !== undefined
    ? options.env
    : (fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, 'utf8')) : {});
  const runtimeEnv = options.runtimeEnv || process.env;
  const get = (key) => {
    const value = runtimeEnv[key] !== undefined && runtimeEnv[key] !== ''
      ? runtimeEnv[key]
      : (fileValues[key] !== undefined && fileValues[key] !== '' ? fileValues[key] : DEFAULTS[key]);
    return value;
  };
  const port = Number(get('PORT'));
  const timeoutMs = Number(get('MODEL_TIMEOUT_MS'));
  return {
    // 仅监听回环地址，不允许通过 .env 或环境变量改成 0.0.0.0
    host: '127.0.0.1',
    port: Number.isFinite(port) && port >= 0 && port <= 65535 ? port : 8787,
    allowedExtensionId: String(runtimeEnv.ALLOWED_EXTENSION_ID || fileValues.ALLOWED_EXTENSION_ID || '').trim(),
    apiKey: String(runtimeEnv.DEEPSEEK_API_KEY || fileValues.DEEPSEEK_API_KEY || '').trim(),
    baseUrl: String(get('BASE_URL')).replace(/\/+$/, ''),
    model: String(get('MODEL')),
    mockMode: get('MOCK_MODE') === '1',
    modelTimeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_MODEL_TIMEOUT_MS
  };
}

module.exports = { parseEnv, loadConfig, DEFAULT_MODEL_TIMEOUT_MS };
