// AFF Studio – ứng dụng Windows (Electron)
'use strict';
const { app, BrowserWindow, Tray, Menu, dialog, ipcMain, shell, nativeImage, session } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DEMO = process.argv.includes('--demo');
const SMOKE = process.argv.includes('--smoke-test'); // dùng khi build: tự kiểm tra rồi thoát

app.setAppUserModelId('vn.affstudio.app');
if (DEMO) app.setPath('userData', path.join(app.getPath('appData'), 'AFF Studio Demo'));
if (!SMOKE && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const dataDir = app.getPath('userData');
const token = crypto.randomBytes(24).toString('hex');
process.env.AFF_DATA_DIR = dataDir;
process.env.AFF_DESKTOP_TOKEN = token;
const ICON = path.join(__dirname, 'icon.png');

let win = null;
let tray = null;
let quitting = false;
let baseUrl = null;
let appCfg = null;
const accountWindows = new Map();

// Ghi log ra file (ứng dụng không có cửa sổ dòng lệnh)
const logFile = path.join(dataDir, 'aff-studio.log');
fs.mkdirSync(dataDir, { recursive: true });
try { if (fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, logFile + '.old'); } catch {}
const logStream = fs.createWriteStream(logFile, { flags: 'a' });
for (const lvl of ['log', 'warn', 'error']) {
  const orig = console[lvl].bind(console);
  console[lvl] = (...a) => {
    orig(...a);
    logStream.write(`${new Date().toISOString()} ${lvl.toUpperCase()} ${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`);
  };
}

async function startBackend() {
  // Ẩn cảnh báo SQLite thử nghiệm
  const emit = process.emitWarning;
  process.emitWarning = (w, ...a) => ((typeof w === 'string' ? w : w?.message || '').includes('SQLite') ? undefined : emit.call(process, w, ...a));
  if (DEMO) {
    process.env.AFF_DEMO = '1';
    process.env.TIKTOK_API_BASE = 'http://127.0.0.1:4000';
    process.env.TIKTOK_AUTH_URL = 'http://127.0.0.1:4000/v2/auth/authorize/';
    process.env.SHOPEE_API_BASE = 'http://127.0.0.1:4000/shopee/graphql';
    await require('../src/mock-server').start(4000);
  }
  const cfg = require('../src/config');
  const srv = await require('../src/server').start();
  baseUrl = `http://localhost:${srv.port}`;
  return cfg;
}

function createWindow(cfg) {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640,
    title: DEMO ? 'AFF Studio – Dùng thử' : 'AFF Studio',
    icon: ICON,
    backgroundColor: '#0B1120',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  // Cửa sổ đã đóng hẳn thì bỏ tham chiếu, lần mở sau sẽ tạo cửa sổ mới
  win.on('closed', () => { win = null; });
  const first = cfg.firstRun && !DEMO ? 'settings' : 'accounts';
  win.loadURL(`${baseUrl}/auto-login?t=${token}&next=${first}`);
  win.once('ready-to-show', () => win.show());

  // Liên kết ra ngoài mở bằng trình duyệt mặc định; trang của app vẫn ở trong app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(baseUrl)) return { action: 'allow' };
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const ok = url.startsWith(baseUrl) || url.startsWith('http://127.0.0.1:4000/');
    if (!ok) { e.preventDefault(); shell.openExternal(url); }
  });
  // Kết nối TikTok (OAuth) làm trọn trong trình duyệt mặc định: có sẵn phiên TikTok, đăng nhập bằng Google/QR được
  win.webContents.on('will-redirect', (e, url) => {
    if (/^https:\/\/(www\.)?tiktok\.com\//.test(url)) { e.preventDefault(); shell.openExternal(url); }
  });

  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question', title: 'AFF Studio',
      message: 'Thu nhỏ AFF Studio xuống khay hệ thống?',
      detail: 'Khi chạy dưới khay (góc phải thanh taskbar), các bài đã hẹn giờ vẫn được đăng và số liệu vẫn được đồng bộ.\nNếu thoát hẳn, bài hẹn giờ sẽ không được đăng cho tới khi bạn mở lại.',
      buttons: ['Chạy dưới khay', 'Thoát hẳn', 'Hủy'], defaultId: 0, cancelId: 2, noLink: true,
    });
    if (choice === 0) { win.hide(); showTrayTip(); }
    // Thoát ở lượt sau: gọi app.quit() ngay trong sự kiện close đã chặn có thể làm việc thoát bị hủy giữa chừng
    if (choice === 1) { quitting = true; setImmediate(() => app.quit()); }
  });
}

