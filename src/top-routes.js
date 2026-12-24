// /api/top: xếp hạng sản phẩm affiliate theo đơn thật của người dùng (Shopee + TikTok Shop)
const express = require('express');
const db = require('./db');
const reports = require('./shopee-import');

const r = express.Router();
const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  console.error('[top]', e.message);
  res.status(e.httpStatus || 500).json({ error: e.message });
});
const TZ = process.env.TIMEZONE || 'Asia/Ho_Chi_Minh';
const DAY = 86400;

r.get('/', wrap((req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  const [, platform, account] = String(req.query.source || '').match(/^(shopee|tiktok)(?::(\d+))?$/) || [];
  const end = Math.floor(Date.now() / 1000);
  const since = end - days * DAY;
  const part = (name, table) => (platform && platform !== name ? '' : `SELECT '${name}' platform, account_id, order_id, item_id, item_name, image_url, shop_name,
    qty, amount, commission, purchase_time, COALESCE(NULLIF(item_id,''), NULLIF(item_name,'')) k, purchase_time > @since cur,
    CASE WHEN order_status IN ('CANCELLED','INVALID') THEN 'bad' WHEN order_status='UNPAID' THEN 'unpaid' ELSE 'ok' END st,
    order_status='COMPLETED' done
    FROM ${table} WHERE purchase_time > @prev AND purchase_time <= @end ${account ? 'AND account_id=@account' : ''}`);
  const cte = `WITH o AS (${[part('shopee', 'sp_orders'), part('tiktok', 'tt_orders')].filter(Boolean).join(' UNION ALL ')})`;
  const id = `platform||':'||account_id||':'||order_id`;
  const agg = `
    COUNT(DISTINCT CASE WHEN cur AND st='ok' THEN ${id} END) orders,
    COALESCE(SUM(CASE WHEN cur AND st='ok' THEN qty END),0) qty,
    COALESCE(SUM(CASE WHEN cur AND st='ok' THEN amount END),0) gmv,
    COALESCE(SUM(CASE WHEN cur AND st='ok' THEN commission END),0) commission,
    COALESCE(SUM(CASE WHEN cur AND st='ok' AND done THEN commission END),0) commission_done,
    COUNT(DISTINCT CASE WHEN cur AND st='bad' THEN ${id} END) cancelled,
    COUNT(DISTINCT CASE WHEN NOT cur AND st='ok' THEN ${id} END) prev_orders,
    COALESCE(SUM(CASE WHEN NOT cur AND st='ok' THEN qty END),0) prev_qty,
    COALESCE(SUM(CASE WHEN NOT cur AND st='ok' THEN amount END),0) prev_gmv,
    COALESCE(SUM(CASE WHEN NOT cur AND st='ok' THEN commission END),0) prev_commission`;
  const params = { since, prev: since - days * DAY, end, ...(account ? { account: Number(account) } : {}) };
  const products = db.prepare(`${cte} SELECT platform, k, MAX(item_id) item_id, MAX(item_name) name, MAX(image_url) image_url, MAX(shop_name) shop_name,
    MAX(CASE WHEN st='ok' THEN purchase_time END) last_order, ${agg} FROM o WHERE k IS NOT NULL GROUP BY platform, k`).all(params);
  const saved = new Map(db.prepare('SELECT item_id, image_url, product_link FROM sp_products').all().map((p) => [p.item_id, p]));
  for (const p of products) {
    const s = p.platform === 'shopee' ? saved.get(p.item_id) : null;
    p.image_url ||= s?.image_url || null;
    p.link = s?.product_link || null;
  }
  res.json({
    days, products,
    total: db.prepare(`${cte} SELECT ${agg} FROM o`).get(params),
    unnamed: db.prepare(`${cte} SELECT COUNT(DISTINCT ${id}) n FROM o WHERE k IS NULL AND cur AND st='ok'`).get(params).n,
    accounts: {
      shopee: db.prepare('SELECT id, name, app_id=\'\' manual, last_synced_at updated FROM sp_accounts ORDER BY id').all(),
      tiktok: db.prepare(`SELECT id, COALESCE(display_name, username, 'TikTok #'||id) name,
        (SELECT MAX(updated_at) FROM tt_orders o WHERE o.account_id=a.id) updated FROM accounts a ORDER BY id`).all(),
    },
  });
}));

// Nhập báo cáo đơn affiliate tải từ TikTok Shop (TikTok không mở dữ liệu này cho Login Kit)
r.post('/tiktok/:id/import', express.raw({ type: 'application/octet-stream', limit: '30mb' }), wrap((req, res) => {
  const a = db.prepare('SELECT id FROM accounts WHERE id=?').get(Number(req.params.id));
  if (!a) return res.status(404).json({ error: 'Không tìm thấy tài khoản TikTok' });
  res.json(reports.handle('tiktok', a.id, req.body, req.query.map, TZ));
}));

module.exports = r;
