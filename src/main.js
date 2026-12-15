// Điểm khởi động của AFF Studio (cũng là điểm vào của AFF-Studio.exe)
'use strict';

// Ẩn cảnh báo "SQLite is an experimental feature" cho gọn cửa sổ
const origEmit = process.emitWarning;
process.emitWarning = (w, ...a) => {
  const msg = typeof w === 'string' ? w : w?.message;
  if (msg && msg.includes('SQLite')) return;
  return origEmit.call(process, w, ...a);
};

const DEMO_PORT = 4000;
const demo = process.argv.includes('--demo');
if (demo) {
  process.env.AFF_DEMO = '1';
  process.env.TIKTOK_API_BASE = `http://127.0.0.1:${DEMO_PORT}`;
  process.env.TIKTOK_AUTH_URL = `http://127.0.0.1:${DEMO_PORT}/v2/auth/authorize/`;
  process.env.SHOPEE_API_BASE = `http://127.0.0.1:${DEMO_PORT}/shopee/graphql`;
}

const { exec } = require('child_process');

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

function waitEnterAndExit(code) {
  try { require('./config').pauseIfExe(); } catch {}
  process.exit(code);
}

(async () => {
  try {
    if (demo) await require('./mock-server').start(DEMO_PORT);
    const cfg = require('./config');
    await require('./server').start();

    const local = `http://localhost:${cfg.port}`;
    console.log('');
    console.log('==============================================');
    console.log(demo ? '  AFF Studio – CHẾ ĐỘ DÙNG THỬ (TikTok & Shopee giả lập)' : '  AFF Studio đã sẵn sàng');
    console.log(`  Mở trình duyệt: ${local}`);
    console.log(`  Mật khẩu đăng nhập: ${cfg.defaultPassword ? 'doi-mat-khau-nay  (hãy đổi trong file .env)' : 'như bạn đặt trong file .env'}`);
    console.log(`  File cấu hình: ${cfg.envPath}`);
    console.log('  GIỮ CỬA SỔ NÀY MỞ để bài hẹn giờ được đăng. Đóng cửa sổ = tắt AFF Studio.');
    console.log('==============================================');
    console.log('');
    if (!process.argv.includes('--no-browser')) openBrowser(local);
  } catch (e) {
    if (e && e.code === 'EADDRINUSE') {
      console.error(`\n[LỖI] Cổng ${e.port} đang bị dùng – có thể AFF Studio đã mở ở một cửa sổ khác.`);
      console.error('Đóng cửa sổ kia, hoặc đổi PORT trong file .env.\n');
    } else {
      console.error('\n[LỖI] ', e);
    }
    waitEnterAndExit(1);
  }
})();
