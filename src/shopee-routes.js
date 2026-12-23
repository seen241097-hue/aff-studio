// API cho phần Shopee Affiliate (gắn vào /api/sp)
const express = require('express');
const db = require('./db');
const sp = require('./shopee');
const csv = require('./shopee-import');

const r = express.Router();
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error('[shopee]', e.message);
  res.status(e.httpStatus || 500).json({ error: e.message, code: e.code });
});

const DAY = 86400;
const TZ = process.env.TIMEZONE || 'Asia/Ho_Chi_Minh';
const SHOPEE_URL = /^https?:\/\/([a-z0-9-]+\.)*(shopee\.(vn|sg|com\.my|co\.th|ph|co\.id|tw|com\.br)|shp\.ee)\//i;
const accountRow = (id) => db.prepare('SELECT id, app_id, region FROM sp_accounts WHERE id=?').get(Number(id));
const nowSec = () => Math.floor(Date.now() / 1000);

// ---------- Tài khoản ----------

r.get('/accounts', wrap((req, res) => {
  const rows = db.prepare(`SELECT id, name, region, app_id, status, last_error, last_synced_at, created_at FROM sp_accounts ORDER BY id`).all();
  const since = nowSec() - 30 * DAY;
  const stat = db.prepare(`SELECT COUNT(DISTINCT order_id) orders, COALESCE(SUM(commission),0) commission
    FROM sp_orders WHERE account_id=? AND purchase_time > ? AND COALESCE(order_status,'') NOT IN ('CANCELLED','INVALID','UNPAID')`);
  res.json({ accounts: rows.map((a) => ({ ...a, manual: !a.app_id, ...stat.get(a.id, since) })), regions: sp.REGIONS });
}));

r.post('/accounts', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const region = sp.REGIONS.includes(req.body.region) ? req.body.region : 'vn';
  const app_id = String(req.body.app_id || '').trim();
  const secret = String(req.body.secret || '').trim();
  if (req.body.manual) {
    if (!name) return res.status(400).json({ error: 'Cần đặt tên cho tài khoản' });
    return res.json({ ok: true, id: sp.addManualAccount({ name, region }) });
  }
  if (!name || !app_id || !secret) return res.status(400).json({ error: 'Cần đủ tên, App ID và Secret' });
  try {
    await sp.testCreds({ appId: app_id, secret, region });
  } catch (e) {
    return res.status(400).json({ error: 'Shopee từ chối App ID/Secret: ' + e.message });
  }
  const id = sp.addAccount({ name, region, app_id, secret });
  sp.syncAccount(id).catch(() => {});
  res.json({ ok: true, id });
}));

// Tài khoản thủ công được Shopee cấp API: điền khóa, giữ nguyên link, video và đơn đã có
r.post('/accounts/:id/creds', wrap(async (req, res) => {
  const a = accountRow(req.params.id);
  if (!a) return res.status(404).json({ error: 'Không tìm thấy tài khoản Shopee' });
  const app_id = String(req.body.app_id || '').trim();
  const secret = String(req.body.secret || '').trim();
  if (!app_id || !secret) return res.status(400).json({ error: 'Cần đủ App ID và Secret' });
  try {
    await sp.testCreds({ appId: app_id, secret, region: a.region });
  } catch (e) {
    return res.status(400).json({ error: 'Shopee từ chối App ID/Secret: ' + e.message });
  }
  sp.setCreds(a.id, { app_id, secret });
  sp.syncAccount(a.id).catch(() => {});
  res.json({ ok: true });
}));

// Nhập báo cáo CSV. Thân request là nội dung file; ?map= là cột đã chọn, không có map thì chỉ xem trước
r.post('/accounts/:id/import', express.text({ type: 'text/csv', limit: '30mb' }), wrap((req, res) => {
  const a = accountRow(req.params.id);
  if (!a) return res.status(404).json({ error: 'Không tìm thấy tài khoản Shopee' });
  if (a.app_id) return res.status(400).json({ error: 'Tài khoản này đã có API, bấm Đồng bộ thay vì nhập file' });
  if (typeof req.body !== 'string' || !req.body.trim()) return res.status(400).json({ error: 'File trống' });
  if (!req.query.map) return res.json(csv.preview(req.body));
  let map;
  try { map = JSON.parse(req.query.map); } catch { return res.status(400).json({ error: 'Lựa chọn cột không hợp lệ' }); }
  res.json({ ok: true, ...csv.importOrders(a.id, req.body, map, TZ) });
}));

