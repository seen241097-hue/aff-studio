// Đọc file báo cáo đơn (CSV hoặc Excel) tải từ web Shopee Affiliate (tài khoản chưa có Open API) và TikTok Shop.
// Tên cột trong file có thể khác nhau theo thời điểm và ngôn ngữ, nên app chỉ ĐOÁN cột; người dùng xem và sửa trước khi nhập.
const db = require('./db');
const { readXlsx } = require('./xlsx');

const MAX_ROWS = 100000;
const bad = (msg) => Object.assign(new Error(msg), { httpStatus: 400 });
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// key, nhãn, bắt buộc, các tên cột có thể gặp (đã bỏ dấu), xếp theo độ ưu tiên
const SHOPEE_FIELDS = [
  ['order_id', 'Mã đơn hàng', true, ['id don hang', 'ma don hang', 'order id', 'order sn']],
  ['purchase_time', 'Thời gian đặt hàng', true, ['thoi gian dat hang', 'thoi gian mua', 'thoi gian mua hang', 'ngay dat hang', 'order time', 'purchase time']],
  ['status', 'Trạng thái đơn', false, ['trang thai dat hang', 'trang thai don hang', 'trang thai', 'order status', 'status']],
  ['item_id', 'Mã sản phẩm', false, ['item id', 'id san pham', 'ma san pham', 'product id']],
  ['model_id', 'Mã phân loại', false, ['id model', 'model id', 'ma phan loai']],
  ['item_name', 'Tên sản phẩm', false, ['ten item', 'ten san pham', 'item name', 'product name']],
  ['shop_name', 'Tên shop', false, ['ten shop', 'ten cua hang', 'shop name']],
  ['price', 'Giá một sản phẩm', false, ['gia', 'gia d', 'gia san pham', 'item price', 'price']],
  ['qty', 'Số lượng', false, ['so luong', 'qty', 'quantity']],
  ['amount', 'Giá trị mua', false, ['gia tri don hang', 'gia tri mua hang', 'purchase value', 'order value', 'actual amount']],
  ['commission_item', 'Hoa hồng của sản phẩm', false, ['tong hoa hong san pham', 'item total commission', 'total item commission', 'total product commission']],
  ['commission_order', 'Tổng hoa hồng của cả đơn', false, ['tong hoa hong don hang', 'total order commission', 'order total commission', 'tong hoa hong', 'hoa hong uoc tinh', 'hoa hong', 'total commission', 'commission']],
  ['click_time', 'Thời gian click', false, ['thoi gian click', 'click time']],
  ['sub1', 'Sub ID 1', false, ['sub id1', 'sub id 1', 'subid1']],
  ['sub2', 'Sub ID 2', false, ['sub id2', 'sub id 2', 'subid2']],
  ['sub3', 'Sub ID 3', false, ['sub id3', 'sub id 3', 'subid3']],
  ['sub4', 'Sub ID 4', false, ['sub id4', 'sub id 4', 'subid4']],
  ['sub5', 'Sub ID 5', false, ['sub id5', 'sub id 5', 'subid5']],
];

