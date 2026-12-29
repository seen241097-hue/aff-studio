const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const accountScore = require('./account-score');
const cfg = require('./config');
const db = require('./db');
const { cleanLink } = require('./links');
const { qrSvg } = require('./qr');
const tt = require('./tiktok');
const scheduler = require('./scheduler');
const { sign, unsign, randomToken } = require('./crypto');
const assets = require('./assets');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(e.httpStatus && e.httpStatus < 500 ? 400 : 500).json({ error: e.message, code: e.code });
});

// ---------- Đăng nhập vào AFF Studio ----------

const COOKIE = 'aff_session';
const SESSION_DAYS = 14;

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function isLoggedIn(req) {
  const v = unsign(parseCookies(req)[COOKIE]);
  if (!v) return false;
  const exp = Number(v.split(':')[1]);
  return exp > Date.now();
}

function setSession(res) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const val = sign(`s:${exp}:${randomToken(8)}`);
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${cfg.secureCookies ? '; Secure' : ''}`);
}

// Ứng dụng Windows tự đăng nhập bằng mã ngẫu nhiên chỉ tiến trình này biết
const desktopToken = process.env.AFF_DESKTOP_TOKEN || null;
app.get('/auto-login', (req, res) => {
  const t = String(req.query.t || '');
  if (!desktopToken || t.length !== desktopToken.length ||
      !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(desktopToken))) return res.redirect('/login');
  setSession(res);
  const next = /^[a-z-]{1,30}$/.test(String(req.query.next || '')) ? req.query.next : 'accounts';
  res.redirect('/#' + next);
});
app.get('/api/ping', (req, res) => res.json({ app: 'aff-studio' }));
app.get('/favicon.svg', (req, res) => assets.send(res, 'favicon.svg'));

const loginAttempts = new Map();
app.get('/login', (req, res) => assets.send(res, 'login.html'));
app.get('/style.css', (req, res) => assets.send(res, 'style.css'));
app.post('/login', (req, res) => {
  const ip = req.ip;
  const rec = loginAttempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - rec.t > 15 * 60e3) { rec.n = 0; rec.t = Date.now(); }
  if (rec.n >= 10) return res.redirect('/login?e=locked');
  const a = crypto.createHash('sha256').update(String(req.body.password || '')).digest();
  const b = crypto.createHash('sha256').update(cfg.appPassword).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    rec.n++; loginAttempts.set(ip, rec);
    return res.redirect('/login?e=1');
  }
  loginAttempts.delete(ip);
  setSession(res);
  res.redirect('/');
});
app.post('/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.redirect('/login');
});

// ---------- TikTok trả kết quả kết nối về ----------
// Phải nằm TRƯỚC lớp kiểm tra đăng nhập: app Windows mở trang TikTok bằng trình duyệt mặc định, nơi không có phiên AFF Studio.
// An toàn vì state ngẫu nhiên, dùng một lần, hết hạn sau 15 phút và chỉ được tạo từ phiên đã đăng nhập.

function oauthPage({ ok, err }) {
  const e = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AFF Studio</title>
<link rel="stylesheet" href="/style.css"></head><body style="display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;background:var(--bg);color:var(--ink)">
<main class="panel" style="max-width:460px;text-align:center"><h1 style="font-size:22px">${ok ? 'Đã kết nối ' + e(ok) : 'Chưa kết nối được'}</h1>
<p style="line-height:1.6">${ok ? 'Bạn có thể đóng trang này và quay lại AFF Studio.' : e(err)}</p></main></body></html>`;
}

