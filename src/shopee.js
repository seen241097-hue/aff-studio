// Shopee Affiliate Open API (GraphQL, ký SHA256) – nghiên cứu sản phẩm, tạo link, báo cáo chuyển đổi.
const crypto = require('crypto');
const db = require('./db');
const cfg = require('./config');
const { encrypt, decrypt, randomToken } = require('./crypto');

const ENDPOINTS = {
  vn: 'https://open-api.affiliate.shopee.vn/graphql',
  sg: 'https://open-api.affiliate.shopee.sg/graphql',
  my: 'https://open-api.affiliate.shopee.com.my/graphql',
  th: 'https://open-api.affiliate.shopee.co.th/graphql',
  ph: 'https://open-api.affiliate.shopee.ph/graphql',
  id: 'https://open-api.affiliate.shopee.co.id/graphql',
  tw: 'https://open-api.affiliate.shopee.tw/graphql',
  br: 'https://open-api.affiliate.shopee.com.br/graphql',
};
const REGIONS = Object.keys(ENDPOINTS);

class ShopeeError extends Error {
  constructor(message, code) { super(message); this.code = code || 'shopee_error'; this.httpStatus = 400; }
}

const log = (...a) => console.log(new Date().toISOString(), '[shopee]', ...a);
const str = (s) => JSON.stringify(String(s ?? '')); // chuỗi GraphQL an toàn

function endpointFor(region) {
  if (cfg.shopeeApiBase) return cfg.shopeeApiBase;
  return ENDPOINTS[region] || ENDPOINTS.vn;
}

async function gql(creds, query) {
  const body = JSON.stringify({ query });
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHash('sha256').update(creds.appId + ts + body + creds.secret).digest('hex');
  let res;
  try {
    res = await fetch(endpointFor(creds.region), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `SHA256 Credential=${creds.appId}, Timestamp=${ts}, Signature=${sig}`,
      },
      body,
    });
  } catch (e) {
    throw new ShopeeError('Không kết nối được tới Shopee: ' + e.message, 'network');
  }
  const json = await res.json().catch(() => ({}));
  if (json.errors?.length) {
    const e = json.errors[0];
    throw new ShopeeError(e.message || 'Lỗi Shopee API', e.extensions?.code || 'graphql');
  }
  if (!res.ok) throw new ShopeeError(`Shopee trả về HTTP ${res.status}`, `http_${res.status}`);
  return json.data;
}

function credsOf(accountId) {
  const a = db.prepare('SELECT * FROM sp_accounts WHERE id=?').get(accountId);
  if (!a) throw new ShopeeError('Không tìm thấy tài khoản Shopee', 'not_found');
  if (!a.app_id) throw new ShopeeError('Tài khoản này đang ở chế độ thủ công (chưa có Open API), nên không dùng được chức năng tự động', 'manual');
  return { id: a.id, appId: a.app_id, secret: decrypt(a.secret), region: a.region };
}

// Chạy truy vấn đầy đủ; nếu Shopee báo không có trường nào đó thì chạy truy vấn tối giản
async function gqlWithFallback(creds, full, minimal) {
  try {
    return await gql(creds, full);
  } catch (e) {
    if (e.code === 'graphql' || /field|Cannot query/i.test(e.message)) return gql(creds, minimal);
    throw e;
  }
}

// ---------- Nghiên cứu sản phẩm ----------

const num = (v) => (v == null || v === '' ? null : Number(v));

function normProduct(n) {
  return {
    item_id: String(n.itemId),
    shop_id: n.shopId != null ? String(n.shopId) : null,
    name: n.productName || '',
    shop_name: n.shopName || null,
    image_url: n.imageUrl || null,
    product_link: n.productLink || null,
    offer_link: n.offerLink || null,
    price_min: num(n.priceMin ?? n.price),
    price_max: num(n.priceMax ?? n.price),
    commission_rate: num(n.commissionRate),
    commission: num(n.commission),
    sales: num(n.sales),
    rating: num(n.ratingStar),
  };
}

