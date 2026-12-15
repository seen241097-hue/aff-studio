// AFF Studio – phần Shopee Affiliate (dùng chung các hàm $, esc, api, toast, short... của app.js)
'use strict';

const money = (n) => {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace('.', ',') + ' tỷ';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1).replace('.', ',') + 'tr';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(Math.round(n));
};
const vnd = (n) => new Intl.NumberFormat('vi-VN').format(Math.round(Number(n) || 0)) + ' ₫';
const ratePct = (r) => {
  if (r == null) return '–';
  const v = Math.round(Number(r) * 1000) / 10;
  return (Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',')) + '%';
};
const REGION_LABEL = { vn: 'Việt Nam', sg: 'Singapore', my: 'Malaysia', th: 'Thái Lan', ph: 'Philippines', id: 'Indonesia', tw: 'Đài Loan', br: 'Brazil' };
const ORDER_STATUS = { COMPLETED: ['Hoàn thành', 'ok'], PENDING: ['Đang chờ', 'warn'], CANCELLED: ['Đã hủy', 'bad'], UNPAID: ['Chưa thanh toán', 'gray'], INVALID: ['Không hợp lệ', 'bad'] };
const VSTAT = { idea: 'Ý tưởng', filming: 'Đang quay', ready: 'Sẵn sàng đăng', posted: 'Đã đăng' };
const VORDER = ['idea', 'filming', 'ready', 'posted'];

function thumb(url, size = 44) {
  return url
    ? `<img src="${esc(url)}" alt="" width="${size}" height="${size}" style="border-radius:8px;object-fit:cover;flex:none" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">`
    : `<div aria-hidden="true" style="width:${size}px;height:${size}px;border-radius:8px;background:var(--thumb);flex:none"></div>`;
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Đã sao chép'); }
  catch { prompt('Sao chép nội dung này:', t); }
}

const sp = { accounts: [], products: [] };
async function spLoadAccounts() {
  const r = await api('/sp/accounts');
  sp.accounts = r.accounts; sp.regions = r.regions;
  return r.accounts;
}
const accountOptions = (sel, withAll) => (withAll ? `<option value="">Tất cả tài khoản</option>` : '') +
  sp.accounts.map((a) => `<option value="${a.id}" ${String(sel) === String(a.id) ? 'selected' : ''}>${esc(a.name)}</option>`).join('');

function noAccountNotice() {
  return `<div class="panel empty">Chưa có tài khoản Shopee Affiliate nào. Vào <a href="#sp-accounts">Tài khoản Shopee</a> để thêm App ID &amp; Secret.</div>`;
}

// ================= 1. Tài khoản Shopee + tạo link =================

