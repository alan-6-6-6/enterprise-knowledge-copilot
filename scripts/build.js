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

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.cpSync(SRC, DIST, { recursive: true });

const tmpZip = path.join(ROOT, '.extension.zip.tmp');
execFileSync('zip', ['-q', '-r', tmpZip, '.'], { cwd: DIST });
const zipPath = path.join(DIST, 'extension.zip');
fs.renameSync(tmpZip, zipPath);
console.log(`Build OK: ${path.relative(ROOT, zipPath)}`);
