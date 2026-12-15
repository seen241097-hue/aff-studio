const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Khi chạy dạng AFF-Studio.exe: dữ liệu và file cấu hình nằm cạnh file exe.
let isExe = false;
try { isExe = require('node:sea').isSea(); } catch {}
const appDir = isExe ? path.dirname(process.execPath) : path.join(__dirname, '..');
// Bản exe dùng cau-hinh.txt (bấm đúp là mở bằng Notepad); bản mã nguồn dùng .env
const envPath = path.join(appDir, isExe ? 'cau-hinh.txt' : '.env');

function pauseIfExe() {
  if (!isExe) return;
  if (process.platform === 'win32') {
    require('child_process').spawnSync('cmd.exe', ['/c', 'pause'], { stdio: 'inherit' });
  } else {
    console.error('Nhấn Enter để đóng cửa sổ...');
    try { fs.readSync(0, Buffer.alloc(1)); } catch {}
  }
}

function fatal(msg) {
  console.error('\n[LỖI] ' + msg + '\n');
  pauseIfExe();
  process.exit(1);
}

const TEMPLATE = (secret) => `# ====== AFF Studio – cấu hình ======
# Sửa file này bằng Notepad, lưu lại (Ctrl+S) rồi mở lại AFF Studio.
# Dòng bắt đầu bằng # là ghi chú.

# Cổng chạy web (mở http://localhost:3000 trên trình duyệt)
PORT=3000
# 127.0.0.1 = chỉ máy này truy cập được. Đặt 0.0.0.0 nếu muốn máy khác trong mạng LAN truy cập.
HOST=127.0.0.1

# Địa chỉ công khai của ứng dụng – phải trùng với Redirect URI khai báo trên TikTok.
# Chạy trên máy: http://localhost:3000   |   Dùng ngrok: https://xxxx.ngrok-free.app
BASE_URL=http://localhost:3000

# Mật khẩu đăng nhập AFF Studio – HÃY ĐỔI
APP_PASSWORD=doi-mat-khau-nay

# Khóa mã hóa token – đã tạo ngẫu nhiên, KHÔNG sửa, KHÔNG chia sẻ
APP_SECRET=${secret}

# Lấy từ https://developers.tiktok.com → Manage apps → app của bạn.
# Để trống nếu chỉ dùng phần Shopee Affiliate.
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=

TIKTOK_SCOPES=user.info.basic,user.info.profile,user.info.stats,video.list,video.upload,video.publish
SYNC_INTERVAL_MINUTES=60
DAILY_POST_LIMIT=15
TIMEZONE=Asia/Ho_Chi_Minh

# Chỉ dùng khi chạy thử với máy chủ giả lập – để trống khi chạy thật
TIKTOK_API_BASE=
TIKTOK_AUTH_URL=
SHOPEE_API_BASE=
`;

let firstRun = false;
if (!fs.existsSync(envPath)) {
  fs.writeFileSync(envPath, TEMPLATE(crypto.randomBytes(32).toString('hex')), 'utf8');
  firstRun = true;
}
require('dotenv').config({ path: envPath });

const demo = process.env.AFF_DEMO === '1';
const val = (n) => (process.env[n] || '').trim();

if (firstRun && !demo) {
  console.log(`\n[Lần đầu chạy] Đã tạo file cấu hình: ${envPath}`);
  console.log('Hãy mở file đó bằng Notepad để đổi APP_PASSWORD và điền khóa app TikTok (nếu dùng TikTok).');
  console.log('Tài khoản Shopee Affiliate thì thêm ngay trong giao diện, không cần sửa file.\n');
}

const secret = val('APP_SECRET');
if (secret.length < 32) fatal(`APP_SECRET trong ${envPath} phải dài ít nhất 32 ký tự.`);
const password = val('APP_PASSWORD');
if (!password) fatal(`Chưa đặt APP_PASSWORD trong ${envPath}`);

const port = Number(val('PORT') || 3000);
const baseUrl = (val('BASE_URL') || `http://localhost:${port}`).replace(/\/$/, '');

module.exports = {
  isExe, appDir, envPath, demo, pauseIfExe,
  host: val('HOST') || '127.0.0.1',
  port,
  baseUrl,
  redirectUri: `${baseUrl}/auth/tiktok/callback`,
  appPassword: password,
  defaultPassword: password === 'doi-mat-khau-nay',
  appSecret: secret,
  clientKey: val('TIKTOK_CLIENT_KEY') || 'demo',
  clientSecret: val('TIKTOK_CLIENT_SECRET') || 'demo',
  scopes: val('TIKTOK_SCOPES') ||
    'user.info.basic,user.info.profile,user.info.stats,video.list,video.upload,video.publish',
  apiBase: (val('TIKTOK_API_BASE') || 'https://open.tiktokapis.com').replace(/\/$/, ''),
  authUrl: val('TIKTOK_AUTH_URL') || 'https://www.tiktok.com/v2/auth/authorize/',
  shopeeApiBase: val('SHOPEE_API_BASE') || null,
  tiktokEnabled: demo || !!(val('TIKTOK_CLIENT_KEY') && val('TIKTOK_CLIENT_SECRET')),
  syncIntervalMin: Number(val('SYNC_INTERVAL_MINUTES') || 60),
  dailyPostLimit: Number(val('DAILY_POST_LIMIT') || 15),
  dataDir: path.join(appDir, demo ? 'data-demo' : 'data'),
  uploadDir: path.join(appDir, demo ? 'data-demo' : 'data', 'uploads'),
  secureCookies: baseUrl.startsWith('https://'),
};
