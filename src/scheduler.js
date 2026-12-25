// Tiến trình nền: đăng bài đến giờ, theo dõi trạng thái, đồng bộ số liệu.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const db = require('./db');
const cfg = require('./config');
const tt = require('./tiktok');

const events = new EventEmitter(); // 'needs-cart': bản nháp đã vào Hộp thư TikTok, app Electron hiện thông báo
const log = (...a) => console.log(new Date().toISOString(), '[lịch]', ...a);
const DAY = 24 * 60 * 60 * 1000;

function directPostsLast24h(accountId) {
  return db.prepare(`SELECT COUNT(*) n FROM posts WHERE account_id=? AND mode='direct'
    AND status IN ('uploading','processing','published') AND posted_at > ?`).get(accountId, Date.now() - DAY).n;
}

async function runDuePosts() {
  const due = db.prepare(`SELECT * FROM posts WHERE status='scheduled' AND scheduled_at <= ?
    ORDER BY scheduled_at LIMIT 10`).all(Date.now());
  for (const post of due) {
    // giành quyền xử lý bài này (tránh chạy trùng)
    const claimed = db.prepare(`UPDATE posts SET status='uploading', attempts=attempts+1, posted_at=?
      WHERE id=? AND status='scheduled'`).run(Date.now(), post.id).changes;
    if (!claimed) continue;
    try {
      if (post.mode === 'direct' && directPostsLast24h(post.account_id) > cfg.dailyPostLimit) {
        throw new tt.TikTokError('quota', `Vượt giới hạn ${cfg.dailyPostLimit} bài/24 giờ của tài khoản`);
      }
      const media = db.prepare('SELECT * FROM media WHERE id=?').get(post.media_id);
      const filePath = path.join(cfg.uploadDir, media.filename);
      if (!fs.existsSync(filePath)) throw new tt.TikTokError('file_missing', 'Không tìm thấy file video');
      if (post.mode === 'direct') {
        // TikTok yêu cầu kiểm tra creator_info trước mỗi lần đăng
        const ci = await tt.creatorInfo(post.account_id);
        if (!ci.privacy_level_options?.includes(post.privacy_level)) {
          throw new tt.TikTokError('privacy_level_option_mismatch', 'Chế độ hiển thị không còn hợp lệ với tài khoản này');
        }
      }
      const publishId = await tt.publishVideo(post.account_id, post, media, filePath);
      db.prepare(`UPDATE posts SET status='processing', publish_id=?, error=NULL WHERE id=?`).run(publishId, post.id);
      log(`Bài #${post.id} đã tải lên, publish_id=${publishId}`);
    } catch (e) {
      const retryable = ['rate_limit_exceeded', 'internal_error'].includes(e.code) || e.httpStatus >= 500;
      if (retryable && post.attempts + 1 < 3) {
        db.prepare(`UPDATE posts SET status='scheduled', scheduled_at=?, error=? WHERE id=?`)
          .run(Date.now() + 2 * 60 * 1000, `Thử lại: ${e.message}`, post.id);
      } else {
        db.prepare(`UPDATE posts SET status='failed', error=? WHERE id=?`).run(`${e.code}: ${e.message}`, post.id);
      }
      log(`Bài #${post.id} lỗi: ${e.code} ${e.message}`);
    }
  }
}

async function pollProcessing() {
  const rows = db.prepare(`SELECT * FROM posts WHERE status='processing' AND publish_id IS NOT NULL LIMIT 20`).all();
  for (const post of rows) {
    try {
      const s = await tt.fetchStatus(post.account_id, post.publish_id);
      if (s.status === 'PUBLISH_COMPLETE') {
        const vid = (s.publicaly_available_post_id || s.publicly_available_post_id || [])[0];
        db.prepare(`UPDATE posts SET status='published', tiktok_video_id=? WHERE id=?`).run(vid ? String(vid) : null, post.id);
      } else if (s.status === 'SEND_TO_USER_INBOX') {
        db.prepare(`UPDATE posts SET status='needs_cart' WHERE id=?`).run(post.id);
        events.emit('needs-cart', { ...post, username: db.prepare('SELECT username FROM accounts WHERE id=?').get(post.account_id)?.username });
      } else if (s.status === 'FAILED') {
        db.prepare(`UPDATE posts SET status='failed', error=? WHERE id=?`).run(`TikTok: ${s.fail_reason || 'thất bại'}`, post.id);
      } else if (Date.now() - post.posted_at > 2 * 60 * 60 * 1000) {
        db.prepare(`UPDATE posts SET status='failed', error='Quá 2 giờ vẫn đang xử lý' WHERE id=?`).run(post.id);
      }
    } catch (e) {
      log(`Không lấy được trạng thái bài #${post.id}: ${e.message}`);
    }
  }
}