async function renderSpAccounts() {
  await spLoadAccounts();
  const { links } = await api('/sp/links');
  view.innerHTML = `
  <div class="head"><div><h1>Tài khoản Shopee Affiliate</h1>
    <p class="sub">Kết nối bằng Open API chính thức của Shopee Affiliate. Mỗi tài khoản cần App ID và Secret riêng.</p></div></div>
  <div class="split">
    <section class="panel" style="flex:1 1 340px;max-width:440px;display:flex;flex-direction:column;gap:14px" aria-labelledby="sp-add-h">
      <h2 id="sp-add-h">Thêm tài khoản</h2>
      <p class="small" style="margin:0;line-height:1.5">Lấy App ID &amp; Secret: đăng nhập <b>affiliate.shopee.vn</b> → mục <b>Open API</b> (cần đăng ký sử dụng API nếu chưa có).</p>
      <label class="f">Tên gợi nhớ<input type="text" id="sp-name" placeholder="VD: Aff Mỹ phẩm"></label>
      <label class="f">Khu vực<select id="sp-region">${(sp.regions || ['vn']).map((r) => `<option value="${r}">${REGION_LABEL[r] || r}</option>`).join('')}</select></label>
      <label class="f">App ID<input type="text" id="sp-appid" autocomplete="off"></label>
      <label class="f">Secret<input type="password" id="sp-secret" autocomplete="new-password"></label>
      <button class="btn primary" id="sp-add">Kiểm tra &amp; thêm</button>
    </section>
    <section style="flex:999 1 520px;min-width:0;display:flex;flex-direction:column;gap:12px" aria-labelledby="sp-list-h">
      <h2 id="sp-list-h">Tài khoản đã kết nối (${sp.accounts.length})</h2>
      ${sp.accounts.length ? `<div class="tablewrap"><table class="t" style="min-width:680px"><thead><tr>
        <th scope="col" style="width:26%">Tài khoản</th><th scope="col" style="width:14%">Trạng thái</th>
        <th scope="col" class="num" style="width:12%">Đơn 30 ngày</th><th scope="col" class="num" style="width:16%">Hoa hồng 30 ngày</th>
        <th scope="col" style="width:12%">Đồng bộ</th><th scope="col" style="width:22%"><span class="sr">Thao tác</span></th></tr></thead><tbody>
        ${sp.accounts.map((a) => `<tr>
          <th scope="row">${esc(a.name)}<div class="small">${REGION_LABEL[a.region] || a.region} · App ID ${esc(a.app_id)}</div></th>
          <td>${a.status === 'ok' ? '<span class="tag ok">Hoạt động</span>' : `<span class="tag bad" title="${esc(a.last_error || '')}">Lỗi</span><div class="small" style="max-width:180px">${esc(a.last_error || '')}</div>`}</td>
          <td class="num">${nf.format(a.orders)}</td><td class="num">${vnd(a.commission)}</td>
          <td class="small">${a.last_synced_at ? fmtTime(a.last_synced_at) : 'Chưa'}</td>
          <td><div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm" data-spsync="${a.id}">Đồng bộ</button>
            ${window.affDesktop ? `<button class="btn sm" data-spopen="${a.id}" data-region="${esc(a.region)}" data-name="${esc(a.name)}" title="Mở trình duyệt riêng của tài khoản này">Mở Shopee</button>` : ''}
            <button class="btn sm" data-spdel="${a.id}">Gỡ</button></div></td>
        </tr>`).join('')}</tbody></table></div>` : '<div class="panel empty">Chưa có tài khoản.</div>'}

      <section class="panel" style="display:flex;flex-direction:column;gap:12px;margin-top:12px" aria-labelledby="sp-link-h">
        <h2 id="sp-link-h">Tạo link affiliate nhanh</h2>
        <div class="row">
          <label class="sr" for="ql-acc">Tài khoản</label><select id="ql-acc">${accountOptions()}</select>
          <label class="sr" for="ql-url">Link Shopee</label><input type="text" id="ql-url" placeholder="Dán link sản phẩm hoặc shop Shopee…" style="flex:1 1 280px">
        </div>
        <div class="row" style="gap:8px">
          <span class="small">Sub ID (để phân biệt nguồn, chỉ chữ/số):</span>
          ${[1, 2, 3].map((i) => `<label class="sr" for="ql-s${i}">Sub ID ${i}</label><input type="text" id="ql-s${i}" placeholder="sub${i}" style="width:110px;height:38px">`).join('')}
          <button class="btn primary" id="ql-go">Tạo link</button>
        </div>
        <div id="ql-out"></div>
      </section>

      <h2 style="margin-top:12px">Link đã tạo gần đây</h2>
      ${links.length ? `<div class="tablewrap"><table class="t" style="min-width:640px"><thead><tr>
        <th scope="col" style="width:30%">Link rút gọn</th><th scope="col" style="width:20%">Tài khoản</th><th scope="col" style="width:22%">Sub ID</th>
        <th scope="col" style="width:16%">Tạo lúc</th><th scope="col" style="width:12%"><span class="sr">Sao chép</span></th></tr></thead><tbody>
        ${links.slice(0, 30).map((l) => `<tr><td><a href="${esc(l.short_link)}" target="_blank" rel="noopener">${esc(l.short_link)}</a>${l.video_title ? `<div class="small">Video: ${esc(l.video_title)}</div>` : ''}</td>
          <td>${esc(l.account_name || '')}</td><td class="small">${esc(JSON.parse(l.sub_ids || '[]').filter(Boolean).join(' · '))}</td>
          <td class="small">${fmtTime(l.created_at)}</td><td><button class="btn sm" data-copy="${esc(l.short_link)}">Sao chép</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="small">Chưa có link nào.</p>'}
    </section>
  </div>`;

  $('#sp-add').onclick = async () => {
    const btn = $('#sp-add'); btn.disabled = true; btn.textContent = 'Đang kiểm tra…';
    try {
      await api('/sp/accounts', { method: 'POST', body: { name: $('#sp-name').value, region: $('#sp-region').value, app_id: $('#sp-appid').value, secret: $('#sp-secret').value } });
      toast('Đã thêm tài khoản – đang tải báo cáo đơn hàng'); renderSpAccounts();
    } catch (e) { toast(e.message, true); btn.disabled = false; btn.textContent = 'Kiểm tra & thêm'; }
  };
  $('#ql-go').onclick = async () => {
    if (!sp.accounts.length) return toast('Thêm tài khoản Shopee trước', true);
    try {
      const r = await api('/sp/links', { method: 'POST', body: { account_id: $('#ql-acc').value, url: $('#ql-url').value, sub_ids: [1, 2, 3].map((i) => $('#ql-s' + i).value) } });
      $('#ql-out').innerHTML = `<div class="note row" style="justify-content:space-between"><a href="${esc(r.short_link)}" target="_blank" rel="noopener"><b>${esc(r.short_link)}</b></a><button class="btn sm" data-copy="${esc(r.short_link)}">Sao chép</button></div>`;
    } catch (e) { toast(e.message, true); }
  };
  view.onclick = async (e) => {
    const c = e.target.closest('[data-copy]'); if (c) return copyText(c.dataset.copy);
    const op = e.target.closest('[data-spopen]');
    if (op) {
      const dom = { vn: 'shopee.vn', sg: 'shopee.sg', my: 'shopee.com.my', th: 'shopee.co.th', ph: 'shopee.ph', id: 'shopee.co.id', tw: 'shopee.tw', br: 'shopee.com.br' }[op.dataset.region] || 'shopee.vn';
      return window.affDesktop.openAccount('sp-' + op.dataset.spopen, op.dataset.name, `https://affiliate.${dom}/`);
    }
    const s = e.target.closest('[data-spsync]');
    if (s) {
      s.disabled = true; s.textContent = 'Đang…';
      try { const r = await api(`/sp/accounts/${s.dataset.spsync}/sync`, { method: 'POST', body: { days: 90 } }); toast(`Đã đồng bộ ${r.rows} dòng đơn hàng`); renderSpAccounts(); }
      catch (err) { toast(err.message, true); renderSpAccounts(); }
    }
    const d = e.target.closest('[data-spdel]');
    if (d && confirm('Gỡ tài khoản này? Đơn hàng và link của tài khoản sẽ bị xóa khỏi AFF Studio (không ảnh hưởng tài khoản Shopee).')) {
      await api(`/sp/accounts/${d.dataset.spdel}`, { method: 'DELETE' }); renderSpAccounts();
    }
  };
}

// ================= 2. Nghiên cứu sản phẩm =================

const research = { tab: 'search', items: [], page: 1, hasNext: false, q: { keyword: '', sortType: '2', listType: '0', minRate: '', minSales: '', priceMin: '', priceMax: '' }, acc: '' };

function potential(p, maxScore) {
  const s = (Number(p.commission) || 0) * Math.log10((Number(p.sales) || 0) + 10);
  return maxScore ? Math.round((s / maxScore) * 100) : 0;
}

function productRow(p, maxScore, saved) {
  const score = potential(p, maxScore);
  const scoreCls = score >= 70 ? 'ok' : score >= 40 ? 'warn' : 'gray';
  return `<tr>
    <th scope="row" style="font-weight:600"><div class="acc">${thumb(p.image_url)}<div style="min-width:0">
      <a href="${esc(p.product_link || '#')}" target="_blank" rel="noopener" style="color:inherit">${esc(p.name)}</a>
      <div class="small">${esc(p.shop_name || '')}${p.rating ? ` · ★ ${Number(p.rating).toFixed(1)}` : ''}</div>
      ${saved && p.note ? `<div class="small" style="color:#92400E">Ghi chú: ${esc(p.note)}</div>` : ''}</div></div></th>
    <td class="num">${money(p.price_min)}${p.price_max && p.price_max !== p.price_min ? '–' + money(p.price_max) : ''}</td>
    <td class="num"><b>${ratePct(p.commission_rate)}</b></td>
    <td class="num">${vnd(p.commission)}</td>
    <td class="num">${short(p.sales)}</td>
    <td class="num"><span class="tag ${scoreCls}" title="Kết hợp hoa hồng/sp và lượt bán">${score}</span></td>
    ${saved ? `<td class="num">${nf.format(p.my_orders || 0)}<div class="small">${vnd(p.my_commission || 0)}</div></td>` : ''}
    <td><div class="row" style="gap:6px;flex-wrap:nowrap">
      ${saved ? `<button class="btn sm" data-note="${esc(p.item_id)}">Ghi chú</button><button class="btn sm" data-unsave="${esc(p.item_id)}">Bỏ lưu</button>`
        : p.saved ? '<span class="tag ok">Đã lưu</span>' : `<button class="btn sm" data-save="${esc(p.item_id)}">Lưu</button>`}
      <button class="btn sm primary" data-mklink="${esc(p.item_id)}">Lấy link</button>
    </div></td></tr>`;
}

async function renderSpResearch() {
  await spLoadAccounts();
  if (!sp.accounts.length) { view.innerHTML = `<div><h1>Nghiên cứu sản phẩm</h1></div>${noAccountNotice()}`; return; }
  if (!research.acc) research.acc = String(sp.accounts[0].id);
  const savedRes = await api('/sp/products');
  sp.products = savedRes.products;
  const q = research.q;

  view.innerHTML = `
  <div class="head"><div><h1>Nghiên cứu sản phẩm</h1><p class="sub">Tìm sản phẩm có hoa hồng cao và bán chạy, lưu lại để làm video, lấy link affiliate.</p></div>
    <div class="row"><button class="pill ${research.tab === 'search' ? 'on' : ''}" data-tab2="search">Tìm sản phẩm</button>
    <button class="pill ${research.tab === 'saved' ? 'on' : ''}" data-tab2="saved">Đã lưu (${sp.products.length})</button></div></div>
  <div id="rs-body"></div>`;

  const body = $('#rs-body');
  if (research.tab === 'saved') {
    const max = Math.max(1, ...sp.products.map((p) => (Number(p.commission) || 0) * Math.log10((Number(p.sales) || 0) + 10)));
    body.innerHTML = sp.products.length ? `<div class="tablewrap"><table class="t" style="min-width:980px"><thead><tr>
      <th scope="col" style="width:30%">Sản phẩm</th><th scope="col" class="num" style="width:9%">Giá</th><th scope="col" class="num" style="width:7%">% HH</th>
      <th scope="col" class="num" style="width:10%">HH / sp</th><th scope="col" class="num" style="width:8%">Đã bán</th><th scope="col" class="num" style="width:8%">Tiềm năng</th>
      <th scope="col" class="num" style="width:10%">Đơn của bạn (30n)</th><th scope="col" style="width:18%"><span class="sr">Thao tác</span></th></tr></thead>
      <tbody>${sp.products.map((p) => productRow(p, max, true)).join('')}</tbody></table></div>
      <div class="row" style="margin-top:8px"><label class="small" for="rs-acc2">Tạo link bằng tài khoản:</label><select id="rs-acc2" style="height:36px">${accountOptions(research.acc)}</select></div>`
      : '<div class="panel empty">Chưa lưu sản phẩm nào. Vào "Tìm sản phẩm" và bấm Lưu.</div>';
    $('#rs-acc2')?.addEventListener('change', (e) => { research.acc = e.target.value; });
  } else {
    body.innerHTML = `
    <form id="rs-form" class="panel" style="display:flex;flex-direction:column;gap:12px">
      <div class="row">
        <label class="sr" for="rs-acc">Tài khoản</label><select id="rs-acc">${accountOptions(research.acc)}</select>
        <label class="sr" for="rs-kw">Từ khóa</label><input type="search" id="rs-kw" value="${esc(q.keyword)}" placeholder="Từ khóa: nồi chiên, serum, tai nghe…" style="flex:1 1 240px">
        <label class="sr" for="rs-list">Danh sách</label><select id="rs-list">
          <option value="0" ${q.listType === '0' ? 'selected' : ''}>Tất cả sản phẩm</option><option value="2" ${q.listType === '2' ? 'selected' : ''}>Đang bán chạy (Top performing)</option></select>
        <label class="sr" for="rs-sort">Sắp xếp</label><select id="rs-sort">
          ${[['2', 'Bán chạy nhất'], ['5', 'Hoa hồng cao nhất'], ['1', 'Liên quan nhất'], ['4', 'Giá thấp → cao'], ['3', 'Giá cao → thấp']].map(([v, l]) => `<option value="${v}" ${q.sortType === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn primary" type="submit">Tìm</button>
      </div>
      <div class="row" style="gap:12px">
        <span class="small">Lọc kết quả:</span>
        <label class="small row" style="gap:6px">% HH ≥<input type="text" inputmode="decimal" id="rs-rate" value="${esc(q.minRate)}" style="width:64px;height:36px"></label>
        <label class="small row" style="gap:6px">Đã bán ≥<input type="text" inputmode="numeric" id="rs-sales" value="${esc(q.minSales)}" style="width:90px;height:36px"></label>
        <label class="small row" style="gap:6px">Giá từ<input type="text" inputmode="numeric" id="rs-pmin" value="${esc(q.priceMin)}" placeholder="₫" style="width:100px;height:36px"></label>
        <label class="small row" style="gap:6px">đến<input type="text" inputmode="numeric" id="rs-pmax" value="${esc(q.priceMax)}" placeholder="₫" style="width:100px;height:36px"></label>
      </div>
    </form>
    <div id="rs-results" style="margin-top:16px"></div>`;
    drawResearch();
    $('#rs-form').onsubmit = (e) => { e.preventDefault(); readQ(); research.page = 1; research.items = []; doSearch(); };
    ['rs-rate', 'rs-sales', 'rs-pmin', 'rs-pmax'].forEach((id) => $('#' + id).addEventListener('input', () => { readQ(); drawResearch(); }));
    if (!research.items.length && !research.searched) doSearch();
  }

  $$('[data-tab2]').forEach((b) => b.addEventListener('click', () => { research.tab = b.dataset.tab2; renderSpResearch(); }));
  view.onclick = researchClick;
}

function readQ() {
  const q = research.q;
  research.acc = $('#rs-acc').value; q.keyword = $('#rs-kw').value.trim(); q.sortType = $('#rs-sort').value; q.listType = $('#rs-list').value;
  q.minRate = $('#rs-rate').value; q.minSales = $('#rs-sales').value; q.priceMin = $('#rs-pmin').value; q.priceMax = $('#rs-pmax').value;
}

async function doSearch(more) {
  const q = research.q;
  const out = $('#rs-results');
  if (!more && out) out.innerHTML = '<div class="panel empty">Đang tìm…</div>';
  try {
    const r = await api(`/sp/search?account_id=${research.acc}&keyword=${encodeURIComponent(q.keyword)}&sortType=${q.sortType}&listType=${q.listType}&page=${research.page}&limit=50`);
    research.items = more ? research.items.concat(r.items) : r.items;
    research.hasNext = r.hasNextPage; research.searched = true;
    drawResearch();
  } catch (e) { if (out) out.innerHTML = `<div class="panel empty">Lỗi: ${esc(e.message)}</div>`; }
}

function drawResearch() {
  const out = $('#rs-results'); if (!out || !research.searched) return;
  const q = research.q;
  const n = (v) => (v === '' || v == null ? null : Number(String(v).replace(/[^\d.,]/g, '').replace(',', '.')));
  const minRate = n(q.minRate), minSales = n(q.minSales), pmin = n(q.priceMin), pmax = n(q.priceMax);
  const list = research.items.filter((p) =>
    (minRate == null || (p.commission_rate || 0) * 100 >= minRate) && (minSales == null || (p.sales || 0) >= minSales) &&
    (pmin == null || (p.price_min || 0) >= pmin) && (pmax == null || (p.price_min || 0) <= pmax));
  const max = Math.max(1, ...list.map((p) => (Number(p.commission) || 0) * Math.log10((Number(p.sales) || 0) + 10)));
  out.innerHTML = list.length ? `<p class="small" style="margin:0 0 8px">${list.length} sản phẩm${list.length < research.items.length ? ` (đã lọc từ ${research.items.length})` : ''} · "Tiềm năng" = hoa hồng mỗi sản phẩm × độ bán chạy, so với sản phẩm tốt nhất trong danh sách</p>
    <div class="tablewrap"><table class="t" style="min-width:900px"><thead><tr>
      <th scope="col" style="width:36%">Sản phẩm</th><th scope="col" class="num" style="width:10%">Giá</th><th scope="col" class="num" style="width:8%">% HH</th>
      <th scope="col" class="num" style="width:11%">HH / sp</th><th scope="col" class="num" style="width:9%">Đã bán</th><th scope="col" class="num" style="width:9%">Tiềm năng</th>
      <th scope="col" style="width:17%"><span class="sr">Thao tác</span></th></tr></thead>
      <tbody>${list.map((p) => productRow(p, max, false)).join('')}</tbody></table></div>
    ${research.hasNext ? '<div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="rs-more">Tải thêm</button></div>' : ''}`
    : '<div class="panel empty">Không có sản phẩm phù hợp. Thử từ khóa khác hoặc nới bộ lọc.</div>';
  $('#rs-more')?.addEventListener('click', () => { research.page++; doSearch(true); });
}

async function researchClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const find = (id) => research.items.find((x) => x.item_id === id) || sp.products.find((x) => x.item_id === id);
  try {
    if (b.dataset.save) {
      await api('/sp/products', { method: 'POST', body: find(b.dataset.save) });
      const it = research.items.find((x) => x.item_id === b.dataset.save); if (it) it.saved = true;
      toast('Đã lưu sản phẩm'); sp.products.push(find(b.dataset.save));
      $$('[data-tab2]')[1].textContent = `Đã lưu (${sp.products.length})`;
      drawResearch();
    }
    if (b.dataset.unsave) { await api(`/sp/products/${b.dataset.unsave}`, { method: 'DELETE' }); renderSpResearch(); }
    if (b.dataset.note) {
      const p = find(b.dataset.note); const note = prompt('Ghi chú cho sản phẩm', p?.note || '');
      if (note != null) { await api(`/sp/products/${b.dataset.note}`, { method: 'PATCH', body: { note } }); renderSpResearch(); }
    }
    if (b.dataset.mklink) {
      const p = find(b.dataset.mklink);
      b.disabled = true;
      const r = await api('/sp/links', { method: 'POST', body: { account_id: research.acc, url: p.product_link, item_id: p.item_id, sub_ids: ['affstudio', 'research'] } });
      b.disabled = false;
      copyText(r.short_link);
    }
  } catch (err) { b.disabled = false; toast(err.message, true); }
}

// ================= 3. Shopee Video =================

const vstate = { open: null, creating: false, mediaId: null };

async function renderSpVideo() {
  await spLoadAccounts();
  const [{ videos }, { products }] = await Promise.all([api('/sp/videos'), api('/sp/products')]);
  sp.products = products; sp.videos = videos;
  view.innerHTML = `
  <div class="head"><div><h1>Shopee Video</h1>
    <p class="sub">Lên kế hoạch video, gắn sản phẩm, mỗi video có link theo dõi riêng để biết video nào ra đơn. Shopee chưa cho phần mềm tự đăng video – bạn đăng trong app Shopee rồi đánh dấu "Đã đăng".</p></div>
    <button class="btn primary" id="v-new">+ Video mới</button></div>
  <div id="v-form"></div>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;align-items:start">
    ${VORDER.map((st) => {
      const list = videos.filter((v) => v.status === st);
      return `<section class="panel" style="padding:16px;display:flex;flex-direction:column;gap:10px;background:${st === 'posted' ? 'var(--accent-bg)' : 'var(--surface)'}" aria-label="${VSTAT[st]}">
        <div class="row" style="justify-content:space-between"><h2 style="font-size:15px">${VSTAT[st]}</h2><span class="tag gray">${list.length}</span></div>
        ${list.map((v) => `<button type="button" data-vopen="${v.id}" style="text-align:left;border:1px solid ${vstate.open === v.id ? 'var(--accent)' : 'var(--line)'};border-radius:10px;padding:12px;background:var(--surface);cursor:pointer;display:flex;flex-direction:column;gap:6px;width:100%">
          <b style="font-size:14px">${esc(v.title)}</b>
          <span class="small">${v.planned_at ? 'Hẹn ' + fmtTime(v.planned_at) : 'Chưa hẹn ngày'} · ${esc(v.account_name || 'chưa chọn tài khoản')}</span>
          <span class="row" style="gap:4px">${v.products.slice(0, 4).map((p) => thumb(p.image_url, 28)).join('')}<span class="small">${v.products.length} sản phẩm</span></span>
          ${v.orders || st === 'posted' ? `<span class="small"><b style="color:var(--accent)">${nf.format(v.orders)} đơn · ${vnd(v.commission)}</b></span>` : ''}
        </button>`).join('') || '<p class="small" style="margin:0">Trống</p>'}
      </section>`;
    }).join('')}
  </div>
  <div id="v-detail"></div>`;

  $('#v-new').onclick = () => { vstate.creating = true; vstate.open = null; vstate.mediaId = null; drawVideoForm(); $('#v-detail').innerHTML = ''; };
  view.onclick = (e) => {
    const o = e.target.closest('[data-vopen]');
    if (o) { vstate.open = Number(o.dataset.vopen); vstate.creating = false; $('#v-form').innerHTML = ''; renderSpVideo(); }
  };
  if (vstate.creating) drawVideoForm();
  if (vstate.open) drawVideoDetail();
}

function productPicker(selected) {
  if (!sp.products.length) return '<p class="small">Chưa có sản phẩm đã lưu. Vào <a href="#sp-research">Nghiên cứu sản phẩm</a> để lưu sản phẩm trước.</p>';
  return `<div class="acct-pick" style="max-height:220px">${sp.products.map((p) => `
    <label class="check" style="gap:10px"><input type="checkbox" data-vprod="${esc(p.item_id)}" ${selected.includes(p.item_id) ? 'checked' : ''}>
      ${thumb(p.image_url, 32)}<span style="min-width:0">${esc(p.name)}<span class="small"> · ${ratePct(p.commission_rate)} · ${vnd(p.commission)}/sp</span></span></label>`).join('')}</div>`;
}

function drawVideoForm() {
  const def = new Date(Date.now() + 864e5); def.setHours(19, 0, 0, 0);
  $('#v-form').innerHTML = `<section class="panel" style="display:flex;flex-direction:column;gap:14px;margin-bottom:8px" aria-labelledby="vf-h">
    <div class="row" style="justify-content:space-between"><h2 id="vf-h">Video mới</h2><button class="btn sm" id="vf-close">Đóng</button></div>
    <div class="split" style="gap:16px">
      <div style="flex:1 1 300px;display:flex;flex-direction:column;gap:12px">
        <label class="f">Tiêu đề / ý tưởng<input type="text" id="vf-title" placeholder="VD: Review nồi chiên 5L – nấu 3 món trong 10 phút"></label>
        <div class="row" style="gap:12px">
          <label class="f" style="flex:1 1 160px">Tài khoản Shopee<select id="vf-acc">${accountOptions()}</select></label>
          <label class="f" style="flex:1 1 160px">Hẹn đăng<input type="datetime-local" id="vf-when" value="${toLocalInput(def)}"></label>
        </div>
        <label class="f">Mô tả khi đăng<textarea id="vf-cap" rows="4" placeholder="Nội dung mô tả, hashtag…"></textarea></label>
        <div class="f" style="font-size:13px;font-weight:600">Video (không bắt buộc)
          <input type="file" id="vf-file" accept="video/mp4,video/quicktime,video/webm"><span class="small" id="vf-up"></span></div>
      </div>
      <div style="flex:1 1 300px;display:flex;flex-direction:column;gap:8px">
        <div style="font-size:13px;font-weight:600">Gắn sản phẩm (tối đa 6)</div>${productPicker([])}
      </div>
    </div>
    <button class="btn primary" id="vf-save">Lưu vào kế hoạch</button>
  </section>`;
  $('#vf-close').onclick = () => { vstate.creating = false; $('#v-form').innerHTML = ''; };
  $('#vf-file').onchange = () => uploadSpVideo($('#vf-file').files[0], $('#vf-up'));
  $('#vf-save').onclick = async () => {
    const items = $$('[data-vprod]').filter((c) => c.checked).map((c) => c.dataset.vprod);
    if (items.length > 6) return toast('Tối đa 6 sản phẩm mỗi video', true);
    try {
      await api('/sp/videos', { method: 'POST', body: { title: $('#vf-title').value, account_id: $('#vf-acc').value || null,
        planned_at: new Date($('#vf-when').value).getTime(), caption: $('#vf-cap').value, item_ids: items, media_id: vstate.mediaId } });
      vstate.creating = false; toast('Đã thêm video vào kế hoạch'); renderSpVideo();
    } catch (e) { toast(e.message, true); }
  };
}

function uploadSpVideo(f, statusEl, after) {
  if (!f) return;
  const xhr = new XMLHttpRequest(); const fd = new FormData(); fd.append('video', f);
  xhr.open('POST', '/api/media'); xhr.setRequestHeader('X-AFF', '1');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) statusEl.textContent = ` Đang tải ${Math.round((e.loaded / e.total) * 100)}%`; };
  xhr.onload = () => {
    let j = {}; try { j = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status === 200) { vstate.mediaId = j.id; statusEl.textContent = ' Đã tải lên ✓'; after?.(j.id); }
    else { statusEl.textContent = ' ' + (j.error || 'Lỗi tải lên'); }
  };
  xhr.send(fd);
}

function buildCaption(v) {
  const lines = [v.caption || v.title];
  if (v.links.length) {
    lines.push('');
    v.links.forEach((l, i) => {
      const p = v.products.find((x) => x.item_id === l.item_id);
      lines.push(`${i + 1}. ${p ? p.name : 'Sản phẩm'}: ${l.short_link}`);
    });
  }
  return lines.join('\n');
}

function drawVideoDetail() {
  const v = sp.videos.find((x) => x.id === vstate.open);
  if (!v) return;
  const idx = VORDER.indexOf(v.status);
  $('#v-detail').innerHTML = `<section class="panel" style="display:flex;flex-direction:column;gap:14px;margin-top:8px" aria-labelledby="vd-h">
    <div class="row" style="justify-content:space-between">
      <div><h2 id="vd-h">${esc(v.title)}</h2><div class="small">Mã theo dõi: <b>${esc(v.code)}</b> · ${VSTAT[v.status]} · ${esc(v.account_name || 'chưa chọn tài khoản')}</div></div>
      <div class="row" style="gap:8px">
        ${idx > 0 ? `<button class="btn sm" data-vmove="${VORDER[idx - 1]}">← ${VSTAT[VORDER[idx - 1]]}</button>` : ''}
        ${idx < 3 ? `<button class="btn sm primary" data-vmove="${VORDER[idx + 1]}">${VSTAT[VORDER[idx + 1]]} →</button>` : ''}
        <button class="btn sm" id="vd-del">Xóa</button><button class="btn sm" id="vd-close">Đóng</button>
      </div>
    </div>
    ${v.status === 'posted' || v.orders ? `<div class="cards">
      <div class="card"><div class="k">Đơn từ video</div><div class="v">${nf.format(v.orders)}</div></div>
      <div class="card"><div class="k">Doanh số</div><div class="v">${money(v.gmv)}</div></div>
      <div class="card"><div class="k">Hoa hồng</div><div class="v up">${money(v.commission)}</div></div></div>` : ''}
    <div class="split" style="gap:16px">
      <div style="flex:1 1 320px;display:flex;flex-direction:column;gap:12px">
        <label class="f">Tiêu đề<input type="text" id="vd-title" value="${esc(v.title)}"></label>
        <div class="row" style="gap:12px">
          <label class="f" style="flex:1 1 150px">Tài khoản<select id="vd-acc"><option value="">—</option>${accountOptions(v.account_id)}</select></label>
          <label class="f" style="flex:1 1 150px">Hẹn đăng<input type="datetime-local" id="vd-when" value="${v.planned_at ? toLocalInput(new Date(v.planned_at)) : ''}"></label>
        </div>
        <label class="f">Mô tả<textarea id="vd-cap" rows="4">${esc(v.caption || '')}</textarea></label>
        <div class="f" style="font-size:13px;font-weight:600">Video
          ${v.media_id ? `<div class="row"><a class="btn sm" href="/api/media/${v.media_id}/file" download>Tải video (${esc(v.media_name || '')})</a></div>` : ''}
          <input type="file" id="vd-file" accept="video/mp4,video/quicktime,video/webm"><span class="small" id="vd-up"></span></div>
        <label class="f">Link video sau khi đăng<input type="text" id="vd-url" value="${esc(v.posted_url || '')}" placeholder="Dán link Shopee Video (không bắt buộc)"></label>
        <div style="font-size:13px;font-weight:600">Sản phẩm gắn trong video</div>${productPicker(v.item_ids)}
        <button class="btn primary" id="vd-save">Lưu thay đổi</button>
      </div>
      <div style="flex:1 1 320px;display:flex;flex-direction:column;gap:10px">
        <div class="row" style="justify-content:space-between"><b>Link theo dõi &amp; nội dung đăng</b>
          <button class="btn sm" id="vd-links">${v.links.length ? 'Cập nhật link' : 'Tạo link theo dõi'}</button></div>
        <p class="small" style="margin:0;line-height:1.5">Mỗi link chứa mã <b>${esc(v.code)}</b>, đơn mua qua link sẽ được tính cho video này ở mục Kết quả.
          Khi đăng Shopee Video, gắn sản phẩm bằng link này (hoặc dán vào mô tả/bình luận ghim).</p>
        <textarea id="vd-post" rows="9" readonly style="font-size:13px">${esc(buildCaption(v))}</textarea>
        <button class="btn" id="vd-copy">Sao chép nội dung đăng</button>
        <ol class="small" style="margin:0;padding-left:18px;line-height:1.7">
          <li>Tải video về điện thoại (nút "Tải video").</li>
          <li>Mở app Shopee → Shopee Video → Đăng video, gắn sản phẩm.</li>
          <li>Dán nội dung đăng, đăng video.</li>
          <li>Quay lại bấm <b>Đã đăng →</b>.</li>
        </ol>
      </div>
    </div>
  </section>`;
  const patch = async (body, msg) => {
    try { await api(`/sp/videos/${v.id}`, { method: 'PATCH', body }); if (msg) toast(msg); renderSpVideo(); } catch (e) { toast(e.message, true); }
  };
  $$('[data-vmove]').forEach((b) => b.addEventListener('click', () => patch({ status: b.dataset.vmove }, `Đã chuyển sang "${VSTAT[b.dataset.vmove]}"`)));
  $('#vd-close').onclick = () => { vstate.open = null; renderSpVideo(); };
  $('#vd-del').onclick = async () => { if (confirm('Xóa video này khỏi kế hoạch?')) { await api(`/sp/videos/${v.id}`, { method: 'DELETE' }); vstate.open = null; renderSpVideo(); } };
  $('#vd-file').onchange = () => uploadSpVideo($('#vd-file').files[0], $('#vd-up'), (mid) => patch({ media_id: mid }, 'Đã gắn video'));
  $('#vd-copy').onclick = () => copyText($('#vd-post').value);
  $('#vd-save').onclick = () => {
    const items = $$('[data-vprod]').filter((c) => c.checked).map((c) => c.dataset.vprod);
    if (items.length > 6) return toast('Tối đa 6 sản phẩm', true);
    patch({ title: $('#vd-title').value, account_id: $('#vd-acc').value || null, planned_at: $('#vd-when').value ? new Date($('#vd-when').value).getTime() : null,
      caption: $('#vd-cap').value, posted_url: $('#vd-url').value, item_ids: items }, 'Đã lưu');
  };
  $('#vd-links').onclick = async () => {
    const b = $('#vd-links'); b.disabled = true; b.textContent = 'Đang tạo…';
    try { await api(`/sp/videos/${v.id}/links`, { method: 'POST' }); toast('Đã tạo link theo dõi'); renderSpVideo(); }
    catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Tạo link theo dõi'; }
  };
}

// ================= 4. Kết quả =================

const spr = { days: 30, acc: '' };

async function renderSpResults() {
  await spLoadAccounts();
  if (!sp.accounts.length) { view.innerHTML = `<div><h1>Kết quả Shopee Affiliate</h1></div>${noAccountNotice()}`; return; }
  const d = await api(`/sp/results?days=${spr.days}${spr.acc ? `&account_id=${spr.acc}` : ''}`);
  const c = d.kpi.current, p = d.kpi.previous;
  const delta = (a, b) => {
    if (!b) return '<div class="d" style="color:var(--muted)">chưa có kỳ trước</div>';
    const r = ((a - b) / b) * 100;
    return `<div class="d ${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '+' : ''}${r.toFixed(0)}% so với kỳ trước</div>`;
  };
  const totalSt = d.status.reduce((s, x) => s + x.orders, 0);
  const cancel = d.status.find((x) => x.status === 'CANCELLED')?.orders || 0;
  const maxDay = Math.max(1, ...d.daily.map((x) => x.commission));
  const maxAcc = Math.max(1, ...d.byAccount.map((x) => x.commission));
  const showDays = d.daily.length > 31 ? d.daily.slice(-31) : d.daily;

  view.innerHTML = `
  <div class="head"><div><h1>Kết quả Shopee Affiliate</h1><p class="sub">Đơn hàng &amp; hoa hồng ước tính từ báo cáo chuyển đổi của Shopee · tự đồng bộ mỗi giờ</p></div>
    <div class="row">
      <label class="sr" for="spr-acc">Tài khoản</label><select id="spr-acc">${accountOptions(spr.acc, true)}</select>
      ${[7, 30, 90].map((n) => `<button class="pill ${spr.days === n ? 'on' : ''}" data-sdays="${n}">${n} ngày</button>`).join('')}
      <button class="btn" id="spr-sync">Đồng bộ ngay</button><button class="btn" id="spr-csv">Xuất CSV</button>
    </div></div>
  <div class="cards">
    <div class="card"><div class="k">Hoa hồng ước tính</div><div class="v up" title="${vnd(c.commission)}">${money(c.commission)}</div>${delta(c.commission, p.commission)}</div>
    <div class="card"><div class="k">Đơn hàng</div><div class="v">${nf.format(c.orders)}</div>${delta(c.orders, p.orders)}</div>
    <div class="card"><div class="k">Doanh số (GMV)</div><div class="v" title="${vnd(c.gmv)}">${money(c.gmv)}</div>${delta(c.gmv, p.gmv)}</div>
    <div class="card"><div class="k">Tỉ lệ đơn hủy</div><div class="v">${totalSt ? ((cancel / totalSt) * 100).toFixed(1).replace('.', ',') + '%' : '–'}</div><div class="d" style="color:var(--muted)">${nf.format(cancel)} / ${nf.format(totalSt)} đơn</div></div>
  </div>
  <div class="split">
    <section class="panel" style="flex:3 1 460px;min-width:0" aria-labelledby="h-spd">
      <h2 id="h-spd" style="margin-bottom:18px">Hoa hồng theo ngày</h2>
      <div class="chart" role="img" aria-label="Biểu đồ hoa hồng theo ngày">${showDays.map((x) => `<div class="col ${x.commission === maxDay ? 'max' : ''}" title="${x.day}: ${vnd(x.commission)} · ${x.orders} đơn">
        ${showDays.length <= 14 ? `<span>${money(x.commission)}</span>` : ''}<div style="height:${(x.commission / maxDay) * 85}%;background:${x.commission === maxDay ? '#EA580C' : '#FDBA74'}"></div></div>`).join('')}</div>
      <div class="xlab" aria-hidden="true">${showDays.map((x, i) => `<span>${showDays.length <= 14 ? x.day.slice(8) + '/' + x.day.slice(5, 7) : i % 5 === 0 ? x.day.slice(8) : ''}</span>`).join('')}</div>
    </section>
    <section class="panel" style="flex:2 1 300px;min-width:0;display:flex;flex-direction:column;gap:12px" aria-labelledby="h-sps">
      <h2 id="h-sps">Trạng thái đơn</h2>
      ${d.status.map((s) => { const [l, cls] = ORDER_STATUS[s.status] || [s.status, 'gray']; return `<div class="row" style="justify-content:space-between"><span class="tag ${cls}">${l}</span><span>${nf.format(s.orders)} đơn · <b>${money(s.commission)}</b></span></div>`; }).join('') || '<p class="small">Chưa có đơn</p>'}
      <h2 style="margin-top:8px">Theo tài khoản</h2>
      ${d.byAccount.map((a) => `<div><div class="row" style="justify-content:space-between;font-size:13px"><span>${esc(a.name)}</span><b>${money(a.commission)} · ${a.orders} đơn</b></div>
        <div class="hbar"><div style="width:${(a.commission / maxAcc) * 100}%;background:#EA580C"></div></div></div>`).join('')}
    </section>
  </div>
  <div class="split">
    <section style="flex:3 1 460px;min-width:0;display:flex;flex-direction:column;gap:12px" aria-labelledby="h-spt">
      <h2 id="h-spt">Sản phẩm mang về nhiều hoa hồng nhất</h2>
      ${d.topProducts.length ? `<div class="tablewrap"><table class="t" style="min-width:640px"><thead><tr>
        <th scope="col" style="width:44%">Sản phẩm</th><th scope="col" class="num" style="width:12%">Đơn</th><th scope="col" class="num" style="width:12%">SL</th>
        <th scope="col" class="num" style="width:16%">Doanh số</th><th scope="col" class="num" style="width:16%">Hoa hồng</th></tr></thead><tbody>
        ${d.topProducts.map((x) => `<tr><th scope="row" style="font-weight:600"><div class="acc">${thumb(x.image_url, 36)}<div>${esc(x.item_name || x.item_id)}<div class="small">${esc(x.shop_name || '')}</div></div></div></th>
          <td class="num">${x.orders}</td><td class="num">${x.qty}</td><td class="num">${money(x.gmv)}</td><td class="num"><b>${vnd(x.commission)}</b></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="panel empty">Chưa có dữ liệu sản phẩm.</div>'}
    </section>
    <section style="flex:2 1 320px;min-width:0;display:flex;flex-direction:column;gap:12px" aria-labelledby="h-spv">
      <h2 id="h-spv">Hiệu quả Shopee Video</h2>
      ${d.videos.length ? `<div class="tablewrap"><table class="t" style="min-width:380px"><thead><tr>
        <th scope="col" style="width:52%">Video</th><th scope="col" class="num" style="width:18%">Đơn</th><th scope="col" class="num" style="width:30%">Hoa hồng</th></tr></thead><tbody>
        ${d.videos.map((v) => `<tr><th scope="row" style="font-weight:600"><a href="#sp-video" data-gov="${v.id}">${esc(v.title)}</a><div class="small">${esc(v.code)}</div></th>
          <td class="num">${v.orders}</td><td class="num"><b>${vnd(v.commission)}</b></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="panel empty">Chưa có video nào ra đơn. Tạo link theo dõi trong mục Shopee Video.</div>'}
    </section>
  </div>
  <section style="display:flex;flex-direction:column;gap:12px" aria-labelledby="h-spo">
    <h2 id="h-spo">Đơn hàng gần đây <span class="small">(25 đơn mới nhất – xuất CSV để xem tất cả)</span></h2>
    ${d.recent.length ? `<div class="tablewrap"><table class="t" style="min-width:860px"><thead><tr>
      <th scope="col" style="width:13%">Thời gian</th><th scope="col" style="width:33%">Sản phẩm</th><th scope="col" style="width:14%">Tài khoản</th>
      <th scope="col" style="width:12%">Trạng thái</th><th scope="col" class="num" style="width:13%">Giá trị</th><th scope="col" class="num" style="width:15%">Hoa hồng</th></tr></thead><tbody>
      ${d.recent.slice(0, 25).map((o) => { const [l, cls] = ORDER_STATUS[o.order_status] || [o.order_status || '–', 'gray']; return `<tr>
        <td class="small">${fmtTime(o.purchase_time * 1000)}</td><td>${esc(o.item_name || '#' + (o.order_id || ''))}<div class="small">Đơn ${esc(o.order_id || '')}${o.utm_content ? ' · ' + esc(o.utm_content.replace(/-+$/, '')) : ''}</div></td>
        <td>${esc(o.account_name)}</td><td><span class="tag ${cls}">${l}</span></td><td class="num">${money(o.amount)}</td><td class="num">${vnd(o.commission)}</td></tr>`; }).join('')}
    </tbody></table></div>` : '<div class="panel empty">Chưa có đơn hàng trong khoảng này.</div>'}
  </section>`;

  $$('[data-sdays]').forEach((b) => b.addEventListener('click', () => { spr.days = Number(b.dataset.sdays); renderSpResults(); }));
  $('#spr-acc').onchange = (e) => { spr.acc = e.target.value; renderSpResults(); };
  $('#spr-sync').onclick = async () => {
    const b = $('#spr-sync'); b.disabled = true; b.textContent = 'Đang đồng bộ…';
    for (const a of sp.accounts) { try { await api(`/sp/accounts/${a.id}/sync`, { method: 'POST', body: {} }); } catch (e) { toast(`${a.name}: ${e.message}`, true); } }
    renderSpResults();
  };
  $('#spr-csv').onclick = () => {
    const rows = [['thoi_gian', 'tai_khoan', 'ma_don', 'trang_thai', 'san_pham', 'so_luong', 'gia_tri', 'hoa_hong', 'sub_id']];
    d.recent.forEach((o) => rows.push([new Date(o.purchase_time * 1000).toISOString(), o.account_name, o.order_id, o.order_status, o.item_name, o.qty, o.amount, o.commission, o.utm_content]));
    const csv = '﻿' + rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `shopee-don-hang-${spr.days}ngay.csv`; a.click();
  };
  view.onclick = (e) => { const g = e.target.closest('[data-gov]'); if (g) { vstate.open = Number(g.dataset.gov); } };
}

window.EXTRA_ROUTES = { 'sp-accounts': renderSpAccounts, 'sp-research': renderSpResearch, 'sp-video': renderSpVideo, 'sp-results': renderSpResults };