let tipShown = false;
function showTrayTip() {
  if (tipShown || !tray || process.platform !== 'win32') return;
  tipShown = true;
  tray.displayBalloon({ title: 'AFF Studio vẫn đang chạy', content: 'Bấm vào biểu tượng dưới khay để mở lại.', iconType: 'info' });
}

function showWindow() {
  if (!baseUrl || quitting) return;
  if (!win || win.isDestroyed()) { createWindow(appCfg); win.once('ready-to-show', () => win?.focus()); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('AFF Studio');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mở AFF Studio', click: showWindow },
    { type: 'separator' },
    { label: 'Thoát hẳn', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

// ---------- Trình duyệt riêng cho từng tài khoản ----------
// Mỗi tài khoản có phiên đăng nhập riêng (cookie riêng) lưu trên máy, để bạn tự thao tác thủ công.
const ALLOWED_START = /^https:\/\/([a-z0-9-]+\.)*(tiktok\.com|tiktokshop\.com|shopee\.(vn|sg|co\.th|com\.my|ph|co\.id|tw|com\.br)|shp\.ee)\//i;

ipcMain.handle('open-account', (e, { key, title, url }) => {
  if (!/^[a-z0-9-]{1,40}$/.test(String(key)) || !ALLOWED_START.test(String(url))) return false;
  const existing = accountWindows.get(key);
  if (existing && !existing.isDestroyed()) { existing.show(); existing.focus(); return true; }
  const w = new BrowserWindow({
    width: 1280, height: 860, title: `${title} – AFF Studio`, icon: ICON, autoHideMenuBar: true, parent: undefined,
    webPreferences: { partition: `persist:acc-${key}`, contextIsolation: true, sandbox: true },
  });
  w.removeMenu();
  w.webContents.setWindowOpenHandler(({ url: u }) => {
    if (/^https?:\/\//.test(u)) w.loadURL(u);
    return { action: 'deny' };
  });
  w.on('page-title-updated', (ev, t) => { ev.preventDefault(); w.setTitle(`${title} · ${t}`); });
  w.loadURL(url);
  w.on('closed', () => accountWindows.delete(key));
  accountWindows.set(key, w);
  return true;
});

// ---------- Lấy ảnh sản phẩm: người dùng tự mở trang, app chỉ đọc các ảnh đang hiện trên trang đó ----------
let grabWin = null;
ipcMain.handle('grab-open', (e, url) => {
  if (!ALLOWED_START.test(String(url))) return false;
  if (grabWin && !grabWin.isDestroyed()) {
    if (grabWin.startUrl !== url) { grabWin.startUrl = url; grabWin.loadURL(url).catch(() => {}); }
    grabWin.show(); grabWin.focus(); return true;
  }
  grabWin = new BrowserWindow({
    width: 1100, height: 820, title: 'Trang sản phẩm – AFF Studio', icon: ICON, autoHideMenuBar: true,
    webPreferences: { partition: 'persist:shop-view', contextIsolation: true, sandbox: true },
  });
  grabWin.startUrl = url;
  grabWin.removeMenu();
  grabWin.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:\/\//.test(u)) grabWin.loadURL(u).catch(() => {}); return { action: 'deny' }; });
  grabWin.on('closed', () => { grabWin = null; });
  grabWin.loadURL(url).catch(() => {}); // lỗi mạng đã hiện ngay trong cửa sổ
  return true;
});
const GRAB_JS = `(() => {
  const out = new Map();
  const add = (u, area) => {
    if (!/^https:/.test(u || '')) return;
    if (/susercontent\\.com/.test(u)) { u = u.replace(/@resize[^/?]*/, '').replace(/_tn$/, ''); area = Math.max(area, 90000); }
    if (area >= 40000 && !/\\.svg/.test(u)) out.set(u, Math.max(area, out.get(u) || 0));
  };
  const meta = (p) => document.querySelector('meta[property="' + p + '"]')?.content || '';
  add(meta('og:image'), 1e7);
  for (const i of document.images) if (i.getBoundingClientRect().width >= 40) add(i.currentSrc || i.src, i.naturalWidth * i.naturalHeight);
  return { title: (document.querySelector('h1')?.innerText || meta('og:title') || '').trim().slice(0, 300), images: [...out.keys()].slice(0, 40) };
})()`;
ipcMain.handle('grab-read', async () => {
  if (!grabWin || grabWin.isDestroyed()) return null;
  try {
    const r = await grabWin.webContents.executeJavaScript(GRAB_JS);
    return { title: String(r?.title || '').slice(0, 300), images: (Array.isArray(r?.images) ? r.images : []).filter((u) => typeof u === 'string' && u.startsWith('https://')).slice(0, 40) };
  } catch { return null; }
});
ipcMain.handle('grab-close', () => { grabWin?.close(); });

ipcMain.handle('clear-account', async (e, { key }) => {
  if (!/^[a-z0-9-]{1,40}$/.test(String(key))) return false;
  accountWindows.get(key)?.close();
  await session.fromPartition(`persist:acc-${key}`).clearStorageData();
  return true;
});

ipcMain.handle('open-demo', () => {
  const { spawn } = require('child_process');
  const args = app.isPackaged ? ['--demo'] : [app.getAppPath(), '--demo'];
  spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
  return true;
});
ipcMain.handle('relaunch', () => { quitting = true; app.relaunch(); app.exit(0); });
ipcMain.handle('open-data-folder', () => shell.openPath(dataDir));
ipcMain.handle('app-info', () => ({ version: app.getVersion(), dataDir, demo: DEMO }));

// ---------- Khởi động ----------

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (quitting) app.quit(); /* nếu không thì giữ chạy dưới khay */ });

app.whenReady().then(async () => {
  let cfg;
  try {
    cfg = await startBackend();
  } catch (e) {
    console.error(e);
    const msg = e.code === 'EADDRINUSE'
      ? `Cổng ${e.port} đang bị chương trình khác dùng.\nMở file cấu hình và đổi PORT:\n${path.join(dataDir, 'cau-hinh.txt')}`
      : (e.message || String(e));
    if (SMOKE) { console.error('SMOKE FAIL', msg); app.exit(1); return; }
    dialog.showErrorBox('AFF Studio không khởi động được', msg);
    app.exit(1);
    return;
  }
  if (SMOKE) return smokeTest();
  appCfg = cfg;
  createTray();
  createWindow(cfg);
});

// Kiểm tra tự động khi build: gọi vài API rồi thoát với mã 0 nếu ổn
async function smokeTest() {
  const out = (m) => { console.log(m); fs.appendFileSync(path.join(dataDir, 'smoke.txt'), m + '\n'); };
  try {
    const cookie = await new Promise((resolve, reject) => {
      require('http').get(`${baseUrl}/auto-login?t=${token}`, (r) => {
        r.resume();
        const c = ((r.headers['set-cookie'] || [])[0] || '').split(';')[0];
        c.startsWith('aff_session=') ? resolve(c) : reject(new Error('auto-login không trả cookie (HTTP ' + r.statusCode + ')'));
      }).on('error', reject);
    });
    const h = { cookie, 'X-AFF': '1', 'Content-Type': 'application/json' };
    const st = await (await fetch(`${baseUrl}/api/status`, { headers: h })).json();
    out('status ok: ' + JSON.stringify(st.queue));
    if (DEMO) {
      const a = await (await fetch(`${baseUrl}/api/sp/accounts`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'CI', region: 'vn', app_id: '1', secret: 'demo' }) })).json();
      if (!a.ok) throw new Error('thêm tài khoản Shopee lỗi: ' + JSON.stringify(a));
      const s = await (await fetch(`${baseUrl}/api/sp/search?account_id=${a.id}&keyword=serum`, { headers: h })).json();
      out(`shopee search: ${s.items.length} sản phẩm`);
      if (!s.items.length) throw new Error('không tìm được sản phẩm');
    }
    await require('../src/ffmpeg').selfTest();
    out('ffmpeg ok');
    const page = await (await fetch(`${baseUrl}/`, { headers: h })).text();
    if (!page.includes('AFF Studio')) throw new Error('trang chính không tải được');
    out('SMOKE OK');
    app.exit(0);
  } catch (e) {
    out('SMOKE FAIL ' + e.message);
    app.exit(1);
  }
}