// Báo cáo đơn affiliate của nhà sáng tạo trên TikTok Shop
const TIKTOK_FIELDS = [
  ['order_id', 'Mã đơn hàng', true, ['id don hang', 'ma don hang', 'order id']],
  ['purchase_time', 'Thời gian đặt hàng', true, ['thoi gian tao', 'thoi gian tao don', 'thoi gian tao don hang', 'thoi gian dat hang', 'ngay tao', 'time created', 'order creation time', 'created time', 'order time', 'order date']],
  ['status', 'Trạng thái đơn', false, ['trang thai don hang', 'trang thai thanh toan don hang', 'trang thai', 'order status', 'order settlement status', 'status']],
  ['item_id', 'Mã sản phẩm', false, ['id san pham', 'ma san pham', 'product id']],
  ['model_id', 'Mã phân loại (SKU)', false, ['id sku', 'sku id', 'ma sku', 'sku']],
  ['item_name', 'Tên sản phẩm', false, ['ten san pham', 'san pham', 'product name', 'product']],
  ['shop_name', 'Tên shop', false, ['ten cua hang', 'ten shop', 'shop name']],
  ['price', 'Giá một sản phẩm', false, ['gia', 'gia san pham', 'price', 'product price']],
  ['qty', 'Số lượng', false, ['so luong', 'so luong san pham', 'so mon ban ra', 'quantity', 'items sold']],
  ['amount', 'Giá trị mua', false, ['gmv', 'payment amount', 'so tien thanh toan', 'est commission base', 'co so tinh hoa hong uoc tinh']],
  ['commission_item', 'Hoa hồng của sản phẩm', false, ['est standard commission payment', 'est commission', 'estimated commission', 'est standard commission', 'hoa hong tieu chuan uoc tinh',
    'khoan thanh toan hoa hong tieu chuan uoc tinh', 'hoa hong uoc tinh', 'standard commission', 'hoa hong tieu chuan', 'commission', 'hoa hong']],
];
// Danh sách sản phẩm của sàn. Trong file "Lấy link hàng loạt" của Shopee, cột "Doanh thu" thường là lượt bán (VD: 10k+)
const marketFields = (platform) => [
  ['name', 'Tên sản phẩm', true, ['ten san pham', 'san pham', 'product name', 'product title', 'item name', 'product', 'title', 'name']],
  ['sales', 'Lượt bán', false, ['da ban', 'luot ban', 'so luong ban', 'so luong da ban', 'doanh so', 'sales volume', 'items sold', 'item sold', 'sold', 'units sold', 'sales', ...(platform === 'shopee' ? ['doanh thu'] : [])]],
  ['item_id', 'Mã sản phẩm', false, ['ma san pham', 'id san pham', 'item id', 'product id', 'itemid']],
  ['shop_name', 'Tên shop', false, ['ten cua hang', 'ten shop', 'cua hang', 'shop', 'shop name', 'seller']],
  ['category', 'Ngành hàng', false, ['danh muc', 'nganh hang', 'danh muc san pham', 'category', 'product category']],
  ['price', 'Giá', false, ['gia', 'gia san pham', 'gia ban', 'price', 'product price', 'avg unit price', 'average price', 'selling price']],
  ['commission_rate', '% hoa hồng', false, ['ti le hoa hong', 'ty le hoa hong', 'hoa hong', 'commission rate', 'creator commission rate', 'commission ratio']],
  ['commission', 'Hoa hồng mỗi sản phẩm (₫)', false, ['hoa hong', 'hoa hong uoc tinh', 'commission', 'commission amount']],
  ['revenue', 'Doanh thu (₫)', false, ['gmv', 'revenue', 'total revenue', ...(platform === 'tiktok' ? ['doanh thu', 'tong doanh thu'] : [])]],
  ['rating', 'Đánh giá (sao)', false, ['danh gia', 'diem danh gia', 'rating', 'product rating']],
  ['link', 'Link sản phẩm', false, ['link san pham', 'duong dan san pham', 'product link', 'product url', 'tiktok url', 'url', 'link']],
  ['offer_link', 'Link affiliate', false, ['link uu dai', 'link affiliate', 'offer link', 'affiliate link', 'link hoa hong']],
];
const TARGETS = { shopee: { table: 'sp_orders', fields: SHOPEE_FIELDS }, tiktok: { table: 'tt_orders', fields: TIKTOK_FIELDS } };

