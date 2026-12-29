// Máy chủ TikTok GIẢ LẬP – để chạy thử AFF Studio khi chưa có app TikTok được duyệt.
// Được bật bằng:  AFF-Studio.exe --demo   hoặc   npm run demo
const http = require('http');
const crypto = require('crypto');
let PORT = 4000;

const rnd = () => crypto.randomBytes(8).toString('hex');
const tokens = new Map();     // access_token -> open_id
const refresh = new Map();    // refresh_token -> open_id
const codes = new Map();      // code -> open_id
const pkce = new Map();       // code -> code_challenge
const uploads = new Map();    // upload id -> { open_id, size, received, publish_id, mode, title }
const publishes = new Map();  // publish_id -> upload id
const videos = new Map();     // open_id -> [video]
let userSeq = 0;
const users = new Map();      // open_id -> user

function seedVideos(open_id) {
  const now = Math.floor(Date.now() / 1000);
  const list = [];
  for (let i = 0; i < 12; i++) {
    const views = Math.floor(Math.random() * 200000) + 1000;
    list.push({
      id: String(7000000000000000000n + BigInt(Math.floor(Math.random() * 1e15))),
      title: `Video mẫu #${i + 1} #review`, cover_image_url: '', share_url: 'https://www.tiktok.com/',
      duration: 30 + i, create_time: now - i * 86400 * 2 - Math.floor(Math.random() * 40000),
      view_count: views, like_count: Math.floor(views * 0.07), comment_count: Math.floor(views * 0.004), share_count: Math.floor(views * 0.006),
    });
  }
  videos.set(open_id, list);
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const ok = (res, data) => json(res, 200, { data, error: { code: 'ok', message: '', log_id: rnd() } });
const fail = (res, code, message, status = 400) => json(res, status, { error: { code, message, log_id: rnd() } });

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

function auth(req) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  return tokens.get(t);
}

function issue(open_id) {
  const at = 'act.' + rnd(), rt = 'rft.' + rnd();
  tokens.set(at, open_id); refresh.set(rt, open_id);
  return { access_token: at, refresh_token: rt, open_id, expires_in: 86400, refresh_expires_in: 31536000,
    scope: 'user.info.basic,user.info.profile,user.info.stats,video.list,video.upload,video.publish', token_type: 'Bearer' };
}


// ================= SHOPEE AFFILIATE GIẢ LẬP =================
// Dùng thử: App ID bất kỳ, Secret = demo
const SP_SECRET = 'demo';
const CATS = {
  'nồi chiên': ['Nồi chiên không dầu 5L', 'Nồi chiên không dầu 7.5L cảm ứng', 'Nồi chiên hấp đa năng 12L'],
  'son': ['Son kem lì mịn môi', 'Son dưỡng có màu', 'Son tint bóng lâu trôi'],
  'serum': ['Serum B5 phục hồi da', 'Serum vitamin C sáng da', 'Serum HA cấp ẩm'],
  'tai nghe': ['Tai nghe bluetooth chống ồn', 'Tai nghe true wireless pin 30h', 'Tai nghe gaming có mic'],
  'ốp lưng': ['Ốp lưng chống sốc iPhone', 'Ốp lưng MagSafe trong suốt', 'Ốp lưng da cao cấp'],
  'áo thun': ['Áo thun nam cotton basic', 'Áo thun oversize unisex', 'Áo polo nam co giãn'],
  'bình giữ nhiệt': ['Bình giữ nhiệt 1L inox 304', 'Ly giữ nhiệt có ống hút', 'Bình nước thể thao 2L'],
  'kem chống nắng': ['Kem chống nắng nâng tông SPF50', 'Xịt chống nắng body', 'Kem chống nắng cho da dầu'],
};
const spProducts = [];
let seed = 7;
const srand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (const [kw, names] of Object.entries(CATS)) {
  for (const base of names) {
    for (let v = 0; v < 4; v++) {
      const price = Math.round((50 + srand() * 1500) / 1) * 1000;
      const rate = [0.03, 0.05, 0.07, 0.1, 0.12, 0.15][Math.floor(srand() * 6)];
      const id = String(20000000000 + spProducts.length * 7919);
      const shop = ['Shop Mall Chính Hãng', 'Gia Dụng Xanh', 'Beauty House', 'TechZone', 'Thời Trang Nam Việt'][Math.floor(srand() * 5)];
      spProducts.push({
        kw, itemId: id, shopId: String(300000 + Math.floor(srand() * 9000)), shopName: shop,
        productName: `${base}${v ? ' – mẫu ' + (v + 1) : ''}`, imageUrl: '', priceMin: String(price), priceMax: String(Math.round(price * (1 + srand() * 0.3) / 1000) * 1000),
        commissionRate: String(rate), commission: String(Math.round(price * rate)), sales: Math.floor(srand() * 20000), ratingStar: (4 + srand()).toFixed(1),
        productCatIds: [100000 + Object.keys(CATS).indexOf(kw)],
        productLink: `https://shopee.vn/product/${300000}/${id}`, offerLink: `https://s.shopee.vn/demo${id.slice(-5)}`,
      });
    }
  }
}
const spOrders = [];
function addOrders(n, utm, items, maxDaysAgo) {
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < n; i++) {
    const p = items[Math.floor(Math.random() * items.length)];
    const qty = Math.random() < 0.8 ? 1 : 2;
    const t = now - Math.floor(Math.random() * maxDaysAgo * 86400);
    const r = Math.random();
    spOrders.push({
      purchaseTime: t, clickTime: t - Math.floor(Math.random() * 7200), conversionId: String(9000000 + spOrders.length),
      checkoutId: String(8000000 + spOrders.length), utmContent: utm,
      orders: [{ orderId: '2412' + String(100000 + spOrders.length), orderStatus: r < 0.55 ? 'COMPLETED' : r < 0.88 ? 'PENDING' : 'CANCELLED',
        items: [{ itemId: p.itemId, itemName: p.productName, itemPrice: p.priceMin, actualAmount: String(Number(p.priceMin) * qty), qty,
          imageUrl: '', shopName: p.shopName, itemTotalCommission: String(Math.round(Number(p.priceMin) * qty * Number(p.commissionRate))) }] }],
    });
  }
}
addOrders(260, 'affstudio----', spProducts, 90);
spOrders.forEach((o) => { o.estimatedTotalCommission = o.orders[0].items[0].itemTotalCommission; });
const scrolls = new Map();

