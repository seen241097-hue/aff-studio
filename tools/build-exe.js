// Đóng gói AFF Studio thành một file chạy độc lập (Node.js Single Executable Application).
//   npm run build:exe                 → dist/AFF-Studio.exe (Windows x64)
//   node tools/build-exe.js --linux   → dist/aff-studio (Linux x64, dùng để kiểm tra)
// Cần chạy bằng đúng phiên bản Node của file node.exe được nhúng (script tự tải bản trùng phiên bản).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const build = path.join(root, 'build');
const dist = path.join(root, 'dist');
const linux = process.argv.includes('--linux');
const nodeVersion = process.version.slice(1);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

fs.rmSync(build, { recursive: true, force: true });
fs.mkdirSync(build, { recursive: true });
fs.mkdirSync(dist, { recursive: true });

// 1) Nhúng giao diện
const files = {};
for (const f of fs.readdirSync(path.join(root, 'public'))) {
  files[f] = fs.readFileSync(path.join(root, 'public', f), 'utf8');
}
const gen = path.join(root, 'src', 'assets.generated.js');
fs.writeFileSync(gen, '// Tự sinh khi build – không sửa\nmodule.exports = ' + JSON.stringify(files) + ';\n');

try {
  // 2) Gộp toàn bộ mã thành 1 file
  require('esbuild').buildSync({
    entryPoints: [path.join(root, 'src', 'main.js')],
    bundle: true, platform: 'node', target: 'node22', format: 'cjs',
    outfile: path.join(build, 'aff-studio.cjs'),
    logLevel: 'warning',
  });
} finally {
  fs.rmSync(gen, { force: true });
}

// 3) Tạo blob SEA
const seaConfig = {
  main: path.join(build, 'aff-studio.cjs'),
  output: path.join(build, 'sea-prep.blob'),
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
};
fs.writeFileSync(path.join(build, 'sea-config.json'), JSON.stringify(seaConfig, null, 2));
run(process.execPath, ['--experimental-sea-config', path.join(build, 'sea-config.json')]);

// 4) Lấy file node gốc
let baseBinary;
if (linux || process.platform === 'win32') {
  // Linux: kiểm tra; Windows: dùng chính node.exe đang chạy
  baseBinary = process.execPath;
} else {
  const pkgDir = path.join(build, 'node-win');
  fs.mkdirSync(pkgDir, { recursive: true });
  console.log(`Tải node.exe ${nodeVersion} cho Windows x64…`);
  const tgz = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', `node-win-x64@${nodeVersion}`, '--silent'], { cwd: pkgDir, encoding: 'utf8' }).trim().split('\n').pop();
  run('tar', ['-xzf', tgz], { cwd: pkgDir });
  baseBinary = path.join(pkgDir, 'package', 'bin', 'node.exe');
  if (!fs.existsSync(baseBinary)) throw new Error('Không tìm thấy node.exe trong gói node-win-x64');
}

// 5) Chèn blob vào bản sao của node
const out = path.join(dist, linux && process.platform !== 'win32' ? 'aff-studio' : 'AFF-Studio.exe');
fs.copyFileSync(baseBinary, out);
fs.chmodSync(out, 0o755);
if (!linux) stripAuthenticode(out);

// Gỡ chữ ký số gốc của node.exe (chèn mã vào sẽ làm chữ ký không còn hợp lệ)
function stripAuthenticode(file) {
  const buf = fs.readFileSync(file);
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('Không phải file PE');
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dirBase = opt + (magic === 0x20b ? 112 : 96);
  const secEntry = dirBase + 4 * 8;
  const certOff = buf.readUInt32LE(secEntry);
  const certSize = buf.readUInt32LE(secEntry + 4);
  if (!certOff || !certSize) return;
  buf.writeUInt32LE(0, secEntry);
  buf.writeUInt32LE(0, secEntry + 4);
  const outBuf = certOff + certSize >= buf.length - 8 ? buf.subarray(0, certOff) : buf;
  fs.writeFileSync(file, outBuf);
  console.log(`Đã gỡ chữ ký gốc (${certSize} byte)`);
}
run(process.execPath, [require.resolve('postject/dist/cli.js'), out, 'NODE_SEA_BLOB', path.join(build, 'sea-prep.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', '--overwrite']);

console.log(`\nXong: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB, Node ${nodeVersion})`);
