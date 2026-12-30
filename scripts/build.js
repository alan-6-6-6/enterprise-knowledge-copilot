const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const manifestPath = path.join(SRC, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.manifest_version !== 3) {
  throw new Error('manifest.json must declare manifest_version 3');
}
const entryFiles = [
  manifest.side_panel && manifest.side_panel.default_path,
  manifest.options_ui && manifest.options_ui.page,
  manifest.background && manifest.background.service_worker
].filter(Boolean);
for (const rel of entryFiles) {
  if (!fs.existsSync(path.join(SRC, rel))) {
    throw new Error(`manifest 引用的文件不存在: ${rel}`);
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.cpSync(SRC, DIST, { recursive: true });

try {
  execFileSync('zip', ['-v'], { stdio: 'ignore' });
} catch {
  throw new Error('构建需要系统 zip 命令，请先安装（例如 apt-get install zip）');
}
const tmpZip = path.join(ROOT, '.extension.zip.tmp');
execFileSync('zip', ['-q', '-r', tmpZip, '.'], { cwd: DIST });
const zipPath = path.join(DIST, 'extension.zip');
fs.renameSync(tmpZip, zipPath);
console.log(`Build OK: ${path.relative(ROOT, zipPath)}`);