async function searchProducts(accountId, { keyword, sortType = 2, listType = 0, matchId, page = 1, limit = 50, itemId, shopId }) {
  const args = [
    keyword ? `keyword: ${str(keyword)}` : null,
    itemId ? `itemId: ${Number(itemId)}` : null,
    shopId ? `shopId: ${Number(shopId)}` : null,
    `sortType: ${Number(sortType) || 2}`,
    `listType: ${Number(listType) || 0}`,
    matchId ? `matchId: ${Number(matchId)}` : null,
    `page: ${Math.max(1, Number(page) || 1)}`,
    `limit: ${Math.min(50, Math.max(1, Number(limit) || 50))}`,
  ].filter(Boolean).join(', ');
  const fields = (extra) => `{ productOfferV2(${args}) { nodes { itemId productName commissionRate commission imageUrl priceMin priceMax productLink offerLink sales productCatIds ${extra} } pageInfo { page limit hasNextPage } } }`;
  const data = await gqlWithFallback(credsOf(accountId), fields('shopId shopName ratingStar'), fields(''));
  const r = data.productOfferV2 || {};
  return { items: (r.nodes || []).map(normProduct), hasNextPage: !!r.pageInfo?.hasNextPage, page: Number(page) || 1 };
}

// ---------- Link affiliate ----------

function cleanSubIds(subIds) {
  const out = (Array.isArray(subIds) ? subIds : []).slice(0, 5).map((s) => String(s || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 50));
  while (out.length < 5) out.push('');
  return out;
}

async function generateShortLink(accountId, originUrl, subIds) {
  const ids = cleanSubIds(subIds);
  const q = `mutation { generateShortLink(input: { originUrl: ${str(originUrl)}, subIds: ${JSON.stringify(ids)} }) { shortLink } }`;
  const data = await gql(credsOf(accountId), q);
  const link = data.generateShortLink?.shortLink;
  if (!link) throw new ShopeeError('Shopee không trả về link');
  return { shortLink: link, subIds: ids };
}

// ---------- Báo cáo chuyển đổi ----------

const REPORT_FULL = (a) => `{ conversionReport(${a}) { nodes { purchaseTime clickTime conversionId checkoutId estimatedTotalCommission utmContent
  orders { orderId orderStatus items { itemId itemName itemPrice actualAmount qty imageUrl shopName itemTotalCommission } } }
  pageInfo { scrollId hasNextPage } } }`;
const REPORT_MIN = (a) => `{ conversionReport(${a}) { nodes { estimatedTotalCommission grossCommission cappedCommission totalBrandCommission checkoutId purchaseTime }
  pageInfo { scrollId hasNextPage } } }`;

