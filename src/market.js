// Dữ liệu sản phẩm của sàn (không phải đơn của người dùng): lưu, theo dõi theo ngày, chấm điểm tiềm năng.
const db = require('./db');
const sp = require('./shopee');

const DAY = 864e5;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TIMEZONE || 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Ghi danh sách sản phẩm; trường trống không xóa dữ liệu cũ. Mỗi ngày giữ một mốc lượt bán để tính tăng trưởng.
function save(platform, items) {
  const now = Date.now(), day = today();
  const cols = ['name', 'shop_name', 'category', 'image_url', 'link', 'offer_link', 'price', 'commission_rate', 'commission', 'sales', 'revenue', 'rating'];
  const up = db.prepare(`INSERT INTO market_products (platform, item_id, ${cols.join(', ')}, first_seen, updated_at)
    VALUES (@platform, @item_id, ${cols.map((c) => '@' + c).join(', ')}, @now, @now)
    ON CONFLICT(platform, item_id) DO UPDATE SET ${cols.map((c) => `${c}=COALESCE(excluded.${c}, ${c})`).join(', ')}, updated_at=excluded.updated_at`);
  const snap = db.prepare(`INSERT INTO market_snaps (platform, item_id, day, sales) VALUES (?,?,?,?)
    ON CONFLICT(platform, item_id, day) DO UPDATE SET sales=excluded.sales`);
  db.transaction(() => {
    for (const it of items) {
      const row = { platform, item_id: it.item_id, now };
      for (const c of cols) row[c] = it[c] ?? null;
      if (row.commission == null && row.price != null && row.commission_rate != null) row.commission = Math.round(row.price * row.commission_rate);
      up.run(row);
      if (row.sales != null) snap.run(platform, it.item_id, day, row.sales);
    }
  })();
  return items.length;
}

// Vị trí 0–1 của từng giá trị so với các sản phẩm khác (bằng nhau thì cùng vị trí)
function ranker(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  return (x) => {
    if (x == null || v.length < 5) return null;
    let lo = 0, hi = v.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] <= x) lo = m + 1; else hi = m; }
    return lo / v.length;
  };
}

const PARTS = [['sales', 'Nhu cầu (lượt bán)', 35], ['commission', 'Hoa hồng mỗi sản phẩm', 30], ['growth', 'Đà tăng lượt bán', 20], ['commission_rate', '% hoa hồng', 15]];

function list(platform) {
  const items = db.prepare('SELECT * FROM market_products WHERE platform=? ORDER BY updated_at DESC, sales DESC LIMIT 5000').all(platform);
  const from = new Date(Date.now() - 31 * DAY).toISOString().slice(0, 10);
  const snaps = new Map();
  for (const s of db.prepare('SELECT item_id, day, sales FROM market_snaps WHERE platform=? AND day>=? ORDER BY day').all(platform, from)) {
    const x = snaps.get(s.item_id);
    if (x) x.last = s; else snaps.set(s.item_id, { first: s, last: s });
  }
  for (const p of items) {
    const s = snaps.get(p.item_id);
    const days = s ? Math.round((Date.parse(s.last.day) - Date.parse(s.first.day)) / DAY) : 0;
    p.growth_days = days;
    p.growth_total = days ? s.last.sales - s.first.sales : null;
    p.growth = days ? p.growth_total / days : null; // lượt bán tăng mỗi ngày
  }
  const rank = Object.fromEntries(PARTS.map(([k]) => [k, ranker(items.map((p) => p[k]))]));
  for (const p of items) {
    let got = 0, max = 0;
    p.parts = PARTS.map(([k, label, weight]) => {
      const r = rank[k](p[k]);
      const pos = r == null ? null : k === 'growth' && p.growth <= 0 ? 0 : r;
      if (pos != null) { got += pos * weight; max += weight; }
      return { label, weight, points: pos == null ? null : Math.round(pos * weight) };
    });
    const enough = p.parts[0].points != null && (p.parts[1].points != null || p.parts[3].points != null);
    p.score = enough ? Math.round((got / max) * 100 * (p.rating && p.rating < 4 ? 0.8 : 1)) : null;
    p.hot = (rank.sales(p.sales) ?? 0) > 0.9;
    p.starred = !!p.starred;
  }
  return items;
}

// Lấy danh sách bán chạy và hoa hồng cao từ Open API Shopee
async function syncShopee(accountId) {
  const seen = new Map();
  for (const q of [{ listType: 2, sortType: 2 }, { listType: 0, sortType: 2 }, { listType: 0, sortType: 5 }]) {
    for (let page = 1; page <= 4; page++) {
      const r = await sp.searchProducts(accountId, { ...q, page, limit: 50 });
      for (const p of r.items) seen.set(p.item_id, { ...p, link: p.product_link, price: p.price_min });
      if (!r.hasNextPage) break;
    }
  }
  return save('shopee', [...seen.values()]);
}

const apiAccount = () => db.prepare(`SELECT id FROM sp_accounts WHERE app_id<>'' ORDER BY status='ok' DESC, id LIMIT 1`).get()?.id;

function start() {
  const tick = () => {
    const id = apiAccount();
    if (!id || db.prepare(`SELECT 1 FROM market_snaps WHERE platform='shopee' AND day=? LIMIT 1`).get(today())) return;
    syncShopee(id).catch((e) => console.log('[market] cập nhật sản phẩm Shopee lỗi:', e.message));
  };
  setTimeout(tick, 30e3).unref();
  setInterval(tick, 36e5).unref();
}

module.exports = { save, list, syncShopee, apiAccount, start };