function spReply(res, data, errors) {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(errors ? { errors, data: null } : { data }));
}
function argStr(q, name) { const m = new RegExp(name + '\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")').exec(q); return m ? JSON.parse(m[1]) : null; }
function argNum(q, name) { const m = new RegExp(name + '\\s*:\\s*(\\d+)').exec(q); return m ? Number(m[1]) : null; }

function handleShopee(req, res, body) {
  const auth = /SHA256 Credential=([^,]+), Timestamp=(\d+), Signature=([0-9a-f]+)/.exec(req.headers.authorization || '');
  if (!auth) return spReply(res, null, [{ message: 'Invalid Authorization Header', extensions: { code: 10020 } }]);
  const [, appId, ts, sig] = auth;
  const expect = crypto.createHash('sha256').update(appId + ts + body.toString() + SP_SECRET).digest('hex');
  if (sig !== expect) return spReply(res, null, [{ message: 'Invalid Signature (bản demo: Secret phải là "demo")', extensions: { code: 10020 } }]);
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return spReply(res, null, [{ message: 'Invalid Timestamp', extensions: { code: 10020 } }]);
  const q = JSON.parse(body.toString()).query;

  if (q.includes('generateShortLink')) {
    const url = argStr(q, 'originUrl');
    const subs = JSON.parse((/subIds\s*:\s*(\[[^\]]*\])/.exec(q) || [, '[]'])[1]);
    const link = 'https://s.shopee.vn/' + rnd().slice(0, 9);
    const item = spProducts.find((p) => url.includes(p.itemId));
    if (item) addOrders(3 + Math.floor(Math.random() * 6), subs.join('-'), [item], 5); // giả lập đơn về từ link mới
    return spReply(res, { generateShortLink: { shortLink: link } });
  }
  if (q.includes('productOfferV2')) {
    let list = spProducts.slice();
    const kw = (argStr(q, 'keyword') || '').toLowerCase();
    if (kw) list = list.filter((p) => p.productName.toLowerCase().includes(kw) || p.kw.includes(kw));
    const itemId = argNum(q, 'itemId'); if (itemId) list = list.filter((p) => p.itemId === String(itemId));
    const sort = argNum(q, 'sortType') || 1;
    const by = { 2: (a, b) => b.sales - a.sales, 3: (a, b) => b.priceMin - a.priceMin, 4: (a, b) => a.priceMin - b.priceMin, 5: (a, b) => b.commission - a.commission }[sort];
    if (by) list.sort(by);
    if (argNum(q, 'listType') === 2) list = list.sort((a, b) => b.sales - a.sales).slice(0, 30);
    const limit = argNum(q, 'limit') || 10, page = argNum(q, 'page') || 1;
    const nodes = list.slice((page - 1) * limit, page * limit).map(({ kw: _k, ...p }) => p);
    return spReply(res, { productOfferV2: { nodes, pageInfo: { page, limit, hasNextPage: page * limit < list.length } } });
  }
  if (q.includes('conversionReport')) {
    const start = argNum(q, 'purchaseTimeStart') || 0, end = argNum(q, 'purchaseTimeEnd') || 9e12;
    const limit = Math.min(argNum(q, 'limit') || 500, 500);
    const sid = argStr(q, 'scrollId');
    const list = spOrders.filter((o) => o.purchaseTime >= start && o.purchaseTime <= end).sort((a, b) => b.purchaseTime - a.purchaseTime);
    const offset = sid ? scrolls.get(sid) || 0 : 0;
    const nodes = list.slice(offset, offset + limit);
    const more = offset + limit < list.length;
    const nsid = more ? rnd() : '';
    if (more) scrolls.set(nsid, offset + limit);
    return spReply(res, { conversionReport: { nodes, pageInfo: { scrollId: nsid, hasNextPage: more } } });
  }
  spReply(res, null, [{ message: 'Unsupported query in demo' }]);
}