async function syncAccount(accountId, days) {
  const creds = credsOf(accountId);
  const acc = db.prepare('SELECT last_synced_at FROM sp_accounts WHERE id=?').get(accountId);
  const lookback = days || (acc.last_synced_at ? 14 : 90);
  const end = Math.floor(Date.now() / 1000);
  const start = end - lookback * 86400;
  const up = db.prepare(`INSERT INTO sp_orders (account_id, conversion_key, purchase_time, click_time, order_id, order_status, item_id,
      item_name, image_url, shop_name, qty, amount, commission, utm_content, updated_at)
    VALUES (@account_id,@conversion_key,@purchase_time,@click_time,@order_id,@order_status,@item_id,@item_name,@image_url,@shop_name,@qty,@amount,@commission,@utm_content,@updated_at)
    ON CONFLICT(account_id, conversion_key) DO UPDATE SET order_status=excluded.order_status, commission=excluded.commission,
      amount=excluded.amount, qty=excluded.qty, updated_at=excluded.updated_at`);
  // Tài khoản từng nhập báo cáo CSV rồi mới có API: đơn lấy từ API thay cho đơn CSV, tránh tính hai lần
  const dropCsv = db.prepare(`DELETE FROM sp_orders WHERE account_id=? AND order_id=? AND conversion_key LIKE 'csv:%'`);
  let scrollId = '';
  let total = 0;
  let minimal = false;
  for (let page = 0; page < 200; page++) {
    const a = `purchaseTimeStart: ${start}, purchaseTimeEnd: ${end}, limit: 500${scrollId ? `, scrollId: ${str(scrollId)}` : ''}`;
    let data;
    if (!minimal) {
      try { data = await gql(creds, REPORT_FULL(a)); } catch (e) {
        if (e.code === 'graphql' || /field|Cannot query/i.test(e.message)) { minimal = true; } else throw e;
      }
    }
    if (minimal && !data) data = await gql(creds, REPORT_MIN(a));
    const rep = data.conversionReport || {};
    const now = Date.now();
    db.transaction(() => {
      for (const n of rep.nodes || []) {
        const base = String(n.conversionId || n.checkoutId || '');
        const orders = n.orders?.length ? n.orders : [{ orderId: base, orderStatus: null, items: [] }];
        for (const o of orders) {
          if (o.orderId != null) dropCsv.run(accountId, String(o.orderId));
          const items = o.items?.length ? o.items : [null];
          for (const it of items) {
            up.run({
              account_id: accountId,
              conversion_key: `${base}:${o.orderId || ''}:${it?.itemId || ''}`,
              purchase_time: Number(n.purchaseTime) || null,
              click_time: Number(n.clickTime) || null,
              order_id: o.orderId != null ? String(o.orderId) : base,
              order_status: o.orderStatus || null,
              item_id: it?.itemId != null ? String(it.itemId) : null,
              item_name: it?.itemName || null,
              image_url: it?.imageUrl || null,
              shop_name: it?.shopName || null,
              qty: it ? Number(it.qty) || 1 : null,
              amount: it ? Number(it.actualAmount ?? (Number(it.itemPrice) * (Number(it.qty) || 1))) || 0 : null,
              commission: it ? Number(it.itemTotalCommission) || 0 : Number(n.estimatedTotalCommission) || 0,
              utm_content: n.utmContent || null,
              updated_at: now,
            });
            total++;
          }
        }
      }
    })();
    if (!rep.pageInfo?.hasNextPage || !rep.pageInfo?.scrollId) break;
    scrollId = rep.pageInfo.scrollId;
  }
  db.prepare(`UPDATE sp_accounts SET last_synced_at=?, status='ok', last_error=NULL WHERE id=?`).run(Date.now(), accountId);
  return total;
}

async function syncAll() {
  for (const a of db.prepare(`SELECT id FROM sp_accounts WHERE app_id<>''`).all()) {
    try { await syncAccount(a.id); } catch (e) {
      db.prepare(`UPDATE sp_accounts SET status='error', last_error=? WHERE id=?`).run(e.message, a.id);
      log(`Đồng bộ tài khoản #${a.id} lỗi: ${e.message}`);
    }
  }
}

function start() {
  setInterval(() => syncAll().catch(() => {}), cfg.syncIntervalMin * 60 * 1000);
  setTimeout(() => syncAll().catch(() => {}), 15 * 1000);
}

// ---------- Tài khoản ----------

async function testCreds(c) {
  const data = await gql(c, '{ productOfferV2(limit: 1) { nodes { itemId } } }');
  return !!data;
}

function addAccount({ name, region, app_id, secret }) {
  return db.prepare(`INSERT INTO sp_accounts (name, region, app_id, secret, created_at) VALUES (?,?,?,?,?)`)
    .run(name, region, app_id, encrypt(secret), Date.now()).lastInsertRowid;
}

// Tài khoản thủ công: chưa có Open API, app_id và secret để trống
function addManualAccount({ name, region }) {
  return db.prepare(`INSERT INTO sp_accounts (name, region, app_id, secret, created_at) VALUES (?,?,'','',?)`)
    .run(name, region, Date.now()).lastInsertRowid;
}

function setCreds(id, { app_id, secret }) {
  db.prepare(`UPDATE sp_accounts SET app_id=?, secret=?, status='ok', last_error=NULL, last_synced_at=NULL WHERE id=?`)
    .run(app_id, encrypt(secret), id);
}

const newVideoCode = () => 'V' + randomToken(6).replace(/[^A-Za-z0-9]/g, '').slice(0, 7).toUpperCase().padEnd(7, 'X');

module.exports = {
  REGIONS, ShopeeError, searchProducts, generateShortLink, syncAccount, syncAll, start, testCreds, addAccount, addManualAccount, setCreds,
  credsOf, newVideoCode, cleanSubIds,
};
