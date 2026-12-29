const fs = require('fs');
const path = require('path');
// SQLite tích hợp sẵn trong Node.js (không cần thư viện native → đóng gói .exe được)
const { DatabaseSync } = require('node:sqlite');
const { dataDir, uploadDir } = require('./config');

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'aff-studio.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

// Giao dịch: db.transaction(fn)(...args)
db.transaction = (fn) => (...args) => {
  db.exec('BEGIN');
  try {
    const r = fn(...args);
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
};

db.exec(`
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  open_id TEXT NOT NULL UNIQUE,
  username TEXT,
  display_name TEXT,
  avatar_url TEXT,
  group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
  scopes TEXT,
  access_token TEXT,            -- đã mã hóa
  refresh_token TEXT,           -- đã mã hóa
  access_expires_at INTEGER,    -- ms
  refresh_expires_at INTEGER,   -- ms
  status TEXT NOT NULL DEFAULT 'connected', -- connected | needs_reconnect
  last_error TEXT,
  follower_count INTEGER DEFAULT 0,
  likes_count INTEGER DEFAULT 0,
  video_count INTEGER DEFAULT 0,
  last_synced_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,       -- tên file trên đĩa
  original_name TEXT,
  mime TEXT,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media(id),
  mode TEXT NOT NULL,           -- direct | draft
  title TEXT,
  product_link TEXT,            -- sản phẩm cần gắn giỏ (TikTok không nhận qua API, chỉ để nhắc)
  product_name TEXT,
  privacy_level TEXT,
  disable_comment INTEGER DEFAULT 0,
  disable_duet INTEGER DEFAULT 0,
  disable_stitch INTEGER DEFAULT 0,
  brand_organic INTEGER DEFAULT 0,
  brand_content INTEGER DEFAULT 0,
  is_aigc INTEGER DEFAULT 0,
  scheduled_at INTEGER NOT NULL,
  -- pending_approval | scheduled | uploading | processing | needs_cart | published | failed | canceled
  status TEXT NOT NULL,
  publish_id TEXT,
  tiktok_video_id TEXT,
  error TEXT,
  attempts INTEGER DEFAULT 0,
  approved_at INTEGER,
  posted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, scheduled_at);

CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,          -- id video TikTok
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  title TEXT,
  cover_image_url TEXT,
  share_url TEXT,
  duration INTEGER,
  create_time INTEGER,          -- giây (unix)
  view_count INTEGER DEFAULT 0,
  like_count INTEGER DEFAULT 0,
  comment_count INTEGER DEFAULT 0,
  share_count INTEGER DEFAULT 0,
  updated_at INTEGER
);

-- Ảnh chụp số liệu theo ngày để vẽ biểu đồ tăng trưởng
CREATE TABLE IF NOT EXISTS daily_stats (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day TEXT NOT NULL,            -- YYYY-MM-DD
  follower_count INTEGER,
  total_views INTEGER,
  total_likes INTEGER,
  total_comments INTEGER,
  total_shares INTEGER,
  PRIMARY KEY (account_id, day)
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
-- ================= SHOPEE AFFILIATE =================
CREATE TABLE IF NOT EXISTS sp_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'vn',
  app_id TEXT NOT NULL,
  secret TEXT NOT NULL,          -- đã mã hóa
  status TEXT NOT NULL DEFAULT 'ok',  -- ok | error
  last_error TEXT,
  last_synced_at INTEGER,
  created_at INTEGER NOT NULL
);

-- Sản phẩm đã lưu khi nghiên cứu
CREATE TABLE IF NOT EXISTS sp_products (
  item_id TEXT PRIMARY KEY,
  shop_id TEXT,
  name TEXT,
  shop_name TEXT,
  image_url TEXT,
  product_link TEXT,
  offer_link TEXT,
  price_min REAL,
  price_max REAL,
  commission_rate REAL,          -- 0.1 = 10%
  commission REAL,               -- hoa hồng ước tính / sản phẩm
  sales INTEGER,
  rating REAL,
  note TEXT,
  saved_at INTEGER NOT NULL,
  updated_at INTEGER
);

-- Kế hoạch Shopee Video
CREATE TABLE IF NOT EXISTS sp_videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,     -- mã theo dõi, dùng làm subId
  account_id INTEGER REFERENCES sp_accounts(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  caption TEXT,
  item_ids TEXT,                 -- JSON mảng item_id
  planned_at INTEGER,
  status TEXT NOT NULL DEFAULT 'idea', -- idea | filming | ready | posted
  media_id INTEGER REFERENCES media(id),
  posted_url TEXT,
  posted_at INTEGER,
  created_at INTEGER NOT NULL
);

-- Link affiliate đã tạo
CREATE TABLE IF NOT EXISTS sp_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER REFERENCES sp_accounts(id) ON DELETE CASCADE,
  item_id TEXT,
  video_id INTEGER REFERENCES sp_videos(id) ON DELETE SET NULL,
  origin_url TEXT NOT NULL,
  short_link TEXT NOT NULL,
  sub_ids TEXT,                  -- JSON mảng 5 phần tử
  created_at INTEGER NOT NULL
);

-- Đơn hàng (mỗi dòng = 1 sản phẩm trong 1 đơn) từ báo cáo chuyển đổi
CREATE TABLE IF NOT EXISTS sp_orders (
  account_id INTEGER NOT NULL REFERENCES sp_accounts(id) ON DELETE CASCADE,
  conversion_key TEXT NOT NULL,  -- checkoutId/conversionId + orderId + itemId
  purchase_time INTEGER,         -- giây
  click_time INTEGER,
  order_id TEXT,
  order_status TEXT,
  item_id TEXT,
  item_name TEXT,
  image_url TEXT,
  shop_name TEXT,
  qty INTEGER,
  amount REAL,                   -- giá trị đơn (GMV)
  commission REAL,               -- hoa hồng ước tính
  utm_content TEXT,              -- các subId nối bằng '-'
  updated_at INTEGER,
  PRIMARY KEY (account_id, conversion_key)
);
CREATE INDEX IF NOT EXISTS idx_sp_orders_time ON sp_orders(purchase_time);
`);

// Đơn affiliate TikTok Shop nhập từ file báo cáo: cùng cột với sp_orders, gắn với tài khoản TikTok
db.exec(`
CREATE TABLE IF NOT EXISTS tt_orders (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversion_key TEXT NOT NULL,
  purchase_time INTEGER, click_time INTEGER, order_id TEXT, order_status TEXT, item_id TEXT, item_name TEXT, image_url TEXT,
  shop_name TEXT, qty INTEGER, amount REAL, commission REAL, utm_content TEXT, updated_at INTEGER,
  PRIMARY KEY (account_id, conversion_key)
);
CREATE INDEX IF NOT EXISTS idx_tt_orders_time ON tt_orders(purchase_time);
`);

// Sản phẩm của sàn (hot, tiềm năng) và mốc lượt bán theo ngày
db.exec(`
CREATE TABLE IF NOT EXISTS market_products (
  platform TEXT NOT NULL,        -- shopee | tiktok
  item_id TEXT NOT NULL,
  name TEXT, shop_name TEXT, category TEXT, image_url TEXT, link TEXT, offer_link TEXT,
  price REAL, commission_rate REAL, commission REAL, sales REAL, revenue REAL, rating REAL,
  starred INTEGER NOT NULL DEFAULT 0,
  first_seen INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (platform, item_id)
);
CREATE TABLE IF NOT EXISTS market_snaps (
  platform TEXT NOT NULL, item_id TEXT NOT NULL, day TEXT NOT NULL, sales REAL,
  PRIMARY KEY (platform, item_id, day)
);
`);

// Làm video: dự án theo sản phẩm và các file ảnh, clip, âm thanh, video đã xuất
db.exec(`
CREATE TABLE IF NOT EXISTS studio_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, link TEXT, platform TEXT, price REAL,
  data TEXT NOT NULL DEFAULT '{}',   -- JSON: danh sách đoạn, lời thoại, tùy chọn
  script TEXT,                       -- JSON: kịch bản đang xem
  scripts TEXT,                      -- JSON: { kiểu video: kịch bản }, mỗi kiểu giữ một bản mới nhất
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS studio_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES studio_projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                -- image | clip | music | voice | output
  filename TEXT NOT NULL, original_name TEXT, size INTEGER,
  duration REAL, width INTEGER, height INTEGER, has_audio INTEGER, ai INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_files ON studio_files(project_id, kind);
CREATE TABLE IF NOT EXISTS studio_characters (  -- nhân vật dùng lại cho nhiều video
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, look TEXT NOT NULL, outfit TEXT NOT NULL DEFAULT '',
  face TEXT, body TEXT, side TEXT,    -- tên file ảnh trong data/studio
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT);
`);

// Bổ sung cột cho cơ sở dữ liệu cũ
const cols = db.prepare('PRAGMA table_info(oauth_states)').all().map((c) => c.name);
if (!cols.includes('verifier')) db.exec('ALTER TABLE oauth_states ADD COLUMN verifier TEXT');
const postCols = db.prepare('PRAGMA table_info(posts)').all().map((c) => c.name);
for (const c of ['product_link', 'product_name']) if (!postCols.includes(c)) db.exec(`ALTER TABLE posts ADD COLUMN ${c} TEXT`);
if (!db.prepare('PRAGMA table_info(studio_projects)').all().some((c) => c.name === 'scripts')) db.exec('ALTER TABLE studio_projects ADD COLUMN scripts TEXT');

module.exports = db;