const scriptSample = (images, prompt = '') => ({ character: prompt.includes('<nhan_vat>') ? 'Vietnamese woman, 25, long black hair, beige apron' : '', facts: ['Có móc treo tường', 'Một thùng nhiều gói'], price: 99000, images: Array.from({ length: images }, (_, i) => ({ image: i + 1, score: 9 - i * 3, note: i ? 'Nhiều chữ quảng cáo' : 'Rõ sản phẩm, hợp cảnh mở đầu' })), hooks: [prompt.match(/Kiểu video: ([^.]+)\./)?.[1] || 'Bếp hết chỗ để khăn giấy?', 'Treo một phát là gọn', 'Nhà đông khách nhớ xem'], scenes: [
    { shot: `Quay mặt bếp bừa bộn (bản mẫu, đã nhận ${images} ảnh)`, voice: 'Bếp nhà bạn có hay thiếu chỗ để khăn giấy không?', seconds: 4, image: images ? 1 : 0, person: true, prompt: 'The character in a small Vietnamese kitchen looks at a cluttered counter, slow push-in, soft daylight, vertical 9:16. Keep the product exactly as in the photo, no added text.' },
    { shot: 'Cận cảnh treo sản phẩm lên tường', voice: 'Loại này treo thẳng lên tường, rút một tay là được.', seconds: 5, image: images > 1 ? 2 : 0, prompt: 'Close-up of a hand hanging the product on a wall hook, static camera, vertical 9:16.' },
    { shot: 'Dùng ảnh sản phẩm', voice: 'Ai thấy hợp thì xem giá trong giỏ nha.', seconds: 4, image: images ? 1 : 0, prompt: '' }],
    caption: 'Góc bếp gọn hơn với khăn giấy treo tường.', hashtags: ['#giadung', '#donnhadontet', '#gocbep'] });

