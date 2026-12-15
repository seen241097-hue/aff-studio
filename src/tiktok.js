// Gọi API chính thức của TikTok (Login Kit, Display API, Content Posting API).
const fs = require('fs');
const db = require('./db');
const cfg = require('./config');
const { encrypt, decrypt } = require('./crypto');

class TikTokError extends Error {
  constructor(code, message, httpStatus) {
    super(message || code);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

// ---------- OAuth ----------

// PKCE cho ứng dụng Desktop: code_challenge = SHA256(code_verifier) dạng hex (theo tài liệu TikTok Login Kit Desktop)
function newVerifier() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = require('crypto').randomBytes(64);
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

function authorizeUrl(state, verifier) {
  const u = new URL(cfg.authUrl);
  u.searchParams.set('client_key', cfg.clientKey);
  u.searchParams.set('scope', cfg.scopes);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', cfg.redirectUri);
  u.searchParams.set('state', state);
  if (verifier) {
    u.searchParams.set('code_challenge', require('crypto').createHash('sha256').update(verifier).digest('hex'));
    u.searchParams.set('code_challenge_method', 'S256');
  }
  return u.toString();
}

async function tokenRequest(params) {
  const res = await fetch(`${cfg.apiBase}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: cfg.clientKey, client_secret: cfg.clientSecret, ...params }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const code = typeof json.error === 'string' ? json.error : json.error?.code || `http_${res.status}`;
    throw new TikTokError(code, json.error_description || json.error?.message || 'Lỗi lấy token', res.status);
  }
  return json; // access_token, expires_in, open_id, refresh_token, refresh_expires_in, scope
}

function exchangeCode(code, verifier) {
  const p = { code, grant_type: 'authorization_code', redirect_uri: cfg.redirectUri };
  if (verifier) p.code_verifier = verifier;
  return tokenRequest(p);
}

function saveTokens(accountId, t) {
  const now = Date.now();
  db.prepare(`UPDATE accounts SET access_token=?, refresh_token=?, access_expires_at=?, refresh_expires_at=?,
      scopes=?, status='connected', last_error=NULL WHERE id=?`).run(
    encrypt(t.access_token), encrypt(t.refresh_token),
    now + Number(t.expires_in || 86400) * 1000,
    now + Number(t.refresh_expires_in || 31536000) * 1000,
    t.scope || null, accountId);
}

function markNeedsReconnect(accountId, reason) {
  db.prepare(`UPDATE accounts SET status='needs_reconnect', last_error=? WHERE id=?`).run(reason, accountId);
}

// Trả về access token còn hạn, tự làm mới nếu sắp hết hạn (< 10 phút).
async function getAccessToken(accountId) {
  const acc = db.prepare('SELECT * FROM accounts WHERE id=?').get(accountId);
  if (!acc) throw new TikTokError('account_not_found', 'Không tìm thấy tài khoản');
  if (acc.status === 'needs_reconnect') throw new TikTokError('needs_reconnect', 'Tài khoản cần kết nối lại');
  if (acc.access_expires_at - Date.now() > 10 * 60 * 1000) return decrypt(acc.access_token);
  if (!acc.refresh_token || acc.refresh_expires_at < Date.now()) {
    markNeedsReconnect(accountId, 'Refresh token đã hết hạn');
    throw new TikTokError('needs_reconnect', 'Tài khoản cần kết nối lại');
  }
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(acc.refresh_token) });
    saveTokens(accountId, t);
    return t.access_token;
  } catch (e) {
    markNeedsReconnect(accountId, `Không làm mới được token: ${e.message}`);
    throw new TikTokError('needs_reconnect', 'Tài khoản cần kết nối lại');
  }
}

async function revoke(accountId) {
  const acc = db.prepare('SELECT access_token FROM accounts WHERE id=?').get(accountId);
  if (!acc?.access_token) return;
  await fetch(`${cfg.apiBase}/v2/oauth/revoke/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: cfg.clientKey, client_secret: cfg.clientSecret, token: decrypt(acc.access_token) }),
  }).catch(() => {});
}

// ---------- Gọi API có token ----------

