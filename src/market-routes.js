// /api/market: sản phẩm hot và tiềm năng của sàn
const express = require('express');
const db = require('./db');
const market = require('./market');
const reports = require('./shopee-import');

const r = express.Router();
const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  console.error('[market]', e.message);
  res.status(e.httpStatus || 500).json({ error: e.message });
});
r.param('platform', (req, res, next, p) => (['shopee', 'tiktok'].includes(p) ? next() : res.status(404).json({ error: 'Sàn không hợp lệ' })));

r.get('/:platform', wrap((req, res) => {
  const items = market.list(req.params.platform);
  res.json({ items, updated: items.reduce((m, p) => Math.max(m, p.updated_at), 0) || null, api: req.params.platform === 'shopee' && !!market.apiAccount() });
}));

r.post('/:platform/import', express.raw({ type: 'application/octet-stream', limit: '30mb' }), wrap((req, res) => {
  res.json(reports.handleMarket(req.params.platform, req.body, req.query.map, market.save));
}));

r.post('/shopee/sync', wrap(async (req, res) => {
  const id = market.apiAccount();
  if (!id) return res.status(400).json({ error: 'Chưa có tài khoản Shopee dùng API' });
  res.json({ ok: true, rows: await market.syncShopee(id) });
}));

r.patch('/:platform/:itemId', wrap((req, res) => {
  const n = db.prepare('UPDATE market_products SET starred=? WHERE platform=? AND item_id=?').run(req.body.starred ? 1 : 0, req.params.platform, req.params.itemId).changes;
  if (!n) return res.status(404).json({ error: 'Không thấy sản phẩm' });
  res.json({ ok: true });
}));

// Xóa dữ liệu sàn đã nhập (khi nhập nhầm cột); sản phẩm đã lưu ở Nghiên cứu sản phẩm không bị ảnh hưởng
r.delete('/:platform', wrap((req, res) => {
  db.transaction(() => {
    db.prepare('DELETE FROM market_snaps WHERE platform=?').run(req.params.platform);
    db.prepare('DELETE FROM market_products WHERE platform=?').run(req.params.platform);
  })();
  res.json({ ok: true });
}));

module.exports = r;
