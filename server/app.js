const http = require('node:http');
const { loadConfig } = require('./config');
const { buildChatRequest, sanitizeInput, mockSummary } = require('./sanitize');

const DAILY_LIMIT = 20;
const MAX_BODY_BYTES = 1024 * 1024;
const ERRORS = {
  ORIGIN_DENIED: { status: 403, message: '来源不被允许' },
  INVALID_INPUT: { status: 400, message: '请求内容无效' },
  PAYLOAD_TOO_LARGE: { status: 413, message: '请求内容过大' },
  NOT_FOUND: { status: 404, message: '接口不存在' },
  METHOD_NOT_ALLOWED: { status: 405, message: '仅支持 POST' },
  NO_API_KEY: { status: 503, message: '未配置密钥，请在 server/.env 中设置 DEEPSEEK_API_KEY' },
  QUOTA_EXCEEDED: { status: 429, message: '今日 AI 调用已达上限，已退回本地摘要' },
  MODEL_TIMEOUT: { status: 504, message: 'AI 摘要超时，已退回本地摘要' },
  MODEL_ERROR: { status: 502, message: '模型调用失败，已退回本地摘要' }
};

function formatDay(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 日志只记事件名、状态、耗时、字符数与错误类型，不记录正文、标题、网址与密钥。
function safeLog(event, state, startedAt, extra = {}) {
  const record = {
    event,
    state,
    durationMs: Math.max(0, Date.now() - startedAt)
  };
  if (typeof extra.chars === 'number') record.chars = extra.chars;
  if (typeof extra.errorType === 'string') {
    record.errorType = extra.errorType.replace(/[^A-Za-z0-9_: -]/g, '').slice(0, 40);
  }
  console.info('[copilot-server]', JSON.stringify(record));
}

function withModelTimeout(work, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(Object.assign(new Error('ModelTimeout'), { code: 'MODEL_TIMEOUT' }));
    }, timeoutMs);
  });
  return Promise.race([work(controller.signal), timeout]).finally(() => clearTimeout(timer));
}