// Yêu cầu sửa lời thoại: lần đầu cố ý trả ngắn để thử việc nhờ viết lại
const rewriteSample = (prompt) => {
  const want = Number(prompt.match(/cần dài khoảng (\d+) ký tự/)[1]), n = prompt.includes('<ban_vua_viet>') ? want : want * 0.6;
  const s = ['Nhà đông người thì giấy hết nhanh lắm.', 'Để một bịch ở bếp, lúc cần chỉ việc rút.', 'Ăn xong lau bàn cũng tiện.', 'Khách tới chơi có sẵn giấy mời khách.'];
  let t = ''; for (let i = 0; t.length < n - 40; i++) t += s[i % s.length] + ' ';
  return { voice: t + 'Ai thấy hợp thì xem giá trong giỏ nha.' };
};
const aiSample = (prompt, images) => (prompt.includes('làm ảnh bìa') ? { image: images, title: 'Bếp gọn, giấy luôn sẵn', reason: 'Sản phẩm to, nền sạch, ít chữ' } : prompt.includes('<loi_thoai>') ? rewriteSample(prompt) : scriptSample(images, prompt));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  const body = await readBody(req);

  if (p === '/shopee/graphql') return handleShopee(req, res, body);

  // Claude giả lập: khóa "demo"
  if (p === '/claude/v1/models' || p === '/claude/v1/messages') {
    if ((req.headers['x-api-key'] || req.headers.authorization?.replace('Bearer ', '')) !== 'demo') return json(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    if (p.endsWith('models')) return json(res, 200, { data: [], has_more: false, first_id: null, last_id: null });
    const b = JSON.parse(body.toString()), images = b.messages[0].content.filter((c) => c.type === 'image').length;
    const out = aiSample(b.messages[0].content.at(-1).text, images);
    await new Promise((ok) => setTimeout(ok, 700));
    return json(res, 200, { id: 'msg_demo', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
      content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: JSON.stringify(out) }] });
  }

  // Gemini giả lập: khóa "demo"; khóa "hetluot" thì bản chính báo hết lượt, bản Lite vẫn chạy; "hetsach" thì cả hai đều hết
  if (p.startsWith('/gemini/v1beta/models')) {
    const key = req.headers['x-goog-api-key'];
    if (req.method === 'POST' && (key === 'matmang' || (key === 'chapchon' && (server.drops = (server.drops || 0) + 1) % 3))) return req.socket.destroy(); // thử mạng rớt
    if (req.method === 'POST' && key === 'trangloi') { res.writeHead(503, { 'Content-Type': 'text/html' }); return res.end('<html>'); }
    if (!['demo', 'hetluot', 'hetsach', 'matmang', 'chapchon', 'trangloi', 'giuachung'].includes(key)) return json(res, 400, { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
    if (req.method === 'GET') return json(res, 200, { models: [] });
    if (key === 'giuachung' && !p.includes('lite') && (server.writes = (server.writes || 0) + 1) > 1) return json(res, 400, { error: { code: 400, message: 'Lỗi thử giữa chừng' } });
    if (key === 'hetsach' || (key === 'hetluot' && !p.includes('lite'))) return json(res, 429, { error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } });
    const parts = JSON.parse(body.toString()).contents[0].parts, images = parts.filter((x) => x.inlineData).length;
    await new Promise((ok) => setTimeout(ok, 700));
    return json(res, 200, { candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'nghĩ', thought: true }, { text: JSON.stringify(aiSample(parts.at(-1).text, images)) }] } }] });
  }

  // Vclip giả lập: khóa "demo", trả về tiếng bíp dài theo số ký tự
  if (p === '/vclip/json-rpc') {
    const { method, input = {} } = JSON.parse(body.toString() || '{}');
    if (req.headers.authorization !== 'Bearer demo') return json(res, 200, { error: { code: 'INTERNAL_ERROR', message: 'Unauthorized' } });
    if (method === 'ttsLongText') return json(res, 200, { projectExportId: `x-${Math.max(1, Math.round(input.text.length / 25 / (input.speed || 1)))}` });
    const s = Number(String(input.projectExportId).split('-')[1]);
    if (!String(input.projectExportId).startsWith('x-')) return json(res, 200, { error: { code: 'NOT_FOUND', message: 'Export not found' } });
    return json(res, 200, { state: 'completed', url: `http://127.0.0.1:${PORT}/vclip/audio?s=${s}` });
  }
  if (p === '/vclip/audio') {
    const n = 16000 * Number(url.searchParams.get('s')), wav = Buffer.alloc(44 + n * 2);
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin(i * 0.17) * 9000), 44 + i * 2);
    res.writeHead(200, { 'Content-Type': 'audio/wav' });
    return res.end(wav);
  }

  if (p === '/v2/auth/authorize/') {
    // giả lập người dùng bấm "Cho phép"
    const open_id = '-000' + rnd();
    userSeq++;
    users.set(open_id, { open_id, username: `shop.mau.${userSeq}`, display_name: `Shop mẫu ${userSeq}`,
      avatar_url: '', follower_count: 1000 * userSeq + 523, likes_count: 20000 * userSeq, video_count: 12 });
    seedVideos(open_id);
    const code = 'code.' + rnd(); codes.set(code, open_id);
    if (url.searchParams.get('code_challenge')) pkce.set(code, url.searchParams.get('code_challenge'));
    const back = new URL(url.searchParams.get('redirect_uri'));
    back.searchParams.set('code', code); back.searchParams.set('state', url.searchParams.get('state'));
    res.writeHead(302, { Location: back.toString() }); return res.end();
  }

  if (p === '/v2/oauth/token/') {
    const f = new URLSearchParams(body.toString());
    if (f.get('grant_type') === 'authorization_code') {
      const open_id = codes.get(f.get('code'));
      if (!open_id) return json(res, 400, { error: 'invalid_grant', error_description: 'code sai' });
      const ch = pkce.get(f.get('code'));
      if (ch && crypto.createHash('sha256').update(f.get('code_verifier') || '').digest('hex') !== ch) {
        return json(res, 400, { error: 'invalid_grant', error_description: 'code_verifier sai' });
      }
      codes.delete(f.get('code'));
      return json(res, 200, issue(open_id));
    }
    if (f.get('grant_type') === 'refresh_token') {
      const open_id = refresh.get(f.get('refresh_token'));
      if (!open_id) return json(res, 400, { error: 'invalid_grant', error_description: 'refresh token sai' });
      return json(res, 200, issue(open_id));
    }
    return json(res, 400, { error: 'unsupported_grant_type' });
  }
  if (p === '/v2/oauth/revoke/') return json(res, 200, {});

  if (p.startsWith('/upload/') && req.method === 'PUT') {
    const u = uploads.get(p.split('/')[2]);
    if (!u) return fail(res, 'not_found', 'upload', 404);
    const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(req.headers['content-range'] || '');
    if (!m || Number(m[3]) !== u.size || body.length !== Number(m[2]) - Number(m[1]) + 1) return fail(res, 'bad_range', 'Content-Range sai');
    u.received += body.length;
    res.writeHead(u.received >= u.size ? 201 : 206, { 'Content-Range': `bytes 0-${u.received - 1}/${u.size}` });
    if (u.received >= u.size) u.doneAt = Date.now();
    return res.end();
  }

  const open_id = auth(req);
  if (!open_id) return fail(res, 'access_token_invalid', 'token không hợp lệ', 401);
  const data = body.length ? JSON.parse(body.toString()) : {};

  if (p === '/v2/user/info/') return ok(res, { user: users.get(open_id) });

  if (p === '/v2/post/publish/creator_info/query/') {
    const u = users.get(open_id);
    return ok(res, { creator_avatar_url: '', creator_username: u.username, creator_nickname: u.display_name,
      privacy_level_options: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
      comment_disabled: false, duet_disabled: false, stitch_disabled: true, max_video_post_duration_sec: 600 });
  }

  if (p === '/v2/post/publish/video/init/' || p === '/v2/post/publish/inbox/video/init/') {
    const s = data.source_info || {};
    if (s.source !== 'FILE_UPLOAD' || !s.video_size || !s.chunk_size || !s.total_chunk_count) return fail(res, 'invalid_params', 'source_info thiếu');
    if (p.includes('/video/init/') && !p.includes('inbox')) {
      const opts = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'];
      if (!opts.includes(data.post_info?.privacy_level)) return fail(res, 'privacy_level_option_mismatch', 'privacy sai');
    }
    const id = rnd(), publish_id = 'v_pub_file~v2.' + rnd();
    uploads.set(id, { open_id, size: s.video_size, received: 0, publish_id, mode: p.includes('inbox') ? 'draft' : 'direct', title: data.post_info?.title });
    publishes.set(publish_id, id);
    return ok(res, { publish_id, upload_url: `http://127.0.0.1:${PORT}/upload/${id}?upload_token=${rnd()}` });
  }

  if (p === '/v2/post/publish/status/fetch/') {
    const u = uploads.get(publishes.get(data.publish_id));
    if (!u) return fail(res, 'invalid_publish_id', 'không thấy');
    if (u.received < u.size) return ok(res, { status: 'PROCESSING_UPLOAD', uploaded_bytes: u.received });
    if (u.mode === 'draft') return ok(res, { status: 'SEND_TO_USER_INBOX' });
    if (!u.videoId) {
      u.videoId = String(7400000000000000000n + BigInt(Math.floor(Math.random() * 1e15)));
      videos.get(u.open_id).unshift({ id: u.videoId, title: u.title || '', cover_image_url: '', share_url: 'https://www.tiktok.com/',
        duration: 20, create_time: Math.floor(Date.now() / 1000), view_count: 345, like_count: 21, comment_count: 2, share_count: 1 });
    }
    return ok(res, { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [u.videoId] });
  }

  if (p === '/v2/video/list/') {
    const list = videos.get(open_id) || [];
    // mô phỏng lượt xem tăng dần
    list.forEach((v) => { v.view_count += Math.floor(Math.random() * 500); });
    const max = Math.min(data.max_count || 10, 20);
    const startIdx = data.cursor ? list.findIndex((v) => v.create_time * 1000 < data.cursor) : 0;
    const page = startIdx < 0 ? [] : list.slice(startIdx, startIdx + max);
    const last = page[page.length - 1];
    return ok(res, { videos: page, cursor: last ? last.create_time * 1000 : 0, has_more: startIdx + max < list.length });
  }

  fail(res, 'not_found', p, 404);
});

function start(port = 4000) {
  PORT = port;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => {
      console.log(`[demo] Máy chủ TikTok & Shopee giả lập chạy tại http://localhost:${PORT}`);
      resolve(PORT);
    });
  });
}

module.exports = { start };
if (require.main === module) start(Number(process.env.MOCK_PORT || 4000));
