const { startServer } = require('./app');

async function main() {
  const running = await startServer();
  const mode = running.config.mockMode ? '模拟模式（MOCK_MODE=1）' : '真实模型模式';
  console.info('[copilot-server]', JSON.stringify({
    event: 'Start',
    host: running.config.host,
    port: running.server.address().port,
    mode
  }));
}

main().catch((err) => {
  console.error('[copilot-server] 启动失败:', err && err.code ? err.code : 'StartFailed');
  process.exitCode = 1;
});