r.delete('/accounts/:id', wrap((req, res) => {
  db.prepare('DELETE FROM sp_accounts WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
}));

r.post('/accounts/:id/sync', wrap(async (req, res) => {
  const id = Number(req.params.id);
  try {
    const n = await sp.syncAccount(id, Number(req.body.days) || undefined);
    res.json({ ok: true, rows: n });
  } catch (e) {
    db.prepare(`UPDATE sp_accounts SET status='error', last_error=? WHERE id=?`).run(e.message, id);
    throw e;
  }
}));

// ---------- Nghiên cứu sản phẩm ----------

r.get('/search', wrap(async (req, res) => {
  const accountId = Number(req.query.account_id);
  const result = await sp.searchProducts(accountId, req.query);
  const saved = new Set(db.prepare('SELECT item_id FROM sp_products').all().map((x) => x.item_id));
  result.items.forEach((x) => { x.saved = saved.has(x.item_id); });
  res.json(result);
}));

r.get('/products', wrap((req, res) => {
  const since = nowSec() - 30 * DAY;
  const rows = db.prepare(`SELECT p.*, (SELECT COUNT(DISTINCT order_id) FROM sp_orders o WHERE o.item_id=p.item_id AND o.purchase_time > ?) my_orders,
    (SELECT COALESCE(SUM(commission),0) FROM sp_orders o WHERE o.item_id=p.item_id AND o.purchase_time > ?) my_commission
    FROM sp_products p ORDER BY saved_at DESC`).all(since, since);
  res.json({ products: rows });
}));

r.post('/products', wrap((req, res) => {
  let p = req.body || {};
  if (p.manual) {
    // Nhập tay: lấy mã sản phẩm và tên từ link đầy đủ của Shopee
    const url = String(p.url || '').trim();
    if (!SHOPEE_URL.test(url)) return res.status(400).json({ error: 'Link phải là link sản phẩm Shopee' });
    const u = new URL(url);
    const m = u.pathname.match(/-i\.(\d+)\.(\d+)/) || u.pathname.match(/\/product\/(\d+)\/(\d+)/);
    if (!m) return res.status(400).json({ error: 'Link này không có mã sản phẩm. Hãy mở sản phẩm trên trình duyệt rồi chép link đầy đủ ở thanh địa chỉ' });
    let slug = u.pathname.slice(1).split(/-i\.\d/)[0];
    try { slug = decodeURIComponent(slug); } catch {}
    const name = String(p.name || '').trim() || (u.pathname.includes('-i.') ? slug.replace(/-+/g, ' ').trim() : '');
    if (!name) return res.status(400).json({ error: 'Cần tên sản phẩm' });
    const numOrNull = (v) => (v === '' || v == null ? null : Number(v));
    const price = numOrNull(p.price), rate = numOrNull(p.rate), sales = numOrNull(p.sales);
    if ([price, rate, sales].some((n) => n != null && !(n >= 0))) return res.status(400).json({ error: 'Giá, % hoa hồng và lượt bán phải là số' });
    if (rate > 100) return res.status(400).json({ error: '% hoa hồng không được quá 100' });
    p = {
      item_id: m[2], shop_id: m[1], name, product_link: `https://${u.host}/product/${m[1]}/${m[2]}`,
      price_min: price, price_max: price, commission_rate: rate == null ? null : rate / 100,
      commission: price != null && rate != null ? Math.round(price * rate / 100) : null, sales,
    };
  }
  if (!p.item_id) return res.status(400).json({ error: 'Thiếu item_id' });
  db.prepare(`INSERT INTO sp_products (item_id, shop_id, name, shop_name, image_url, product_link, offer_link, price_min, price_max,
      commission_rate, commission, sales, rating, saved_at, updated_at)
    VALUES (@item_id,@shop_id,@name,@shop_name,@image_url,@product_link,@offer_link,@price_min,@price_max,@commission_rate,@commission,@sales,@rating,@now,@now)
    ON CONFLICT(item_id) DO UPDATE SET name=excluded.name, price_min=COALESCE(excluded.price_min, price_min), price_max=COALESCE(excluded.price_max, price_max),
      commission_rate=COALESCE(excluded.commission_rate, commission_rate), commission=COALESCE(excluded.commission, commission),
      sales=COALESCE(excluded.sales, sales), rating=COALESCE(excluded.rating, rating), offer_link=COALESCE(excluded.offer_link, offer_link), updated_at=excluded.updated_at`).run({
    item_id: String(p.item_id), shop_id: p.shop_id ?? null, name: String(p.name || '').slice(0, 300), shop_name: p.shop_name ?? null,
    image_url: p.image_url ?? null, product_link: p.product_link ?? null, offer_link: p.offer_link ?? null,
    price_min: p.price_min ?? null, price_max: p.price_max ?? null, commission_rate: p.commission_rate ?? null,
    commission: p.commission ?? null, sales: p.sales ?? null, rating: p.rating ?? null, now: Date.now(),
  });
  res.json({ ok: true });
}));

r.patch('/products/:itemId', wrap((req, res) => {
  db.prepare('UPDATE sp_products SET note=? WHERE item_id=?').run(String(req.body.note || '').slice(0, 500), req.params.itemId);
  res.json({ ok: true });
}));

r.delete('/products/:itemId', wrap((req, res) => {
  db.prepare('DELETE FROM sp_products WHERE item_id=?').run(req.params.itemId);
  res.json({ ok: true });
}));

// ---------- Link affiliate ----------

r.post('/links', wrap(async (req, res) => {
  const video = req.body.video_id ? db.prepare('SELECT id, code, account_id FROM sp_videos WHERE id=?').get(Number(req.body.video_id)) : null;
  if (req.body.video_id && !video) return res.status(404).json({ error: 'Không thấy video' });
  const accountId = Number(video ? video.account_id : req.body.account_id);
  let url = String(req.body.url || '').trim();
  const itemId = req.body.item_id ? String(req.body.item_id) : null;
  if (!url && itemId) {
    const p = db.prepare('SELECT product_link FROM sp_products WHERE item_id=?').get(itemId);
    url = p?.product_link || '';
  }
  if (!SHOPEE_URL.test(url)) {
    return res.status(400).json({ error: 'Link phải là link sản phẩm/shop Shopee' });
  }
  const acc = accountRow(accountId);
  if (!acc) return res.status(404).json({ error: 'Không tìm thấy tài khoản Shopee' });
  const wanted = video ? ['affstudio', video.code, 'video'] : req.body.sub_ids || ['affstudio'];
  let shortLink, subIds;
  if (acc.app_id) ({ shortLink, subIds } = await sp.generateShortLink(accountId, url, wanted));
  else {
    // Thủ công: người dùng tạo link trên web Shopee Affiliate rồi dán vào
    shortLink = String(req.body.short_link || '').trim();
    subIds = sp.cleanSubIds(wanted);
    if (!SHOPEE_URL.test(shortLink) || shortLink.length > 1000) return res.status(400).json({ error: 'Dán link affiliate đã tạo trên web Shopee (dạng https://s.shopee.vn/…)' });
    if (shortLink === url) return res.status(400).json({ error: 'Đây là link gốc. Hãy dán link affiliate mà Shopee vừa tạo' });
  }
  db.prepare(`INSERT INTO sp_links (account_id, item_id, video_id, origin_url, short_link, sub_ids, created_at) VALUES (?,?,?,?,?,?,?)`)
    .run(accountId, itemId, video ? video.id : null, url, shortLink, JSON.stringify(subIds), Date.now());
  res.json({ short_link: shortLink, sub_ids: subIds });
}));

r.get('/links', wrap((req, res) => {
  res.json({ links: db.prepare(`SELECT l.*, a.name account_name, v.title video_title, v.code video_code FROM sp_links l
    LEFT JOIN sp_accounts a ON a.id=l.account_id LEFT JOIN sp_videos v ON v.id=l.video_id ORDER BY l.id DESC LIMIT 300`).all() });
}));

// ---------- Shopee Video (kế hoạch & theo dõi) ----------

function videoRow(v) {
  const items = JSON.parse(v.item_ids || '[]');
  const products = items.length
    ? db.prepare(`SELECT item_id, name, image_url, commission_rate, price_min FROM sp_products WHERE item_id IN (${items.map(() => '?').join(',')})`).all(...items)
    : [];
  const links = db.prepare('SELECT item_id, short_link FROM sp_links WHERE video_id=? ORDER BY id').all(v.id);
  const like = `%${v.code}%`;
  const perf = db.prepare(`SELECT COUNT(DISTINCT order_id) orders, COALESCE(SUM(amount),0) gmv, COALESCE(SUM(commission),0) commission
    FROM sp_orders WHERE utm_content LIKE ? AND COALESCE(order_status,'') NOT IN ('CANCELLED','INVALID','UNPAID')`).get(like);
  return { ...v, item_ids: items, products, links, ...perf };
}

r.get('/videos', wrap((req, res) => {
  const rows = db.prepare(`SELECT v.*, a.name account_name, m.original_name media_name, m.size media_size FROM sp_videos v
    LEFT JOIN sp_accounts a ON a.id=v.account_id LEFT JOIN media m ON m.id=v.media_id ORDER BY COALESCE(v.planned_at, v.created_at)`).all();
  res.json({ videos: rows.map(videoRow) });
}));

const VSTATUS = ['idea', 'filming', 'ready', 'posted'];

r.post('/videos', wrap((req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim().slice(0, 200);
  if (!title) return res.status(400).json({ error: 'Cần tiêu đề video' });
  let code = sp.newVideoCode();
  while (db.prepare('SELECT 1 FROM sp_videos WHERE code=?').get(code)) code = sp.newVideoCode();
  const id = db.prepare(`INSERT INTO sp_videos (code, account_id, title, caption, item_ids, planned_at, status, media_id, created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(code, b.account_id ? Number(b.account_id) : null, title, String(b.caption || '').slice(0, 2000),
    JSON.stringify((b.item_ids || []).map(String).slice(0, 6)), Number(b.planned_at) || null, 'idea',
    b.media_id ? Number(b.media_id) : null, Date.now()).lastInsertRowid;
  res.json({ ok: true, id, code });
}));

r.patch('/videos/:id', wrap((req, res) => {
  const id = Number(req.params.id);
  const v = db.prepare('SELECT * FROM sp_videos WHERE id=?').get(id);
  if (!v) return res.status(404).json({ error: 'Không thấy video' });
  const b = req.body || {};
  const next = {
    title: b.title != null ? String(b.title).slice(0, 200) : v.title,
    caption: b.caption != null ? String(b.caption).slice(0, 2000) : v.caption,
    account_id: b.account_id !== undefined ? (b.account_id ? Number(b.account_id) : null) : v.account_id,
    item_ids: b.item_ids ? JSON.stringify(b.item_ids.map(String).slice(0, 6)) : v.item_ids,
    planned_at: b.planned_at !== undefined ? (Number(b.planned_at) || null) : v.planned_at,
    status: VSTATUS.includes(b.status) ? b.status : v.status,
    media_id: b.media_id !== undefined ? (b.media_id ? Number(b.media_id) : null) : v.media_id,
    posted_url: b.posted_url !== undefined ? String(b.posted_url || '').slice(0, 500) : v.posted_url,
  };
  const postedAt = next.status === 'posted' && v.status !== 'posted' ? Date.now() : v.posted_at;
  db.prepare(`UPDATE sp_videos SET title=?, caption=?, account_id=?, item_ids=?, planned_at=?, status=?, media_id=?, posted_url=?, posted_at=? WHERE id=?`)
    .run(next.title, next.caption, next.account_id, next.item_ids, next.planned_at, next.status, next.media_id, next.posted_url, postedAt, id);
  res.json({ ok: true });
}));

r.delete('/videos/:id', wrap((req, res) => {
  db.prepare('DELETE FROM sp_videos WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
}));

// Tạo link theo dõi riêng cho từng sản phẩm trong video (subId = mã video)
r.post('/videos/:id/links', wrap(async (req, res) => {
  const v = db.prepare('SELECT * FROM sp_videos WHERE id=?').get(Number(req.params.id));
  if (!v) return res.status(404).json({ error: 'Không thấy video' });
  if (!v.account_id) return res.status(400).json({ error: 'Chọn tài khoản Shopee cho video trước' });
  const items = JSON.parse(v.item_ids || '[]');
  if (!items.length) return res.status(400).json({ error: 'Video chưa gắn sản phẩm' });
  if (accountRow(v.account_id) && !accountRow(v.account_id).app_id) {
    // Thủ công: trả về danh sách link còn phải tạo tay
    const todo = items.filter((x) => !db.prepare('SELECT 1 FROM sp_links WHERE video_id=? AND item_id=?').get(v.id, x))
      .map((x) => db.prepare('SELECT item_id, name, product_link url FROM sp_products WHERE item_id=?').get(x)).filter((x) => x?.url);
    return res.json({ manual: true, sub_ids: ['affstudio', v.code, 'video'], todo });
  }
  const out = [];
  for (const itemId of items) {
    const existing = db.prepare('SELECT short_link FROM sp_links WHERE video_id=? AND item_id=?').get(v.id, itemId);
    if (existing) { out.push({ item_id: itemId, short_link: existing.short_link }); continue; }
    const p = db.prepare('SELECT product_link FROM sp_products WHERE item_id=?').get(itemId);
    if (!p?.product_link) continue;
    const { shortLink, subIds } = await sp.generateShortLink(v.account_id, p.product_link, ['affstudio', v.code, 'video']);
    db.prepare(`INSERT INTO sp_links (account_id, item_id, video_id, origin_url, short_link, sub_ids, created_at) VALUES (?,?,?,?,?,?,?)`)
      .run(v.account_id, itemId, v.id, p.product_link, shortLink, JSON.stringify(subIds), Date.now());
    out.push({ item_id: itemId, short_link: shortLink });
  }
  res.json({ links: out });
}));

// ---------- Kết quả ----------

r.get('/results', wrap((req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const acc = req.query.account_id ? Number(req.query.account_id) : null;
  const end = nowSec();
  const since = end - days * DAY;
  const prevSince = since - days * DAY;
  const VALID = `COALESCE(order_status,'') NOT IN ('CANCELLED','INVALID','UNPAID')`;
  const accW = acc ? 'AND account_id=?' : '';
  const A = (...x) => (acc ? [...x, acc] : x);

  const kpi = (s, e) => db.prepare(`SELECT COUNT(DISTINCT order_id) orders, COALESCE(SUM(qty),0) items, COALESCE(SUM(amount),0) gmv,
    COALESCE(SUM(commission),0) commission FROM sp_orders WHERE purchase_time > ? AND purchase_time <= ? AND ${VALID} ${accW}`).get(...A(s, e));

  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
  const rows = db.prepare(`SELECT purchase_time, order_id, commission FROM sp_orders WHERE purchase_time > ? AND ${VALID} ${accW}`).all(...A(since));
  const byDay = new Map();
  for (let t = since + DAY; t <= end + DAY - 1; t += DAY) byDay.set(fmt.format(new Date(t * 1000)), { orders: new Set(), commission: 0 });
  for (const o of rows) {
    const d = byDay.get(fmt.format(new Date(o.purchase_time * 1000)));
    if (d) { d.orders.add(o.order_id); d.commission += o.commission || 0; }
  }
  const daily = [...byDay].map(([day, v]) => ({ day, orders: v.orders.size, commission: Math.round(v.commission) }));

  const status = db.prepare(`SELECT COALESCE(order_status,'KHÁC') status, COUNT(DISTINCT order_id) orders, COALESCE(SUM(commission),0) commission
    FROM sp_orders WHERE purchase_time > ? ${accW} GROUP BY 1 ORDER BY 2 DESC`).all(...A(since));

  const byAccount = db.prepare(`SELECT a.id, a.name, COUNT(DISTINCT o.order_id) orders, COALESCE(SUM(o.commission),0) commission
    FROM sp_accounts a LEFT JOIN sp_orders o ON o.account_id=a.id AND o.purchase_time > ? AND ${VALID.replace('order_status', 'o.order_status')}
    ${acc ? 'WHERE a.id=?' : ''} GROUP BY a.id ORDER BY commission DESC`).all(...A(since));

  const topProducts = db.prepare(`SELECT item_id, MAX(item_name) item_name, MAX(image_url) image_url, MAX(shop_name) shop_name,
    COUNT(DISTINCT order_id) orders, COALESCE(SUM(qty),0) qty, COALESCE(SUM(amount),0) gmv, COALESCE(SUM(commission),0) commission
    FROM sp_orders WHERE purchase_time > ? AND item_id IS NOT NULL AND ${VALID} ${accW}
    GROUP BY item_id ORDER BY commission DESC LIMIT 15`).all(...A(since));

  const videos = db.prepare('SELECT id, code, title, status, posted_at FROM sp_videos').all().map((v) => ({
    ...v,
    ...db.prepare(`SELECT COUNT(DISTINCT order_id) orders, COALESCE(SUM(amount),0) gmv, COALESCE(SUM(commission),0) commission
      FROM sp_orders WHERE utm_content LIKE ? AND purchase_time > ? AND ${VALID} ${accW}`).get(...A(`%${v.code}%`, since)),
  })).filter((v) => v.orders > 0 || v.status === 'posted').sort((a, b) => b.commission - a.commission).slice(0, 15);

  const recent = db.prepare(`SELECT o.*, a.name account_name FROM sp_orders o JOIN sp_accounts a ON a.id=o.account_id
    WHERE o.purchase_time > ? ${acc ? 'AND o.account_id=?' : ''} ORDER BY o.purchase_time DESC LIMIT 100`).all(...A(since));

  res.json({ days, kpi: { current: kpi(since, end), previous: kpi(prevSince, since) }, daily, status, byAccount, topProducts, videos, recent });
}));

module.exports = r;
