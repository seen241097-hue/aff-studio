const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Khi chạy dạng AFF-Studio.exe: dữ liệu và file cấu hình nằm cạnh file exe.
// Bản ứng dụng Windows (Electron) đặt AFF_DATA_DIR = thư mục dữ liệu của người dùng (%APPDATA%\AFF Studio)
const isExe = !!process.env.AFF_DATA_DIR;
const appDir = process.env.AFF_DATA_DIR || path.join(__dirname, '..');
// Bản ứng dụng dùng cau-hinh.txt; bản mã nguồn dùng .env
const envPath = path.join(appDir, isExe ? 'cau-hinh.txt' : '.env');

class ConfigError extends Error {}
function fatal(msg) {
  // Ứng dụng Electron sẽ hiện hộp thoại lỗi; bản dòng lệnh in ra rồi thoát
  if (isExe) throw new ConfigError(msg);
  console.error('\n[LỖI] ' + msg + '\n');
  process.exit(1);
}

const TEMPLATE = (secret) => `# ====== AFF Studio – cấu hình ======
# Có thể sửa trong ứng dụng: Cài đặt. Hoặc sửa bằng Notepad, lưu lại rồi mở lại AFF Studio.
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
const demo = process.env.AFF_DEMO === '1';
if (isExe) {
  // app.relaunch() truyền lại biến môi trường của lần chạy trước, nên file cấu hình phải được ưu tiên,
  // nếu không thì khóa/mật khẩu vừa lưu trong Cài đặt sẽ bị giá trị cũ che mất.
  // Riêng chế độ demo giữ địa chỉ máy chủ giả lập do Electron đặt.
  const keep = demo ? ['TIKTOK_API_BASE', 'TIKTOK_AUTH_URL', 'SHOPEE_API_BASE'] : [];
  for (const [k, v] of Object.entries(require('dotenv').parse(fs.readFileSync(envPath)))) {
    if (!keep.includes(k)) process.env[k] = v;
  }
} else {
  require('dotenv').config({ path: envPath });
}

const val = (n) => (process.env[n] || '').trim();

if (firstRun && !demo && !isExe) {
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

// Sửa / thêm các dòng KEY=giá trị trong file cấu hình, giữ nguyên các dòng khác
function updateEnv(values) {
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  for (const [k, v] of Object.entries(values)) {
    const clean = String(v ?? '').replace(/[\r\n]/g, '').trim();
    const re = new RegExp(`^${k}=.*$`, 'm');
    if (re.test(text)) text = text.replace(re, `${k}=${clean}`);
    else text += (text.endsWith('\n') || !text ? '' : nl) + `${k}=${clean}${nl}`;
  }
  fs.writeFileSync(envPath, text, 'utf8');
}

module.exports = {
  isExe, appDir, envPath, demo, updateEnv, firstRun, ConfigError,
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