function parseCsv(text) {
  text = String(text || '').replace(/^\uFEFF/, '');
  const head = text.slice(0, 5000);
  const delim = [',', ';', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  const endRow = () => { row.push(cell); cell = ''; if (row.some((c) => c.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
    if (rows.length > MAX_ROWS) throw bad('File quá nhiều dòng (tối đa 100.000). Hãy tải báo cáo theo khoảng ngày ngắn hơn.');
  }
  endRow();
  return rows;
}

function guess(headers, fields) {
  // Mỗi cột chỉ gán cho một mục; bỏ ký hiệu tiền tệ để "Tổng hoa hồng sản phẩm(₫)" khớp "tong hoa hong san pham"
  const names = headers.map((h) => fold(String(h).replace(/\((₫|đ|vnd)\)/gi, '')));
  const map = {};
  for (const [key, , , aliases] of fields) {
    for (const a of aliases) {
      const i = names.indexOf(a);
      if (i >= 0 && !Object.values(map).includes(i)) { map[key] = i; break; }
    }
  }
  return map;
}

function readRows(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw bad('File trống');
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  if (buf[0] === 0xd0 && buf[1] === 0xcf) throw bad('Đây là file Excel đời cũ (.xls). Mở bằng Excel, chọn Lưu thành → .xlsx, rồi nhập lại.');
  const enc = buf[0] === 0xff && buf[1] === 0xfe ? 'utf-16le' : buf[0] === 0xfe && buf[1] === 0xff ? 'utf-16be' : 'utf-8';
  return parseCsv(new TextDecoder(enc).decode(buf));
}

function readTable(buf, fields) {
  const rows = readRows(buf);
  if (rows.length < 2) throw bad('File không có dữ liệu. Hãy chọn file báo cáo đơn hàng tải từ web Shopee Affiliate hoặc TikTok Shop.');
  // Có file kèm vài dòng tiêu đề phía trên: tìm dòng khớp nhiều tên cột nhất
  let at = 0, best = 0;
  rows.slice(0, 15).forEach((r, i) => { const n = Object.keys(guess(r, fields)).length; if (n > best) { best = n; at = i; } });
  return { headers: rows[at].map((h) => h.trim()), rows: rows.slice(at + 1) };
}

function preview(fields, buf) {
  const { headers, rows } = readTable(buf, fields);
  return {
    headers, total: rows.length, map: guess(headers, fields), sample: rows.slice(0, 3),
    fields: fields.map(([key, label, required]) => ({ key, label, required })),
  };
}

function toNumber(v) {
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(s)) return null;
  const dot = s.lastIndexOf('.'), comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    s = dot > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  } else if (dot >= 0 || comma >= 0) {
    // 1.234.567 hoặc 75.000 là dấu ngăn nghìn; 0.125 hoặc 1234.5 là số lẻ
    s = /^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// Giờ trong file là giờ địa phương → giây UTC
function toUnix(v, tz) {
  const s = String(v ?? '').trim();
  if (/^\d{10}$/.test(s)) return Number(s);
  // Excel lưu ngày dạng số ngày tính từ 30/12/1899
  if (/^\d{5}(\.\d+)?$/.test(s) && Number(s) > 36526 && Number(s) < 73051) {
    return toUnix(new Date(Math.round((Number(s) - 25569) * 86400) * 1000).toISOString().replace('T', ' ').slice(0, 19), tz);
  }
  if (/^\d{13}$/.test(s)) return Math.floor(Number(s) / 1000);
  let y, mo, d;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else {
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (!m) return null;
    [d, mo, y] = [+m[1], +m[2], +m[3]];
    if (mo > 12) [d, mo] = [mo, d];
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = s.slice(m[0].length).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm|sa|ch)?/i) || [];
  let h = +(t[1] || 0);
  if (/pm|ch/i.test(t[4] || '') && h < 12) h += 12;
  if (/am|sa/i.test(t[4] || '') && h === 12) h = 0;
  const utc = Date.UTC(y, mo - 1, d, h, +(t[2] || 0), +(t[3] || 0));
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(utc)).map((x) => [x.type, +x.value]));
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utc;
  return Math.floor((utc - offset) / 1000);
}

function toStatus(v) {
  const s = fold(v);
  if (!s) return null;
  if (/huy|cancel/.test(s)) return 'CANCELLED';
  if (/chua thanh toan|unpaid/.test(s)) return 'UNPAID';
  if (/khong hop le|invalid|khong du dieu kien|ineligible|not eligible|hoan tien|refund|returned/.test(s)) return 'INVALID';
  if (/\b(cho|chua)\b|pending|awaiting|unsettled|to be settled|to settle|dang xu ly|processing/.test(s)) return 'PENDING';
  if (/hoan thanh|complete|settled|da quyet toan|da thanh toan/.test(s)) return 'COMPLETED';
  return String(v).trim().slice(0, 60);
}

