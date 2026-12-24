// AFF Studio – Top sản phẩm affiliate (dùng chung hàm của app.js và shopee.js)
'use strict';

const top_ = { tab: 'mine', days: 30, source: '', sort: 'commission', q: '', limit: 50, data: null, market: { items: [], page: 1, more: false, acc: '', sort: 'sales', from: '' } };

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
  <div class="head"><div><h1>Top sản phẩm affiliate</h1><p class="sub">${top_.tab === 'mine' ? 'Xếp hạng theo đơn thật của bạn trên Shopee và TikTok Shop.' : 'Sản phẩm đang bán chạy trên Shopee để chọn làm video.'}</p></div>
    <div class="row"><button class="pill ${top_.tab === 'mine' ? 'on' : ''}" data-ttab="mine">Đơn của tôi</button><button class="pill ${top_.tab === 'market' ? 'on' : ''}" data-ttab="market">Thị trường Shopee</button></div></div>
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

// ---------- Thị trường Shopee ----------

const MARKET_SORT = { sales: 'Đã bán nhiều nhất', commission: 'Hoa hồng / sản phẩm cao nhất', commission_rate: '% hoa hồng cao nhất', rating: 'Đánh giá cao nhất' };

async function renderMarket() {
  const m = top_.market, apis = sp.accounts.filter((a) => !a.manual);
  if (!apis.some((a) => String(a.id) === m.acc)) m.acc = apis.length ? String(apis[0].id) : '';
  const from = m.acc || 'saved';
  if (m.from !== from) { m.items = []; m.page = 1; }
  try {
    if (!m.items.length) {
      $('#top-body').innerHTML = '<div class="panel empty">Đang tải…</div>';
      await loadMarket();
    }
    m.from = from;
    if (top_.tab === 'market') drawMarket(apis);
  } catch (e) { if ($('#top-body')) $('#top-body').innerHTML = `<div class="panel empty">Lỗi: ${esc(e.message)}</div>`; }
}

async function loadMarket() {
  const m = top_.market;
  if (!m.acc) { m.items = (await api('/sp/products')).products; m.more = false; return; }
  const r = await api(`/sp/search?account_id=${m.acc}&listType=2&sortType=2&page=${m.page}&limit=50`);
  const have = new Set(m.items.map((x) => x.item_id));
  m.items = m.items.concat(r.items.filter((x) => !have.has(x.item_id))); m.more = r.hasNextPage;
}

function drawMarket(apis) {
  const m = top_.market;
  const list = [...m.items].sort((a, b) => (Number(b[m.sort]) || 0) - (Number(a[m.sort]) || 0));
  $('#top-body').innerHTML = `
  ${apis.length ? '' : '<div class="note" role="note" style="margin-bottom:12px">Bảng bán chạy toàn sàn cần Open API của Shopee. Khi chưa có API, bảng này xếp hạng các sản phẩm bạn đã lưu ở <a href="#sp-research">Nghiên cứu sản phẩm</a>.</div>'}
  <div class="row" style="margin-bottom:12px"><label class="small" for="mk-sort">Xếp hạng theo</label><select id="mk-sort">${Object.entries(MARKET_SORT).map(([k, l]) => `<option value="${k}" ${m.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${apis.length ? `<span class="small">${nf.format(list.length)} sản phẩm đã tải từ danh sách bán chạy của Shopee</span>` : ''}</div>
  ${list.length ? `<div class="tablewrap"><table class="t" style="min-width:820px"><thead><tr><th scope="col" style="width:64px">Hạng</th><th scope="col">Sản phẩm</th><th scope="col" class="num">Đã bán</th><th scope="col" class="num">% HH</th>
    <th scope="col" class="num">HH / sp</th><th scope="col" class="num">Giá</th><th scope="col" class="num">Đánh giá</th>${apis.length ? '<th scope="col"><span class="sr">Lưu</span></th>' : ''}</tr></thead><tbody>
    ${list.map((p, i) => `<tr><td><b style="font-size:${i < 3 ? 20 : 15}px;color:${i < 3 ? 'var(--accent)' : 'inherit'}">${i + 1}</b></td>
      <th scope="row" style="font-weight:600"><div class="acc">${thumb(p.image_url, 40)}<div style="min-width:0"><a href="${esc(p.product_link || '#')}" target="_blank" rel="noopener" style="color:inherit">${esc(p.name)}</a><div class="small">${esc(p.shop_name || '')}</div></div></div></th>
      <td class="num">${p.sales == null ? '–' : short(p.sales)}</td><td class="num">${ratePct(p.commission_rate)}</td><td class="num">${p.commission == null ? '–' : vnd(p.commission)}</td><td class="num">${p.price_min == null ? '–' : money(p.price_min)}</td>
      <td class="num">${p.rating ? '★ ' + Number(p.rating).toFixed(1) : '–'}</td>${apis.length ? `<td>${p.saved ? '<span class="tag ok">Đã lưu</span>' : `<button class="btn sm" data-mksave="${esc(p.item_id)}">Lưu</button>`}</td>` : ''}</tr>`).join('')}
  </tbody></table></div>${m.more ? '<div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="mk-more">Tải thêm</button></div>' : ''}` : '<div class="panel empty">Chưa có sản phẩm nào.</div>'}`;
  $('#mk-sort').onchange = (e) => { m.sort = e.target.value; drawMarket(apis); };
  view.onclick = async (e) => {
    const s = e.target.closest('[data-mksave]'), more = e.target.closest('#mk-more');
    if (!s && !more) return;
    (s || more).disabled = true;
    try {
      if (s) { const p = m.items.find((x) => x.item_id === s.dataset.mksave); await api('/sp/products', { method: 'POST', body: p }); p.saved = true; toast('Đã lưu sản phẩm'); }
      else { m.page++; try { await loadMarket(); } catch (err) { m.page--; throw err; } }
      drawMarket(apis);
    } catch (err) { toast(err.message, true); (s || more).disabled = false; }
  };
}

window.EXTRA_ROUTES.top = renderTop;