async function syncAccount(accountId) {
  const u = await tt.userInfo(accountId);
  db.prepare(`UPDATE accounts SET username=COALESCE(?,username), display_name=COALESCE(?,display_name),
      avatar_url=COALESCE(?,avatar_url), follower_count=?, likes_count=?, video_count=?, last_synced_at=? WHERE id=?`)
    .run(u.username || null, u.display_name || null, u.avatar_url || null,
      u.follower_count || 0, u.likes_count || 0, u.video_count || 0, Date.now(), accountId);

  let videos = [];
  try {
    videos = await tt.listVideos(accountId);
  } catch (e) {
    log(`Không đọc được danh sách video của tài khoản #${accountId}: ${e.message}`);
  }
  const up = db.prepare(`INSERT INTO videos (id, account_id, title, cover_image_url, share_url, duration, create_time,
      view_count, like_count, comment_count, share_count, updated_at)
    VALUES (@id,@account_id,@title,@cover_image_url,@share_url,@duration,@create_time,@view_count,@like_count,@comment_count,@share_count,@updated_at)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title, cover_image_url=excluded.cover_image_url, share_url=excluded.share_url,
      view_count=excluded.view_count, like_count=excluded.like_count, comment_count=excluded.comment_count,
      share_count=excluded.share_count, updated_at=excluded.updated_at`);
  const now = Date.now();
  db.transaction(() => {
    for (const v of videos) {
      up.run({
        id: String(v.id), account_id: accountId,
        title: v.title || v.video_description || '', cover_image_url: v.cover_image_url || null,
        share_url: v.share_url || null, duration: v.duration || 0, create_time: v.create_time || 0,
        view_count: v.view_count || 0, like_count: v.like_count || 0,
        comment_count: v.comment_count || 0, share_count: v.share_count || 0, updated_at: now,
      });
    }
  })();

  const tot = db.prepare(`SELECT SUM(view_count) v, SUM(like_count) l, SUM(comment_count) c, SUM(share_count) s
    FROM videos WHERE account_id=?`).get(accountId);
  const day = new Date().toISOString().slice(0, 10);
  db.prepare(`INSERT INTO daily_stats (account_id, day, follower_count, total_views, total_likes, total_comments, total_shares)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(account_id, day) DO UPDATE SET follower_count=excluded.follower_count,
    total_views=excluded.total_views, total_likes=excluded.total_likes, total_comments=excluded.total_comments,
    total_shares=excluded.total_shares`)
    .run(accountId, day, u.follower_count || 0, tot.v || 0, tot.l || 0, tot.c || 0, tot.s || 0);
}

async function syncAll() {
  const accs = db.prepare(`SELECT id FROM accounts WHERE status='connected'`).all();
  for (const a of accs) {
    try { await syncAccount(a.id); } catch (e) { log(`Đồng bộ tài khoản #${a.id} lỗi: ${e.message}`); }
  }
}

function cleanupMedia() {
  const old = db.prepare(`SELECT m.* FROM media m WHERE m.created_at < ? AND NOT EXISTS (
    SELECT 1 FROM posts p WHERE p.media_id=m.id AND p.status IN ('pending_approval','scheduled','uploading'))`)
    .all(Date.now() - 7 * DAY);
  for (const m of old) {
    try { fs.unlinkSync(path.join(cfg.uploadDir, m.filename)); } catch {}
  }
}

let busy = false;
async function tick() {
  if (busy) return;
  busy = true;
  try {
    await runDuePosts();
    await pollProcessing();
  } catch (e) {
    log('Lỗi:', e);
  } finally {
    busy = false;
  }
}

function start() {
  // bài bị kẹt khi máy chủ tắt giữa chừng
  db.prepare(`UPDATE posts SET status='scheduled' WHERE status='uploading' AND attempts < 3`).run();
  db.prepare(`UPDATE posts SET status='failed', error='Bị gián đoạn khi tải lên' WHERE status='uploading'`).run();
  setInterval(tick, 30 * 1000);
  setInterval(() => syncAll().catch(() => {}), cfg.syncIntervalMin * 60 * 1000);
  setInterval(cleanupMedia, 6 * 60 * 60 * 1000);
  setTimeout(tick, 3000);
  setTimeout(() => syncAll().catch(() => {}), 10 * 1000);
}

module.exports = { events, start, tick, syncAccount, syncAll };