function importOrders(target, accountId, buf, map, tz) {
  const { table, fields } = TARGETS[target];
  const { headers, rows } = readTable(buf, fields);
  const col = {};
  for (const [key, label, required] of fields) {
    const i = map?.[key];
    if (Number.isInteger(i) && i >= 0 && i < headers.length) col[key] = i;
    else if (required) throw bad(`Chưa chọn cột "${label}"`);
  }
  if (col.commission_item == null && col.commission_order == null) throw bad('Chưa chọn cột hoa hồng');
  const now = Date.now();
  const seen = new Map();
  const orders = new Set();
  const out = [];
  let skipped = 0;
  for (const r of rows) {
    const get = (k) => (col[k] == null ? '' : String(r[col[k]] ?? '').trim());
    const orderId = get('order_id').replace(/^[='"]+|["']+$/g, '');
    const time = toUnix(get('purchase_time'), tz);
    if (!orderId || !time) { skipped++; continue; }
    if (/^\d+([.,]\d+)?e\+?\d+$/i.test(orderId)) {
      throw bad(`Mã đơn đã bị Excel làm tròn (${orderId}), nhập vào sẽ sai số đơn. Hãy tải lại file gốc từ web và nhập thẳng, không mở và lưu lại bằng Excel.`);
    }
    const base = `csv:${orderId}:${get('item_id')}:${get('model_id')}`;
    const nth = seen.get(base) || 0;
    seen.set(base, nth + 1);
    const qty = toNumber(get('qty')) ?? 1;
    const price = toNumber(get('price'));
    // Hoa hồng cả đơn lặp lại ở mọi dòng của đơn: chỉ tính một lần
    const commission = col.commission_item != null ? toNumber(get('commission_item'))
      : orders.has(orderId) ? 0 : toNumber(get('commission_order'));
    orders.add(orderId);
    // Trên TikTok Shop, "chưa thanh toán" là hoa hồng chờ quyết toán, không phải khách chưa trả tiền
    let status = toStatus(get('status'));
    if (target === 'tiktok' && status === 'UNPAID') status = 'PENDING';
    const subs = [1, 2, 3, 4, 5].map((i) => get('sub' + i));
    out.push({
      account_id: accountId, conversion_key: nth ? `${base}#${nth}` : base, purchase_time: time, click_time: toUnix(get('click_time'), tz),
      order_id: orderId, order_status: status, item_id: get('item_id') || null, item_name: get('item_name') || null,
      shop_name: get('shop_name') || null, qty, amount: toNumber(get('amount')) ?? (price == null ? null : price * qty),
      commission: commission ?? 0, utm_content: subs.some(Boolean) ? subs.join('-') : null, updated_at: now,
    });
  }
  if (!out.length) throw bad('Không đọc được đơn nào. Kiểm tra lại cột mã đơn hàng và thời gian đặt hàng.');
  const up = db.prepare(`INSERT INTO ${table} (account_id, conversion_key, purchase_time, click_time, order_id, order_status, item_id,
      item_name, shop_name, qty, amount, commission, utm_content, updated_at)
    VALUES (@account_id,@conversion_key,@purchase_time,@click_time,@order_id,@order_status,@item_id,@item_name,@shop_name,@qty,@amount,@commission,@utm_content,@updated_at)
    ON CONFLICT(account_id, conversion_key) DO UPDATE SET purchase_time=excluded.purchase_time, click_time=excluded.click_time,
      order_status=excluded.order_status, item_name=excluded.item_name, shop_name=excluded.shop_name, qty=excluded.qty,
      amount=excluded.amount, commission=excluded.commission, utm_content=excluded.utm_content, updated_at=excluded.updated_at`);
  db.transaction(() => {
    for (const o of out) up.run(o);
    if (target === 'shopee') db.prepare(`UPDATE sp_accounts SET last_synced_at=?, status='ok', last_error=NULL WHERE id=?`).run(now, accountId);
  })();
  return { rows: out.length, orders: orders.size, skipped };
}

// Dùng chung cho hai route nhập: chưa có map thì xem trước, có map thì nhập
function handle(target, accountId, buf, mapJson, tz) {
  if (!mapJson) return preview(TARGETS[target].fields, buf);
  let map;
  try { map = JSON.parse(mapJson); } catch { throw bad('Lựa chọn cột không hợp lệ'); }
  return { ok: true, ...importOrders(target, accountId, buf, map, tz) };
}

