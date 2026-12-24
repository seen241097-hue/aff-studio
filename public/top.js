// AFF Studio – Top sản phẩm affiliate (dùng chung hàm của app.js và shopee.js)
'use strict';

const top_ = { tab: 'market', days: 30, source: '', sort: 'commission', q: '', limit: 50, data: null };

// key, nhãn, cách hiển thị, giải thích
const TOP_COLS = [
  ['orders', 'Đơn', (v) => nf.format(v), 'Số đơn hợp lệ, không tính đơn hủy và chưa thanh toán'],
  ['qty', 'SL bán', (v) => nf.format(v), 'Số sản phẩm đã bán'],
  ['gmv', 'Doanh số', (v) => money(v), 'Tổng giá trị khách mua'],
  ['commission', 'Hoa hồng', (v) => vnd(v), 'Hoa hồng ước tính của đơn hợp lệ'],
  ['per_order', 'HH / đơn', (v) => (v == null ? '–' : vnd(v)), 'Hoa hồng trung bình mỗi đơn'],
  ['rate', '% HH thực', (v) => ratePct(v), 'Hoa hồng chia doanh số'],
  ['cancel', '% hủy', (v) => ratePct(v), 'Đơn hủy hoặc không hợp lệ trên tổng số đơn'],
];
const TOP_PREV = { orders: 'prev_orders', qty: 'prev_qty', gmv: 'prev_gmv', commission: 'prev_commission' };
const PLATFORM = { shopee: ['Shopee', 'warn'], tiktok: ['TikTok', 'violet'] };

async function renderTop() {
  top_.data = await api(`/top?days=${top_.days}${top_.source ? '&source=' + top_.source : ''}`);
  await spLoadAccounts();
  const d = top_.data, t = d.total;
  const opt = (v, l) => `<option value="${v}" ${top_.source === v ? 'selected' : ''}>${esc(l)}</option>`;
  const change = (a, b) => {
    if (!b) return '<div class="d" style="color:var(--muted)">chưa có kỳ trước</div>';
    const r = Math.round(((a - b) / b) * 100);
    return `<div class="d ${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '+' : ''}${r}% so với kỳ trước</div>`;
  };
  view.innerHTML = `
  <div class="head"><div><h1>Top sản phẩm affiliate</h1><p class="sub">${top_.tab === 'mine' ? 'Xếp hạng theo đơn thật của bạn trên Shopee và TikTok Shop.' : 'Sản phẩm hot và tiềm năng của sàn để chọn làm affiliate.'}</p></div>
    <div class="row"><button class="pill ${top_.tab === 'market' ? 'on' : ''}" data-ttab="market">Sản phẩm của sàn</button><button class="pill ${top_.tab === 'mine' ? 'on' : ''}" data-ttab="mine">Đơn của tôi</button></div></div>
  ${top_.tab === 'market' ? '<div id="top-body"></div>' : `
  <div class="row" style="gap:10px">
    <label class="sr" for="top-src">Nguồn đơn</label><select id="top-src">${opt('', 'Tất cả nguồn')}
      ${d.accounts.shopee.length ? opt('shopee', 'Shopee – tất cả') : ''}${d.accounts.shopee.map((a) => opt('shopee:' + a.id, 'Shopee – ' + a.name)).join('')}
      ${d.accounts.tiktok.length ? opt('tiktok', 'TikTok – tất cả') : ''}${d.accounts.tiktok.map((a) => opt('tiktok:' + a.id, 'TikTok – ' + a.name)).join('')}</select>
    ${[7, 30, 90].map((n) => `<button class="pill ${top_.days === n ? 'on' : ''}" data-tdays="${n}">${n} ngày</button>`).join('')}
    <label class="sr" for="top-q">Tìm sản phẩm</label><input type="search" id="top-q" value="${esc(top_.q)}" placeholder="Tìm sản phẩm, shop…" style="flex:1 1 180px">
    <button class="btn" id="top-import">Nhập báo cáo</button><button class="btn" id="top-csv">Xuất CSV</button>
  </div>
  <div class="cards">
    <div class="card"><div class="k">Hoa hồng ước tính</div><div class="v up" title="${vnd(t.commission)}">${money(t.commission)}</div>${change(t.commission, t.prev_commission)}</div>
    <div class="card"><div class="k">Trong đó đơn đã hoàn thành</div><div class="v" title="${vnd(t.commission_done)}">${money(t.commission_done)}</div></div>
    <div class="card"><div class="k">Đơn hàng</div><div class="v">${nf.format(t.orders)}</div>${change(t.orders, t.prev_orders)}</div>
    <div class="card"><div class="k">Doanh số</div><div class="v" title="${vnd(t.gmv)}">${money(t.gmv)}</div>${change(t.gmv, t.prev_gmv)}</div>
    <div class="card"><div class="k">Sản phẩm ra đơn</div><div class="v">${nf.format(d.products.filter((p) => p.orders).length)}</div></div>
  </div>
  <div id="top-body"></div>`}`;

  $$('[data-ttab]').forEach((b) => b.addEventListener('click', () => { top_.tab = b.dataset.ttab; renderTop(); }));
  if (top_.tab === 'market') return renderMarket();
  drawTop();
  $('#top-src').onchange = (e) => { top_.source = e.target.value; top_.limit = 50; renderTop(); };
  $$('[data-tdays]').forEach((b) => b.addEventListener('click', () => { top_.days = Number(b.dataset.tdays); renderTop(); }));
  $('#top-q').oninput = (e) => { top_.q = e.target.value; drawTop(); };
  $('#top-import').onclick = topImportDialog;
  $('#top-csv').onclick = topCsv;
  view.onclick = (e) => {
    const s = e.target.closest('[data-tsort]'); if (s) { top_.sort = s.dataset.tsort; drawTop(); $(`[data-tsort="${top_.sort}"]`).focus(); }
    if (e.target.closest('#top-more')) { top_.limit += 100; drawTop(); }
  };
}