async function api(token, method, path, body) {
  const res = await fetch(`${cfg.apiBase}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  const code = json?.error?.code;
  if (!res.ok || (code && code !== 'ok')) {
    throw new TikTokError(code || `http_${res.status}`, json?.error?.message || `HTTP ${res.status}`, res.status);
  }
  return json.data;
}

async function withToken(accountId, fn) {
  const token = await getAccessToken(accountId);
  try {
    return await fn(token);
  } catch (e) {
    if (e.code === 'access_token_invalid') {
      // thử làm mới một lần
      db.prepare('UPDATE accounts SET access_expires_at=0 WHERE id=?').run(accountId);
      const t2 = await getAccessToken(accountId);
      return fn(t2);
    }
    throw e;
  }
}

function userInfoWithToken(token) {
  const fields = 'open_id,avatar_url,display_name,username,follower_count,likes_count,video_count';
  return api(token, 'GET', `/v2/user/info/?fields=${fields}`).then((d) => d.user);
}

const userInfo = (accountId) => withToken(accountId, userInfoWithToken);

const creatorInfo = (accountId) =>
  withToken(accountId, (t) => api(t, 'POST', '/v2/post/publish/creator_info/query/', {}));

async function listVideos(accountId, maxPages = 5) {
  const fields = 'id,title,video_description,cover_image_url,share_url,duration,create_time,view_count,like_count,comment_count,share_count';
  const out = [];
  let cursor;
  for (let i = 0; i < maxPages; i++) {
    const body = { max_count: 20 };
    if (cursor) body.cursor = cursor;
    const data = await withToken(accountId, (t) => api(t, 'POST', `/v2/video/list/?fields=${fields}`, body));
    out.push(...(data.videos || []));
    if (!data.has_more) break;
    cursor = data.cursor;
  }
  return out;
}

// ---------- Đăng video ----------

const MB = 1024 * 1024;

// Quy tắc chia khúc của TikTok: <= 64MB gửi 1 khúc; lớn hơn thì khúc 10MB,
// số khúc = làm tròn xuống, phần dư gộp vào khúc cuối.
function chunkPlan(size) {
  if (size <= 64 * MB) return { chunk_size: size, total_chunk_count: 1 };
  const chunk = 10 * MB;
  return { chunk_size: chunk, total_chunk_count: Math.floor(size / chunk) };
}

async function uploadFile(uploadUrl, filePath, size, mime, plan) {
  const fd = fs.openSync(filePath, 'r');
  try {
    for (let i = 0; i < plan.total_chunk_count; i++) {
      const start = i * plan.chunk_size;
      const end = i === plan.total_chunk_count - 1 ? size - 1 : start + plan.chunk_size - 1;
      const len = end - start + 1;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mime || 'video/mp4',
          'Content-Length': String(len),
          'Content-Range': `bytes ${start}-${end}/${size}`,
        },
        body: buf,
      });
      if (![200, 201, 206].includes(res.status)) {
        const text = await res.text().catch(() => '');
        throw new TikTokError('upload_failed', `Tải khúc ${i + 1} thất bại (HTTP ${res.status}) ${text.slice(0, 200)}`);
      }
    }
  } finally {
    fs.closeSync(fd);
  }
}

// mode: 'direct' (đăng thẳng) hoặc 'draft' (gửi vào hộp nháp để bạn gắn giỏ hàng rồi đăng)
async function publishVideo(accountId, post, media, filePath) {
  const plan = chunkPlan(media.size);
  const source_info = { source: 'FILE_UPLOAD', video_size: media.size, ...plan };
  let data;
  if (post.mode === 'draft') {
    data = await withToken(accountId, (t) => api(t, 'POST', '/v2/post/publish/inbox/video/init/', { source_info }));
  } else {
    const post_info = {
      title: post.title || '',
      privacy_level: post.privacy_level,
      disable_comment: !!post.disable_comment,
      disable_duet: !!post.disable_duet,
      disable_stitch: !!post.disable_stitch,
      brand_organic_toggle: !!post.brand_organic,
      brand_content_toggle: !!post.brand_content,
      is_aigc: !!post.is_aigc,
    };
    data = await withToken(accountId, (t) => api(t, 'POST', '/v2/post/publish/video/init/', { post_info, source_info }));
  }
  await uploadFile(data.upload_url, filePath, media.size, media.mime, plan);
  return data.publish_id;
}

const fetchStatus = (accountId, publishId) =>
  withToken(accountId, (t) => api(t, 'POST', '/v2/post/publish/status/fetch/', { publish_id: publishId }));

module.exports = {
  TikTokError, authorizeUrl, exchangeCode, newVerifier, saveTokens, userInfo, userInfoWithToken,
  creatorInfo, listVideos, publishVideo, fetchStatus, revoke, chunkPlan,
};