// "10k+", "1,2 nghìn", "3tr", "₫12.000 - ₫15.000" (lấy số đầu)
function toAmount(v) {
  const s = String(v ?? '').trim().split(/\s*[-–~]\s*(?=[^\d]{0,3}\d)/).find((x) => /\d/.test(x)) || '';
  const m = fold(s.replace(/[\d.,]+/, ' ')).match(/(?:^|\s)(k|nghin|ngan|m|tr|trieu|b|ty)(?:\s|$)/);
  if (!m) return toNumber(s);
  const n = Number(s.match(/\d+(?:[.,]\d+)?/)[0].replace(',', '.'));
  return Math.round(n * { k: 1e3, nghin: 1e3, ngan: 1e3, m: 1e6, tr: 1e6, trieu: 1e6, b: 1e9, ty: 1e9 }[m[1]]);
}

const safeUrl = (v) => (/^https:\/\//i.test(v) ? v.slice(0, 1000) : null);

function handleMarket(platform, buf, mapJson, save) {
  const fields = marketFields(platform);
  if (!mapJson) return preview(fields, buf);
  let map;
  try { map = JSON.parse(mapJson); } catch { throw bad('Lựa chọn cột không hợp lệ'); }
  const { headers, rows } = readTable(buf, fields);
  const has = (k) => Number.isInteger(map?.[k]) && map[k] >= 0 && map[k] < headers.length;
  if (!has('name')) throw bad('Chưa chọn cột "Tên sản phẩm"');
  if (!has('sales') && !has('commission') && !has('commission_rate')) throw bad('Cần ít nhất cột lượt bán hoặc hoa hồng để xếp hạng');
  const get = (r, k) => (has(k) ? String(r[map[k]] ?? '').trim() : '');
  if (rows.some((r) => ['price', 'commission', 'revenue'].some((k) => /\$|usd/i.test(get(r, k))))) {
    throw bad('File đang dùng đô la. Hãy đổi đơn vị tiền sang VND trên trang xuất file rồi tải lại.');
  }
  // % có thể ghi "8%", "8" hoặc "0.08"
  const rates = rows.map((r) => get(r, 'commission_rate'));
  const fraction = !rates.some((x) => x.includes('%')) && rates.every((x) => !((toNumber(x) ?? 0) > 1));
  const out = new Map();
  let skipped = 0;
  for (const r of rows) {
    const name = get(r, 'name').slice(0, 300);
    if (!name) { skipped++; continue; }
    const link = safeUrl(get(r, 'link'));
    const fromLink = platform === 'shopee' ? link?.match(/-i\.\d+\.(\d+)|\/product\/\d+\/(\d+)/) : link?.match(/\/(?:product|pdp)\/(?:[^/?]+\/)?(\d{8,})/);
    let id = get(r, 'item_id').replace(/^[='"]+|["']+$/g, '');
    if (/^\d+([.,]\d+)?e\+?\d+$/i.test(id)) id = ''; // Excel làm tròn mã dài
    id = (id || fromLink?.[1] || fromLink?.[2] || 'n:' + fold(name + ' ' + get(r, 'shop_name'))).slice(0, 300);
    const rate = toNumber(get(r, 'commission_rate').split(/\s*[-–~]\s*(?=\d)/)[0]);
    const text = (k) => get(r, k).slice(0, 200) || null;
    out.set(id, {
      item_id: id, name, shop_name: text('shop_name'), category: text('category'), link, offer_link: safeUrl(get(r, 'offer_link')),
      price: toAmount(get(r, 'price')), commission_rate: rate == null || rate < 0 ? null : fraction ? rate : rate / 100,
      commission: toAmount(get(r, 'commission')), sales: toAmount(get(r, 'sales')), revenue: toAmount(get(r, 'revenue')), rating: toNumber(get(r, 'rating')),
    });
  }
  if (!out.size) throw bad('Không đọc được sản phẩm nào trong file');
  return { ok: true, rows: save(platform, [...out.values()]), skipped };
}

module.exports = { handle, handleMarket };