app.get('/auth/tiktok/callback', async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const finish = (r) => {
    if (isLoggedIn(req)) return res.redirect('/#accounts?' + new URLSearchParams(r));
    res.status(r.ok ? 200 : 400).send(oauthPage(r));
  };
  const st = state && db.prepare('DELETE FROM oauth_states WHERE state=? RETURNING created_at, verifier').get(String(state));
  if (!st || Date.now() - st.created_at > 15 * 60e3) return finish({ err: 'Phiên kết nối đã hết hạn hoặc đã dùng rồi. Hãy quay lại AFF Studio và bấm kết nối lại.' });
  if (error) return finish({ err: String(error_description || error) });
  try {
    const t = await tt.exchangeCode(String(code), st.verifier);
    const u = await tt.userInfoWithToken(t.access_token);
    const existing = db.prepare('SELECT id FROM accounts WHERE open_id=?').get(t.open_id);
    let id = existing?.id;
    if (!id) {
      id = db.prepare(`INSERT INTO accounts (open_id, created_at) VALUES (?,?)`).run(t.open_id, Date.now()).lastInsertRowid;
    }
    db.prepare(`UPDATE accounts SET username=?, display_name=?, avatar_url=?, follower_count=?, likes_count=?, video_count=? WHERE id=?`)
      .run(u.username || null, u.display_name || null, u.avatar_url || null, u.follower_count || 0, u.likes_count || 0, u.video_count || 0, id);
    tt.saveTokens(id, t);
    scheduler.syncAccount(id).catch(() => {});
    finish({ ok: u.display_name || u.username || 'tài khoản' });
  } catch (e) {
    console.error('OAuth lỗi:', e);
    finish({ err: 'Không kết nối được: ' + e.message });
  }
});

app.use((req, res, next) => {
  if (isLoggedIn(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Chưa đăng nhập' });
  res.redirect('/login');
});

// Chặn gọi API từ trang khác: mọi thao tác thay đổi phải có header này
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-AFF') !== '1') return res.status(403).json({ error: 'Thiếu header bảo vệ' });
  next();
});

app.get(['/app.js', '/shopee.js', '/top.js', '/account.js', '/studio.js', '/index.html'], (req, res) => assets.send(res, req.path.slice(1)));

// ---------- Kết nối tài khoản TikTok (OAuth) ----------

app.get('/auth/tiktok', (req, res) => {
  if (!cfg.tiktokEnabled) {
    return res.redirect('/#accounts?err=' + encodeURIComponent('Chưa điền TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET trong file cấu hình'));
  }
  const state = randomToken(24);
  db.prepare('DELETE FROM oauth_states WHERE created_at < ?').run(Date.now() - 15 * 60e3);
  const verifier = tt.newVerifier();
  db.prepare('INSERT INTO oauth_states (state, created_at, verifier) VALUES (?,?,?)').run(state, Date.now(), verifier);
  res.redirect(tt.authorizeUrl(state, verifier));
});

// ---------- API: Shopee Affiliate ----------
app.use('/api/sp', require('./shopee-routes'));
app.use('/api/top', require('./top-routes'));
app.use('/api/market', require('./market-routes'));
app.use('/api/studio', require('./studio-routes'));

app.get('/api/config', (req, res) => res.json({ tiktokEnabled: cfg.tiktokEnabled, demo: cfg.demo, redirectUri: cfg.redirectUri,
  desktop: cfg.isExe, version: require('../package.json').version }));

// Thanh trạng thái trên cùng
app.get('/api/status', wrap((req, res) => {
  const now = Date.now();
  const tt = db.prepare(`SELECT COUNT(*) n, SUM(status='connected') ok, MAX(last_synced_at) synced FROM accounts`).get();
  const sp = db.prepare(`SELECT COUNT(*) n, SUM(status='ok') ok, MAX(last_synced_at) synced FROM sp_accounts`).get();
  const q = db.prepare(`SELECT SUM(status='pending_approval') pending, SUM(status IN ('scheduled')) scheduled,
    SUM(status IN ('uploading','processing')) running, SUM(status='needs_cart') cart, SUM(status='failed') failed FROM posts`).get();
  const next = db.prepare(`SELECT MIN(scheduled_at) t FROM posts WHERE status='scheduled'`).get().t;
  const posted24 = db.prepare(`SELECT COUNT(*) n FROM posts WHERE status='published' AND posted_at > ?`).get(now - 864e5).n;
  res.json({ tiktok: tt, shopee: sp, queue: q, nextPostAt: next, posted24, now });
}));