async function callModel(payload, config, fetchImpl) {
  try {
    return await withModelTimeout(async (signal) => {
      const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.apiKey}`
        },
        body: JSON.stringify(payload),
        signal
      });

      if (!response.ok) {
        throw Object.assign(new Error('ModelHttpError'), { code: 'MODEL_ERROR' });
      }
      const data = await response.json();
      const content = data && data.choices && data.choices[0] &&
        data.choices[0].message && data.choices[0].message.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw Object.assign(new Error('EmptyModelOutput'), { code: 'MODEL_ERROR' });
      }
      return content.trim();
    }, config.modelTimeoutMs);
  } catch (err) {
    if (err && err.code === 'MODEL_TIMEOUT') throw err;
    throw Object.assign(err || new Error('ModelError'), { code: 'MODEL_ERROR' });
  }
}

function createServer(options = {}) {
  const config = loadConfig(options);
  const dailyLimit = options.dailyLimit || DAILY_LIMIT;
  const fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
  const usage = { day: formatDay(), count: 0 };

  function allowedOrigin(req) {
    const origin = req.headers['origin'];
    if (!origin || !config.allowedExtensionId) return null;
    return origin === `chrome-extension://${config.allowedExtensionId}` ? origin : null;
  }

  function applyCors(res, origin) {
    res.setHeader('Vary', 'Origin');
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }

  function sendJson(res, status, data, origin) {
    applyCors(res, origin);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  function sendError(res, code, origin) {
    const info = ERRORS[code] || ERRORS.MODEL_ERROR;
    sendJson(res, info.status, { error: code, message: info.message }, origin);
  }

  function consumeQuota() {
    const today = formatDay();
    if (usage.day !== today) {
      usage.day = today;
      usage.count = 0;
    }
    if (usage.count >= dailyLimit) return false;
    usage.count += 1;
    return true;
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      let tooLarge = false;
      const chunks = [];
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          tooLarge = true;
          chunks.length = 0;
          return;
        }
        if (!tooLarge) chunks.push(chunk);
      });
      // 超限后继续消费完请求体再回 413 JSON，避免直接断开导致客户端拿不到状态码
      req.on('end', () => {
        if (tooLarge) {
          reject(Object.assign(new Error('PayloadTooLarge'), { code: 'PAYLOAD_TOO_LARGE' }));
        } else {
          resolve(Buffer.concat(chunks).toString('utf8'));
        }
      });
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const origin = allowedOrigin(req);
    if (!origin) {
      safeLog('Request', 'OriginDenied', startedAt);
      sendError(res, 'ORIGIN_DENIED', null);
      return;
    }
    if (req.method === 'OPTIONS') {
      applyCors(res, origin);
      res.writeHead(204);
      res.end();
      return;
    }
    const pathname = (req.url || '').split('?')[0];
    if (pathname !== '/api/summarize') {
      sendError(res, 'NOT_FOUND', origin);
      return;
    }
    if (req.method !== 'POST') {
      sendError(res, 'METHOD_NOT_ALLOWED', origin);
      return;
    }

    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch (err) {
      const code = err && err.code === 'PAYLOAD_TOO_LARGE' ? 'PAYLOAD_TOO_LARGE' : 'INVALID_INPUT';
      safeLog('Request', code, startedAt);
      sendError(res, code, origin);
      return;
    }
    if (!body || typeof body !== 'object' || typeof body.title !== 'string' || typeof body.text !== 'string') {
      safeLog('Request', 'INVALID_INPUT', startedAt);
      sendError(res, 'INVALID_INPUT', origin);
      return;
    }

    const { sanitized, payload } = buildChatRequest(body, config);
    const trigger = config.mockMode && typeof body.mockTrigger === 'string' ? body.mockTrigger : '';
    const chars = Array.from(sanitized.text).length;

    try {
      if (config.mockMode) {
        if (trigger === 'quota') {
          // 模拟当日额度已用满：同进程后续模拟请求同样被拒，便于稳定复现 AC-80
          usage.day = formatDay();
          usage.count = dailyLimit;
          safeLog('Mock', 'QUOTA_EXCEEDED', startedAt, { chars });
          sendError(res, 'QUOTA_EXCEEDED', origin);
          return;
        }
        if (trigger === 'no_key') {
          safeLog('Mock', 'NO_API_KEY', startedAt, { chars });
          sendError(res, 'NO_API_KEY', origin);
          return;
        }
        if (trigger === 'timeout') {
          // 与真实模型调用共用同一个 AbortController 超时逻辑
          await withModelTimeout(() => new Promise(() => {}), config.modelTimeoutMs);
        }
        // 模拟模式不消耗真实额度，但触发上限后同样拒绝，便于稳定复现 AC-80 回退
        if (usage.count >= dailyLimit) {
          safeLog('Mock', 'QUOTA_EXCEEDED', startedAt, { chars });
          sendError(res, 'QUOTA_EXCEEDED', origin);
          return;
        }
        safeLog('Mock', 'Ok', startedAt, { chars });
        sendJson(res, 200, { summary: mockSummary(sanitized) }, origin);
        return;
      }

      if (!config.apiKey) {
        safeLog('Model', 'NO_API_KEY', startedAt, { chars });
        sendError(res, 'NO_API_KEY', origin);
        return;
      }
      if (!consumeQuota()) {
        safeLog('Model', 'QUOTA_EXCEEDED', startedAt, { chars });
        sendError(res, 'QUOTA_EXCEEDED', origin);
        return;
      }

      const summary = await callModel(payload, config, fetchImpl);
      safeLog('Model', 'Ok', startedAt, { chars });
      sendJson(res, 200, { summary }, origin);
    } catch (err) {
      const code = err && err.code === 'MODEL_TIMEOUT' ? 'MODEL_TIMEOUT' : 'MODEL_ERROR';
      safeLog('Model', code, startedAt, { chars, errorType: code });
      sendError(res, code, origin);
    }
  });

  return { server, config, usage, allowedOrigin, sendError };
}

function startServer(options = {}) {
  const instance = createServer(options);
  const { server, config } = instance;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      const address = server.address();
      resolve({
        ...instance,
        baseUrl: `http://${config.host}:${address.port}`,
        close: () => new Promise((done) => server.close(done))
      });
    });
  });
}

module.exports = { createServer, startServer, formatDay, safeLog, withModelTimeout, DAILY_LIMIT };