// Danh sách đã xếp hạng theo chỉ số đang chọn; hạng kỳ trước tính trên cả sản phẩm nay không còn đơn
function topRanked() {
  const key = top_.sort;
  const all = top_.data.products.map((p) => ({
    ...p,
    per_order: p.orders ? p.commission / p.orders : null,
    rate: p.gmv ? p.commission / p.gmv : null,
    cancel: p.orders + p.cancelled ? p.cancelled / (p.orders + p.cancelled) : null,
  }));
  const val = (p, k) => (p[k] == null ? -1 : p[k]);
  const list = all.filter((p) => p.orders || p.cancelled).sort((a, b) => val(b, key) - val(a, key) || b.commission - a.commission || b.orders - a.orders);
  const pk = TOP_PREV[key];
  if (pk) {
    const before = new Map(all.filter((p) => p.prev_orders).sort((a, b) => b[pk] - a[pk]).map((p, i) => [p.platform + p.k, i + 1]));
    list.forEach((p) => { p.before = before.get(p.platform + p.k) || null; });
    list.compared = before.size > 0;
  }
  list.forEach((p, i) => { p.rank = i + 1; });
  return list;
}

function drawTop() {
  const out = $('#top-body'), d = top_.data;
  const ranked = topRanked();
  const q = top_.q.trim().toLowerCase();
  const list = q ? ranked.filter((p) => `${p.name || ''} ${p.shop_name || ''} ${p.item_id || ''}`.toLowerCase().includes(q)) : ranked;
  if (!ranked.length) {
    out.innerHTML = `<div class="panel empty">Chưa có đơn nào trong ${d.days} ngày qua. Bấm <b>Nhập báo cáo</b> để đưa đơn từ TikTok Shop hoặc Shopee vào.</div>`;
    return;
  }
  const max = Math.max(...ranked.map((p) => p[top_.sort] || 0)) || 1;
  const move = (p) => {
    if (!ranked.compared) return '';
    if (!p.before) return '<div class="small" style="color:var(--accent)">Mới</div>';
    const n = p.before - p.rank;
    return n ? `<div class="small" style="color:${n > 0 ? 'var(--accent)' : 'var(--bad)'}" title="Kỳ trước hạng ${p.before}">${n > 0 ? '▲' : '▼'} ${Math.abs(n)}</div>` : '<div class="small" title="Giữ nguyên hạng">=</div>';
  };
  out.innerHTML = `<p class="small" style="margin:0 0 8px">${nf.format(list.length)} sản phẩm · bấm tên cột để xếp hạng theo chỉ số đó${ranked.compared ? ` · ▲▼ là thay đổi hạng so với ${d.days} ngày trước đó` : ''}${d.unnamed ? ` · ${nf.format(d.unnamed)} đơn không có thông tin sản phẩm nên không xếp hạng` : ''}</p>
  ${list.length ? `<div class="tablewrap"><table class="t" style="min-width:1060px"><thead><tr><th scope="col" style="width:64px">Hạng</th><th scope="col">Sản phẩm</th>
    ${TOP_COLS.map(([k, l, , tip]) => `<th scope="col" class="num" ${top_.sort === k ? 'aria-sort="descending"' : ''}><button type="button" data-tsort="${k}" title="${tip}" style="background:none;border:0;padding:4px 0;font:inherit;cursor:pointer;white-space:nowrap;color:${top_.sort === k ? 'var(--accent)' : 'inherit'}">${l}${top_.sort === k ? ' ▼' : ''}</button></th>`).join('')}
    <th scope="col" class="num">Đơn cuối</th></tr></thead><tbody>
    ${list.slice(0, top_.limit).map((p) => { const [pl, cls] = PLATFORM[p.platform]; return `<tr>
      <td><b style="font-size:${p.rank <= 3 ? 20 : 15}px;color:${p.rank <= 3 ? 'var(--accent)' : 'inherit'}">${p.rank}</b>${move(p)}</td>
      <th scope="row" style="font-weight:600;min-width:260px"><div class="acc">${thumb(p.image_url, 40)}<div style="min-width:0;flex:1">
        ${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener" style="color:inherit">${esc(p.name || p.item_id)}</a>` : esc(p.name || p.item_id)}
        <div class="small" style="margin-top:4px"><span class="tag ${cls}" style="padding:1px 8px;font-size:11px">${pl}</span> ${esc(p.shop_name || '')}</div>
        <div class="hbar" style="height:4px"><div style="width:${((p[top_.sort] || 0) / max) * 100}%"></div></div></div></div></th>
      ${TOP_COLS.map(([k, , f]) => `<td class="num" style="white-space:nowrap">${top_.sort === k ? `<b>${f(p[k])}</b>` : f(p[k])}</td>`).join('')}
      <td class="num small">${p.last_order ? fmtTime(p.last_order * 1000).slice(0, 5) : '–'}</td></tr>`; }).join('')}
  </tbody></table></div>${list.length > top_.limit ? '<div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="top-more">Xem thêm</button></div>' : ''}`
    : '<div class="panel empty">Không có sản phẩm khớp từ khóa.</div>'}`;
}

function topImportDialog() {
  const { shopee, tiktok } = top_.data.accounts;
  const manual = shopee.filter((a) => a.manual);
  const rows = (list, kind) => list.map((a) => `<div class="row" style="justify-content:space-between"><span>${esc(a.name)}<span class="small"> · ${a.updated ? 'cập nhật ' + fmtTime(a.updated) : 'chưa nhập'}</span></span>
    <button type="button" class="btn sm" data-imp="${kind}:${a.id}">Chọn file</button></div>`).join('');
  const d = openDialog('Nhập báo cáo đơn affiliate', `
    <b>TikTok Shop</b>
    <p class="small" style="margin:0;line-height:1.5">TikTok không cho app tự lấy đơn affiliate. Bạn tải báo cáo đơn hàng affiliate trong TikTok Shop (CSV hoặc Excel), rồi chọn đúng tài khoản để nhập.</p>
    ${tiktok.length ? rows(tiktok, 'tiktok') : '<p class="small" style="margin:0">Chưa có tài khoản TikTok. <a href="#accounts" data-close>Kết nối tài khoản</a> trước.</p>'}
    <b>Shopee</b>
    ${manual.length ? rows(manual, 'shopee') : ''}
    <p class="small" style="margin:0;line-height:1.5">${!shopee.length ? 'Chưa có tài khoản Shopee. <a href="#sp-accounts" data-close>Thêm tài khoản</a> trước.' : shopee.length > manual.length ? 'Tài khoản Shopee có API tự cập nhật, không cần nhập file.' : ''}</p>`);
  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-imp]'); if (!b) return;
    const [kind, id] = b.dataset.imp.split(':');
    d.close();
    importReport(id, renderTop, kind === 'tiktok' ? '/api/top/tiktok/' : undefined);
  });
}

function topCsv() {
  // Ô bắt đầu bằng = + - @ có thể bị Excel hiểu là công thức
  const cell = (x) => { const s = String(x ?? ''); return `"${(typeof x === 'string' && /^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
  const rows = [['hang', 'nen_tang', 'ma_san_pham', 'san_pham', 'shop', 'don', 'so_luong', 'doanh_so', 'hoa_hong', 'hoa_hong_da_hoan_thanh', 'hoa_hong_moi_don', 'ty_le_hoa_hong', 'don_huy', 'ty_le_huy', 'don_ky_truoc', 'hoa_hong_ky_truoc']];
  const r3 = (v) => (v == null ? '' : Math.round(v * 1000) / 1000);
  topRanked().forEach((p) => rows.push([p.rank, PLATFORM[p.platform][0], p.item_id, p.name, p.shop_name, p.orders, p.qty, Math.round(p.gmv), Math.round(p.commission), Math.round(p.commission_done),
    p.per_order == null ? '' : Math.round(p.per_order), r3(p.rate), p.cancelled, r3(p.cancel), p.prev_orders, Math.round(p.prev_commission)]));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
  a.download = `top-san-pham-${top_.days}ngay.csv`; a.click();
}

// ---------- Sản phẩm hot của sàn ----------

const MK_VIEWS = {
  potential: ['Tiềm năng', 'Điểm cao nhưng chưa nằm trong 10% bán chạy nhất, thường ít người làm hơn'],
  hot: ['Đang hot', 'Lượt bán cao nhất'],
  rising: ['Tăng nhanh', 'Lượt bán tăng nhiều nhất mỗi ngày giữa các lần cập nhật'],
  money: ['Hoa hồng cao', 'Hoa hồng mỗi sản phẩm cao nhất'],
  starred: ['Đã đánh dấu', 'Sản phẩm bạn đã đánh dấu'],
};
const mk = { platform: 'shopee', view: 'potential', q: '', cat: '', minRate: '', priceMax: '', limit: 50, data: null };

async function renderMarket() {
  mk.data = await api('/market/' + mk.platform);
  if (top_.tab !== 'market' || !$('#top-body')) return;
  const d = mk.data, cats = [...new Set(d.items.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
  if (!cats.includes(mk.cat)) mk.cat = '';
  $('#top-body').innerHTML = `<div style="display:flex;flex-direction:column;gap:16px">
  <div class="row" style="justify-content:space-between"><div class="row">
      ${[['shopee', 'Shopee'], ['tiktok', 'TikTok Shop']].map(([k, l]) => `<button class="pill ${mk.platform === k ? 'on' : ''}" data-mkp="${k}">${l}</button>`).join('')}
      <span class="small">${d.updated ? `${nf.format(d.items.length)} sản phẩm · cập nhật ${fmtTime(d.updated)}` : 'Chưa có dữ liệu'}</span></div>
    <div class="row">${d.api ? '<button class="btn primary" id="mk-sync">Cập nhật từ Shopee</button>' : ''}<button class="btn ${d.api ? '' : 'primary'}" id="mk-import">Nhập danh sách sản phẩm</button>
      <button class="btn" id="mk-help">Lấy dữ liệu ở đâu?</button>${d.items.length ? '<button class="btn" id="mk-clear">Xóa dữ liệu</button>' : ''}</div></div>
  ${d.items.length ? `
  <div class="row">${Object.entries(MK_VIEWS).map(([k, [l, t]]) => `<button class="pill ${mk.view === k ? 'on' : ''}" data-mkv="${k}" title="${t}">${l}</button>`).join('')}</div>
  <div class="row">
    <label class="sr" for="mk-q">Tìm</label><input type="search" id="mk-q" value="${esc(mk.q)}" placeholder="Tìm sản phẩm, shop…" style="flex:1 1 200px">
    ${cats.length ? `<label class="sr" for="mk-cat">Ngành hàng</label><select id="mk-cat" style="max-width:260px"><option value="">Mọi ngành hàng</option>${cats.map((c) => `<option ${mk.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
    <label class="small row" style="gap:6px">% HH từ<input type="text" inputmode="decimal" id="mk-rate" value="${esc(mk.minRate)}" style="width:64px"></label>
    <label class="small row" style="gap:6px">Giá đến<input type="text" inputmode="numeric" id="mk-price" value="${esc(mk.priceMax)}" placeholder="₫" style="width:110px"></label></div>
  <div id="mk-list"></div>` : `<section class="panel" style="display:flex;flex-direction:column;gap:12px">${marketHelp()}</section>`}</div>`;
  if (d.items.length) {
    drawMarket();
    for (const [id, k] of [['#mk-q', 'q'], ['#mk-cat', 'cat'], ['#mk-rate', 'minRate'], ['#mk-price', 'priceMax']]) $(id)?.addEventListener('input', (e) => { mk[k] = e.target.value; mk.limit = 50; drawMarket(); });
  }
  view.onclick = marketClick;
}

function marketHelp() {
  return mk.platform === 'shopee' ? `<h2>Lấy sản phẩm của Shopee</h2>
    <ol style="margin:0;padding-left:20px;line-height:1.8"><li>Mở web Shopee Affiliate, vào mục ưu đãi sản phẩm (Product Offer).</li>
      <li>Chọn ngành hàng hoặc sắp xếp theo bán chạy, rồi tích chọn các sản phẩm.</li><li>Bấm <b>Lấy link hàng loạt</b> và tải file CSV.</li><li>Quay lại đây, bấm <b>Nhập danh sách sản phẩm</b>.</li></ol>
    <p class="small" style="margin:0;line-height:1.5">Làm lại mỗi vài ngày để app thấy sản phẩm nào đang tăng nhanh. Khi có Open API của Shopee, app tự lấy danh sách bán chạy mỗi ngày.</p>
    <div class="row"><button type="button" class="btn" data-mkopen="https://affiliate.shopee.vn/offer/product_offer">Mở Shopee Affiliate</button></div>`
    : `<h2>Lấy sản phẩm của TikTok Shop</h2>
    <p style="margin:0;line-height:1.7">Kết nối TikTok hiện tại không cho app đọc sản phẩm của sàn. Bạn xuất danh sách sản phẩm bán chạy (Excel hoặc CSV) từ một công cụ số liệu TikTok Shop như FastMoss hoặc Kalodata, rồi bấm <b>Nhập danh sách sản phẩm</b>.</p>
    <p class="small" style="margin:0;line-height:1.5">Các công cụ này là dịch vụ bên thứ ba, xuất file thường cần gói trả phí, và số bán là ước tính. Nhớ chọn thị trường Việt Nam và tiền VND.</p>
    <div class="row"><button type="button" class="btn" data-mkopen="https://www.fastmoss.com/">Mở FastMoss</button><button type="button" class="btn" data-mkopen="https://www.kalodata.com/">Mở Kalodata</button></div>`;
}

function marketOpen(url) {
  const a = url.includes('shopee.vn') && sp.accounts.find((x) => x.region === 'vn');
  if (a && window.affDesktop) window.affDesktop.openAccount('sp-' + a.id, a.name, url);
  else window.open(url, '_blank', 'noopener');
}

async function marketClick(e) {
  const t = (s) => e.target.closest(s);
  let b;
  if ((b = t('[data-mkp]'))) { mk.platform = b.dataset.mkp; mk.limit = 50; return renderMarket().catch((err) => toast(err.message, true)); }
  if ((b = t('[data-mkv]'))) { mk.view = b.dataset.mkv; mk.limit = 50; $$('[data-mkv]').forEach((x) => x.classList.toggle('on', x === b)); return drawMarket(); }
  if ((b = t('[data-mkopen]'))) return marketOpen(b.dataset.mkopen);
  if (t('#mk-more')) { mk.limit += 100; return drawMarket(); }
  if (t('#mk-help')) { const d = openDialog('Lấy dữ liệu ở đâu?', marketHelp()); d.addEventListener('click', (ev) => { const o = ev.target.closest('[data-mkopen]'); if (o) marketOpen(o.dataset.mkopen); }); return; }
  if (t('#mk-import')) return importReport(mk.platform, renderMarket, '/api/market/', { title: 'Nhập danh sách sản phẩm của sàn',
    note: 'Kiểm tra kỹ cột lượt bán và hoa hồng vì điểm được tính từ đó.', done: (r) => `Đã nhập ${nf.format(r.rows)} sản phẩm` });
  if ((b = t('#mk-clear'))) {
    if (!confirm(`Xóa toàn bộ danh sách sản phẩm ${mk.platform === 'shopee' ? 'Shopee' : 'TikTok Shop'} của sàn và lịch sử lượt bán? Đơn hàng và sản phẩm ở Nghiên cứu sản phẩm không bị ảnh hưởng.`)) return;
    try { await api('/market/' + mk.platform, { method: 'DELETE' }); renderMarket(); } catch (err) { toast(err.message, true); }
    return;
  }
  if ((b = t('#mk-sync'))) {
    b.disabled = true; b.textContent = 'Đang cập nhật…';
    try { const r = await api('/market/shopee/sync', { method: 'POST' }); toast(`Đã cập nhật ${nf.format(r.rows)} sản phẩm`); } catch (err) { toast(err.message, true); }
    return renderMarket();
  }
  const find = (id) => mk.data.items.find((x) => x.item_id === id);
  if ((b = t('[data-mkstar]'))) {
    const p = find(b.dataset.mkstar);
    try { await api(`/market/${mk.platform}/${encodeURIComponent(p.item_id)}`, { method: 'PATCH', body: { starred: !p.starred } }); p.starred = !p.starred; drawMarket(); } catch (err) { toast(err.message, true); }
  }
  if ((b = t('[data-mkvideo]'))) {
    const p = find(b.dataset.mkvideo);
    try { await openStudio({ name: p.name, link: p.link || '', price: p.price }); } catch (err) { toast(err.message, true); }
    return;
  }
  if ((b = t('[data-mkplan]'))) {
    const p = find(b.dataset.mkplan);
    try {
      await api('/sp/products', { method: 'POST', body: { item_id: p.item_id, name: p.name, shop_name: p.shop_name, image_url: p.image_url, product_link: p.link, offer_link: p.offer_link,
        price_min: p.price, price_max: p.price, commission_rate: p.commission_rate, commission: p.commission, sales: p.sales, rating: p.rating } });
      toast('Đã thêm vào Nghiên cứu sản phẩm, có thể gắn vào kế hoạch video');
    } catch (err) { toast(err.message, true); }
  }
  if ((b = t('[data-mkwhy]'))) {
    const p = find(b.dataset.mkwhy);
    openDialog('Vì sao được ' + p.score + ' điểm?', `<b>${esc(p.name)}</b>
      ${p.parts.map((x) => `<div><div class="row" style="justify-content:space-between"><span>${esc(x.label)}</span><b>${x.points == null ? 'chưa có số liệu' : `${x.points}/${x.weight}`}</b></div><div class="hbar"><div style="width:${x.points == null ? 0 : (x.points / x.weight) * 100}%"></div></div></div>`).join('')}
      <p class="small" style="margin:0;line-height:1.5">Mỗi phần so sản phẩm này với các sản phẩm khác trong danh sách bạn đã nhập. Phần chưa có số liệu không bị trừ điểm.${p.rating && p.rating < 4 ? ' Đánh giá dưới 4 sao nên bị giảm 20% điểm.' : ''} Đây là gợi ý, không bảo đảm ra đơn.</p>`, 460);
  }
}

function drawMarket() {
  const out = $('#mk-list'); if (!out) return;
  const num = (v) => { const s = String(v).trim(); return s === '' ? null : Number(s.replace(/[^\d.,]/g, '').replace(',', '.')); };
  const minRate = num(mk.minRate), priceMax = mk.priceMax.trim() ? Number(mk.priceMax.replace(/\D/g, '')) : null;
  const q = mk.q.trim().toLowerCase();
  const key = { potential: 'score', hot: 'sales', rising: 'growth', money: 'commission', starred: 'score' }[mk.view];
  const list = mk.data.items.filter((p) => (!q || `${p.name} ${p.shop_name || ''}`.toLowerCase().includes(q)) && (!mk.cat || p.category === mk.cat)
    && (minRate == null || (p.commission_rate || 0) * 100 >= minRate - 1e-9) && (!priceMax || (p.price != null && p.price <= priceMax))
    && (mk.view === 'starred' ? p.starred : mk.view === 'rising' ? p.growth > 0 : p[key] != null) && (mk.view !== 'potential' || !p.hot))
    .sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1) || (b.sales || 0) - (a.sales || 0));
  const none = { rising: 'Chưa thấy sản phẩm nào tăng. Cần dữ liệu của ít nhất 2 ngày khác nhau, hãy cập nhật danh sách lại sau vài ngày.', starred: 'Chưa đánh dấu sản phẩm nào. Bấm ☆ cạnh sản phẩm để đánh dấu.',
    potential: 'Chưa có sản phẩm phù hợp. Cần từ 5 sản phẩm có lượt bán và hoa hồng để chấm điểm.' }[mk.view];
  const dash = (v, f) => (v == null ? '–' : f(v));
  out.innerHTML = `<p class="small" style="margin:0 0 8px">${esc(MK_VIEWS[mk.view][1])} · ${nf.format(list.length)} sản phẩm</p>
  ${list.length ? `<div class="tablewrap"><table class="t" style="min-width:1060px"><thead><tr><th scope="col" style="width:56px">Hạng</th><th scope="col">Sản phẩm</th><th scope="col" class="num">Điểm</th><th scope="col" class="num">Đã bán</th>
    <th scope="col" class="num">Tăng / ngày</th><th scope="col" class="num">Giá</th><th scope="col" class="num">% HH</th><th scope="col" class="num">HH / sp</th><th scope="col" class="num">Đánh giá</th><th scope="col"><span class="sr">Thao tác</span></th></tr></thead><tbody>
    ${list.slice(0, mk.limit).map((p, i) => `<tr><td><b style="font-size:${i < 3 ? 20 : 15}px;color:${i < 3 ? 'var(--accent)' : 'inherit'}">${i + 1}</b></td>
      <th scope="row" style="font-weight:600;min-width:250px"><div class="acc">${p.image_url ? thumb(p.image_url, 40) : ''}<div style="min-width:0">${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener" style="color:inherit">${esc(p.name)}</a>` : esc(p.name)}
        <div class="small">${[p.shop_name, p.category].filter(Boolean).map(esc).join(' · ')}${p.hot ? ' <span class="tag warn" style="padding:1px 8px;font-size:11px">Hot</span>' : ''}</div></div></div></th>
      <td class="num">${p.score == null ? '–' : `<button type="button" class="tag ${p.score >= 70 ? 'ok' : p.score >= 40 ? 'warn' : 'gray'}" data-mkwhy="${esc(p.item_id)}" title="Xem cách tính" style="border:0;cursor:pointer;font:inherit;font-weight:700">${p.score}</button>`}</td>
      <td class="num">${dash(p.sales, short)}${p.revenue ? `<div class="small">${money(p.revenue)} ₫</div>` : ''}</td>
      <td class="num">${p.growth == null ? '–' : `<span style="color:${p.growth > 0 ? 'var(--accent)' : 'inherit'}" title="${nf.format(p.growth_total)} trong ${p.growth_days} ngày">${p.growth > 0 ? '+' : ''}${short(Math.round(p.growth))}</span>`}</td>
      <td class="num">${dash(p.price, money)}</td><td class="num">${ratePct(p.commission_rate)}</td><td class="num">${dash(p.commission, vnd)}</td><td class="num" style="white-space:nowrap">${p.rating ? '★ ' + Number(p.rating).toFixed(1) : '–'}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm" data-mkstar="${esc(p.item_id)}" aria-pressed="${p.starred}" aria-label="Đánh dấu ${esc(p.name)}">${p.starred ? '★' : '☆'}</button>
        <button class="btn sm primary" data-mkvideo="${esc(p.item_id)}">Làm video</button>${mk.platform === 'shopee' && /^\d+$/.test(p.item_id) && p.link ? `<button class="btn sm" data-mkplan="${esc(p.item_id)}">Lưu nghiên cứu</button>` : ''}</div></td></tr>`).join('')}
  </tbody></table></div>${list.length > mk.limit ? '<div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="mk-more">Xem thêm</button></div>' : ''}`
    : `<div class="panel empty">${none || 'Không có sản phẩm phù hợp với bộ lọc.'}</div>`}`;
}

window.EXTRA_ROUTES.top = renderTop;