// Cài đặt (sửa file cấu hình từ giao diện)
const SETTING_KEYS = ['BASE_URL', 'PORT', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'SYNC_INTERVAL_MINUTES', 'DAILY_POST_LIMIT', 'TIMEZONE'];
app.get('/api/settings', wrap((req, res) => {
  const v = (k) => (process.env[k] || '').trim();
  res.json({
    BASE_URL: cfg.baseUrl, PORT: cfg.port, TIKTOK_CLIENT_KEY: v('TIKTOK_CLIENT_KEY'),
    TIKTOK_CLIENT_SECRET_SET: !!v('TIKTOK_CLIENT_SECRET'), SYNC_INTERVAL_MINUTES: cfg.syncIntervalMin,
    DAILY_POST_LIMIT: cfg.dailyPostLimit, TIMEZONE: v('TIMEZONE') || 'Asia/Ho_Chi_Minh',
    defaultPassword: cfg.defaultPassword, envPath: cfg.envPath, dataDir: cfg.dataDir, redirectUri: cfg.redirectUri, desktop: cfg.isExe,
  });
}));
app.post('/api/settings', wrap((req, res) => {
  const b = req.body || {};
  const out = {};
  for (const k of SETTING_KEYS) {
    if (b[k] === undefined) continue;
    if (k === 'TIKTOK_CLIENT_SECRET' && !b[k]) continue; // để trống = giữ nguyên
    out[k] = String(b[k]).trim().slice(0, 300);
  }
  if (out.PORT && !/^\d{2,5}$/.test(out.PORT)) return res.status(400).json({ error: 'Cổng không hợp lệ' });
  if (out.BASE_URL && !/^https?:\/\/[^\s]+$/.test(out.BASE_URL)) return res.status(400).json({ error: 'BASE_URL phải bắt đầu bằng http:// hoặc https://' });
  if (b.new_password) {
    if (String(b.new_password).length < 6) return res.status(400).json({ error: 'Mật khẩu mới cần ít nhất 6 ký tự' });
    out.APP_PASSWORD = String(b.new_password);
  }
  cfg.updateEnv(out);
  res.json({ ok: true, restartNeeded: true });
}));

// ---------- API: tài khoản & nhóm ----------

function publicAccount(a) {
  const posted = db.prepare(`SELECT COUNT(*) n FROM posts WHERE account_id=? AND mode='direct'
    AND status IN ('uploading','processing','published') AND posted_at > ?`).get(a.id, Date.now() - 864e5).n;
  const views7 = db.prepare(`SELECT COALESCE(SUM(view_count),0) v FROM videos WHERE account_id=? AND create_time > ?`)
    .get(a.id, Math.floor(Date.now() / 1000) - 7 * 86400).v;
  return {
    id: a.id, username: a.username, display_name: a.display_name, avatar_url: a.avatar_url,
    group_id: a.group_id, group_name: a.group_name, status: a.status, last_error: a.last_error,
    follower_count: a.follower_count, likes_count: a.likes_count, video_count: a.video_count,
    access_expires_at: a.access_expires_at, refresh_expires_at: a.refresh_expires_at,
    last_synced_at: a.last_synced_at, created_at: a.created_at, posts_24h: posted, views_7d: views7, scopes: a.scopes,
  };
}

app.get('/api/accounts', wrap((req, res) => {
  const rows = db.prepare(`SELECT a.*, g.name group_name FROM accounts a LEFT JOIN groups g ON g.id=a.group_id
    ORDER BY a.created_at`).all();
  res.json({ accounts: rows.map((a) => { const s = accountScore.score(a); return { ...publicAccount(a), score: s.total, grade: s.grade }; }), daily_limit: cfg.dailyPostLimit });
}));

app.get('/api/accounts/:id/detail', wrap((req, res) => {
  const a = db.prepare('SELECT a.*, g.name group_name FROM accounts a LEFT JOIN groups g ON g.id=a.group_id WHERE a.id=?').get(Number(req.params.id));
  if (!a) return res.status(404).json({ error: 'Không tìm thấy tài khoản' });
  res.json({ account: publicAccount(a), ...accountScore.detail(a) });
}));

app.patch('/api/accounts/:id', wrap((req, res) => {
  const gid = req.body.group_id ? Number(req.body.group_id) : null;
  db.prepare('UPDATE accounts SET group_id=? WHERE id=?').run(gid, Number(req.params.id));
  res.json({ ok: true });
}));

app.delete('/api/accounts/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await tt.revoke(id);
  db.prepare('DELETE FROM accounts WHERE id=?').run(id);
  res.json({ ok: true });
}));

app.post('/api/accounts/:id/sync', wrap(async (req, res) => {
  await scheduler.syncAccount(Number(req.params.id));
  res.json({ ok: true });
}));

app.get('/api/accounts/:id/creator-info', wrap(async (req, res) => {
  res.json(await tt.creatorInfo(Number(req.params.id)));
}));

app.get('/api/groups', wrap((req, res) => res.json({ groups: db.prepare('SELECT * FROM groups ORDER BY name').all() })));
app.post('/api/groups', wrap((req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: 'Tên nhóm trống' });
  db.prepare('INSERT OR IGNORE INTO groups (name) VALUES (?)').run(name);
  res.json({ ok: true });
}));
app.delete('/api/groups/:id', wrap((req, res) => {
  db.prepare('DELETE FROM groups WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
}));

// ---------- API: video & bài đăng ----------

const ALLOWED = { 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };
const upload = multer({
  storage: multer.diskStorage({
    destination: cfg.uploadDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${randomToken(6)}${ALLOWED[file.mimetype] || '.mp4'}`),
  }),
  limits: { fileSize: 4 * 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, !!ALLOWED[file.mimetype]),
});

app.post('/api/media', upload.single('video'), wrap((req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Chỉ nhận video MP4, MOV hoặc WebM' });
  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8'); // multer đọc tên file dạng latin1
  const id = db.prepare(`INSERT INTO media (filename, original_name, mime, size, created_at) VALUES (?,?,?,?,?)`)
    .run(req.file.filename, name, req.file.mimetype, req.file.size, Date.now()).lastInsertRowid;
  res.json({ id, size: req.file.size, name });
}));

app.get('/api/media/:id/file', wrap((req, res) => {
  const m = db.prepare('SELECT * FROM media WHERE id=?').get(Number(req.params.id));
  if (!m) return res.status(404).end();
  const p = path.join(cfg.uploadDir, m.filename);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.type(m.mime).sendFile(p);
}));

const PRIVACY = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'];

app.post('/api/posts', wrap((req, res) => {
  const b = req.body;
  const media = db.prepare('SELECT id FROM media WHERE id=?').get(Number(b.media_id));
  if (!media) return res.status(400).json({ error: 'Chưa có video' });
  const mode = b.mode === 'direct' ? 'direct' : 'draft';
  const when = Number(b.scheduled_at) || Date.now();
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return res.status(400).json({ error: 'Chưa chọn tài khoản' });
  if (mode === 'direct' && !b.consent) return res.status(400).json({ error: 'Cần xác nhận đồng ý trước khi đăng' });
  const title = String(b.title || '').slice(0, 2200);
  let link;
  try { link = cleanLink(b.product_link); } catch (e) { return res.status(400).json({ error: e.message }); }
  const product = String(b.product_name || '').trim().slice(0, 100) || null;
  const ins = db.prepare(`INSERT INTO posts (account_id, media_id, mode, title, privacy_level, disable_comment, disable_duet,
      disable_stitch, brand_organic, brand_content, is_aigc, scheduled_at, status, created_at, product_link, product_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending_approval',?,?,?)`);
  // kiểm tra hết trước, rồi mới lưu (không lưu dở dang)
  for (const it of items) {
    if (!db.prepare('SELECT id FROM accounts WHERE id=?').get(Number(it.account_id))) {
      return res.status(400).json({ error: 'Có tài khoản không tồn tại' });
    }
    if (mode === 'direct') {
      if (!PRIVACY.includes(it.privacy_level)) return res.status(400).json({ error: 'Mỗi tài khoản cần chọn ai được xem' });
      if (b.brand_content && it.privacy_level === 'SELF_ONLY') {
        return res.status(400).json({ error: 'Nội dung hợp tác có trả phí không thể để "Chỉ mình tôi"' });
      }
    }
  }
  const ids = db.transaction(() => items.map((it) => ins.run(Number(it.account_id), media.id, mode, title,
    mode === 'direct' ? it.privacy_level : null,
    it.disable_comment ? 1 : 0, it.disable_duet ? 1 : 0, it.disable_stitch ? 1 : 0,
    b.brand_organic ? 1 : 0, b.brand_content ? 1 : 0, b.is_aigc ? 1 : 0, when, Date.now(), link, product).lastInsertRowid))();
  res.json({ ok: true, ids });
}));

app.get('/api/posts', wrap((req, res) => {
  const from = Number(req.query.from) || Date.now() - 7 * 864e5;
  const to = Number(req.query.to) || Date.now() + 30 * 864e5;
  const rows = db.prepare(`SELECT p.*, a.username, a.display_name, m.original_name, m.size
    FROM posts p JOIN accounts a ON a.id=p.account_id JOIN media m ON m.id=p.media_id
    WHERE (p.scheduled_at BETWEEN ? AND ?) OR p.status IN ('pending_approval','failed','needs_cart','processing')
    ORDER BY p.scheduled_at`).all(from, to);
  res.json({ posts: rows });
}));

function setStatus(id, from, to, extra = '') {
  return db.prepare(`UPDATE posts SET status=?${extra} WHERE id=? AND status IN (${from.map(() => '?').join(',')})`)
    .run(to, id, ...from).changes;
}

app.post('/api/posts/:id/approve', wrap((req, res) => {
  const n = db.prepare(`UPDATE posts SET status='scheduled', approved_at=? WHERE id=? AND status='pending_approval'`)
    .run(Date.now(), Number(req.params.id)).changes;
  res.json({ ok: n > 0 });
}));
app.post('/api/posts/approve-all', wrap((req, res) => {
  const n = db.prepare(`UPDATE posts SET status='scheduled', approved_at=? WHERE status='pending_approval'`).run(Date.now()).changes;
  res.json({ ok: true, count: n });
}));
app.post('/api/posts/:id/cancel', wrap((req, res) => {
  res.json({ ok: setStatus(Number(req.params.id), ['pending_approval', 'scheduled', 'failed'], 'canceled') > 0 });
}));
app.post('/api/posts/:id/cart-done', wrap((req, res) => {
  res.json({ ok: setStatus(Number(req.params.id), ['needs_cart'], 'published') > 0 });
}));
app.post('/api/qr', wrap((req, res) => {
  try { res.json({ svg: qrSvg(req.body.text) }); } catch (e) { res.status(e.httpStatus || 500).json({ error: e.message }); }
}));
// Sản phẩm cần gắn: thêm hoặc sửa được cả khi bài đã lên lịch, không phải duyệt lại vì không đổi nội dung gửi TikTok
app.post('/api/posts/:id/product', wrap((req, res) => {
  let link;
  try { link = cleanLink(req.body.product_link); } catch (e) { return res.status(400).json({ error: e.message }); }
  const n = db.prepare(`UPDATE posts SET product_link=?, product_name=? WHERE id=? AND status NOT IN ('published','canceled')`)
    .run(link, String(req.body.product_name || '').trim().slice(0, 100) || null, Number(req.params.id)).changes;
  if (!n) return res.status(404).json({ error: 'Bài này không còn sửa được' });
  res.json({ ok: true });
}));
app.post('/api/posts/:id/reschedule', wrap((req, res) => {
  const when = Number(req.body.scheduled_at);
  if (!when) return res.status(400).json({ error: 'Thiếu thời gian' });
  const n = db.prepare(`UPDATE posts SET scheduled_at=?, status='pending_approval', error=NULL, attempts=0
    WHERE id=? AND status IN ('pending_approval','scheduled','failed')`).run(when, Number(req.params.id)).changes;
  res.json({ ok: n > 0 });
}));

// ---------- API: phân tích ----------

const TZ = process.env.TIMEZONE || 'Asia/Ho_Chi_Minh';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', hour12: false });

app.get('/api/analytics', wrap((req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 7, 1), 365);
  const accountId = req.query.account_id ? Number(req.query.account_id) : null;
  const since = Math.floor(Date.now() / 1000) - days * 86400;
  const prevSince = since - days * 86400;
  const accFilter = accountId ? 'AND v.account_id=?' : '';
  const args = (s, e) => (accountId ? [s, e, accountId] : [s, e]);

  const agg = (s, e) => db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(view_count),0) views, COALESCE(SUM(like_count),0) likes,
    COALESCE(SUM(comment_count),0) comments, COALESCE(SUM(share_count),0) shares FROM videos v
    WHERE create_time > ? AND create_time <= ? ${accFilter}`).get(...args(s, e));
  const now = Math.floor(Date.now() / 1000);
  const cur = agg(since, now);
  const prev = agg(prevSince, since);

  // lượt xem tăng theo ngày (từ ảnh chụp số liệu hằng ngày)
  const sinceDay = dayFmt.format(new Date((since - 86400) * 1000));
  const snaps = db.prepare(`SELECT day, SUM(total_views) views, SUM(follower_count) followers FROM daily_stats
    WHERE day >= ? ${accountId ? 'AND account_id=?' : ''} GROUP BY day ORDER BY day`).all(...(accountId ? [sinceDay, accountId] : [sinceDay]));
  const daily = [];
  for (let i = 1; i < snaps.length; i++) {
    daily.push({ day: snaps[i].day, views: Math.max(0, snaps[i].views - snaps[i - 1].views),
      new_followers: snaps[i].followers - snaps[i - 1].followers });
  }

  const byAccount = db.prepare(`SELECT a.id, a.username, a.display_name, COALESCE(SUM(v.view_count),0) views, COUNT(v.id) videos
    FROM accounts a LEFT JOIN videos v ON v.account_id=a.id AND v.create_time > ?
    ${accountId ? 'WHERE a.id=?' : ''} GROUP BY a.id ORDER BY views DESC`).all(...(accountId ? [since, accountId] : [since]));

  const top = db.prepare(`SELECT v.*, a.username FROM videos v JOIN accounts a ON a.id=v.account_id
    WHERE v.create_time > ? ${accountId ? 'AND v.account_id=?' : ''} ORDER BY v.view_count DESC LIMIT 10`)
    .all(...(accountId ? [since, accountId] : [since]));

  // khung giờ đăng hiệu quả (90 ngày gần nhất)
  const hv = db.prepare(`SELECT create_time, view_count FROM videos v WHERE create_time > ? ${accountId ? 'AND account_id=?' : ''}`)
    .all(...(accountId ? [now - 90 * 86400, accountId] : [now - 90 * 86400]));
  const rows = ['T2–T4', 'T5–T6', 'T7–CN'];
  const cols = ['6–11h', '11–14h', '14–18h', '18–21h', '21–24h'];
  const cell = rows.map(() => cols.map(() => ({ sum: 0, n: 0 })));
  const wdRow = { Mon: 0, Tue: 0, Wed: 0, Thu: 1, Fri: 1, Sat: 2, Sun: 2 };
  for (const v of hv) {
    const p = Object.fromEntries(partsFmt.formatToParts(new Date(v.create_time * 1000)).map((x) => [x.type, x.value]));
    const h = Number(p.hour) % 24;
    const c = h >= 6 && h < 11 ? 0 : h < 14 && h >= 11 ? 1 : h < 18 && h >= 14 ? 2 : h < 21 && h >= 18 ? 3 : h >= 21 ? 4 : -1;
    if (c < 0) continue;
    const r = wdRow[p.weekday];
    cell[r][c].sum += v.view_count; cell[r][c].n++;
  }
  const heat = cell.map((r) => r.map((x) => (x.n ? Math.round(x.sum / x.n) : null)));

  res.json({ days, kpi: { current: cur, previous: prev }, daily, byAccount, top, heat: { rows, cols, values: heat } });
}));

app.get('*', (req, res) => assets.send(res, 'index.html'));

function start() {
  return new Promise((resolve, reject) => {
    const srv = app.listen(cfg.port, cfg.host, () => {
      srv.port = srv.address().port;
      console.log(`AFF Studio đang chạy tại ${cfg.baseUrl} (cổng ${cfg.port})`);
      console.log(`Redirect URI cần khai báo trên TikTok: ${cfg.redirectUri}`);
      scheduler.start();
      require('./shopee').start();
      require('./market').start();
      resolve(srv);
    });
    srv.once('error', reject);
  });
}

module.exports = { start };
