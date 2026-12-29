// AFF Studio – giao diện (không cần build, JavaScript thuần)
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');

const nf = new Intl.NumberFormat('vi-VN');
function short(n) {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.', ',') + 'K';
  return nf.format(n);
}
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1).replace('.', ',') + '%' : '–');
const fmtTime = (ms) => {
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', 'X-AFF': '1' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) { location.href = '/login'; throw new Error('Chưa đăng nhập'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Lỗi ${res.status}`);
  return json;
}

let toastTimer;
function toast(msg, err = false) {
  $('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 5000);
}

function avatar(a) {
  const letter = esc((a.display_name || a.username || '?').trim()[0]?.toUpperCase() || '?');
  return `<div class="av" aria-hidden="true">${a.avatar_url ? `<img src="${esc(a.avatar_url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}${a.avatar_url ? '' : letter}</div>`;
}

const PRIVACY_LABEL = {
  PUBLIC_TO_EVERYONE: 'Mọi người', MUTUAL_FOLLOW_FRIENDS: 'Bạn bè (theo dõi nhau)',
  FOLLOWER_OF_CREATOR: 'Người theo dõi', SELF_ONLY: 'Chỉ mình tôi',
};
const STATUS = {
  pending_approval: ['Chờ duyệt', 'warn'], scheduled: ['Đã lên lịch', 'info'], uploading: ['Đang tải lên', 'info'],
  processing: ['TikTok đang xử lý', 'info'], needs_cart: ['Chờ gắn giỏ', 'violet'], published: ['Đã đăng', 'ok'],
  failed: ['Lỗi', 'bad'], canceled: ['Đã hủy', 'gray'],
};

// ================= Điều hướng =================

let state = { accounts: [], groups: [], dailyLimit: 15 };

async function loadAccounts() {
  const [a, g, c] = await Promise.all([api('/accounts'), api('/groups'), state.config ? state.config : api('/config')]);
  state.config = c;
  state.accounts = a.accounts; state.groups = g.groups; state.dailyLimit = a.daily_limit;
  const used = a.accounts.reduce((s, x) => s + x.posts_24h, 0);

}

function route() {
  const [tab, qs] = (location.hash.slice(1) || 'overview').split('?');
  $$('.side a.nav').forEach((a) => {
    const on = a.dataset.tab === (tab === 'account' ? 'accounts' : tab);
    a.classList.toggle('on', on);
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  const params = new URLSearchParams(qs || '');
  if (params.get('ok')) toast(`Đã kết nối ${params.get('ok')}`);
  if (params.get('err')) toast(params.get('err'), true);
  if (params.toString()) history.replaceState(null, '', '#' + tab);
  view.onclick = null; view.onchange = null; view.oninput = null;
  ({ overview: renderOverview, accounts: renderAccounts, queue: renderQueue, analytics: renderAnalytics, settings: renderSettings,
    ...(window.EXTRA_ROUTES || {}) }[tab] || renderOverview)()
    .catch((e) => { view.innerHTML = `<div class="empty">Lỗi: ${esc(e.message)}</div>`; });
}
window.addEventListener('hashchange', route);

// App Windows kết nối TikTok ở trình duyệt ngoài: khi người dùng quay lại thì cập nhật danh sách tài khoản
let waitingOauth = null;
document.addEventListener('click', (e) => {
  if (!window.affDesktop || !e.target.closest('a[href="/auth/tiktok"]') || !state.config?.tiktokEnabled) return;
  waitingOauth = JSON.stringify(state.accounts.map((a) => [a.id, a.status, a.refresh_expires_at]));
  toast('Đang mở trang TikTok trên trình duyệt. Cấp quyền xong thì quay lại đây.');
});
window.addEventListener('focus', async () => {
  if (!waitingOauth) return;
  try {
    const { accounts } = await api('/accounts');
    if (!waitingOauth || JSON.stringify(accounts.map((a) => [a.id, a.status, a.refresh_expires_at])) === waitingOauth) return;
    waitingOauth = null;
    toast('Đã kết nối tài khoản TikTok');
    if (location.hash.startsWith('#accounts')) route();
  } catch {}
});

// ================= 1. Tài khoản =================

let accFilter = { group: 'all', q: '' };

function connTag(a) {
  if (a.status === 'needs_reconnect') return `<span class="tag bad" title="${esc(a.last_error || '')}">Cần kết nối lại</span>`;
  const days = (a.refresh_expires_at - Date.now()) / 864e5;
  if (days < 7) return `<span class="tag warn">Hết hạn sau ${Math.max(0, Math.ceil(days))} ngày</span>`;
  return '<span class="tag ok">Đã kết nối</span>';
}

async function renderAccounts() {
  await loadAccounts();
  const acc = state.accounts;
  const active = acc.filter((a) => a.status === 'connected').length;
  const todayPosts = await api('/posts').then((r) => r.posts.filter((p) => {
    const d = new Date(p.scheduled_at); const n = new Date();
    return d.toDateString() === n.toDateString() && p.status !== 'canceled';
  }).length);

  const tiktokOff = !state.config.tiktokEnabled;
  view.innerHTML = `
  ${tiktokOff ? `<div class="note" role="note"><b>Phần TikTok chưa bật.</b> Điền TIKTOK_CLIENT_KEY và TIKTOK_CLIENT_SECRET trong file cấu hình rồi mở lại AFF Studio. Phần Shopee Affiliate vẫn dùng bình thường.</div>` : ''}
  <div class="head">
    <div><h1>Tài khoản TikTok</h1><p class="sub">Kết nối bằng đăng nhập chính thức của TikTok. AFF Studio không lưu mật khẩu.</p></div>
    <div class="row">
      <button class="btn" id="new-group">Tạo nhóm</button>
      <a class="btn primary" href="/auth/tiktok">+ Kết nối với TikTok</a>
    </div>
  </div>
  <div class="cards">
    <div class="card"><div class="k">Tổng tài khoản</div><div class="v">${acc.length}</div></div>
    <div class="card"><div class="k">Đang hoạt động</div><div class="v up">${active}</div></div>
    <div class="card"><div class="k">Cần kết nối lại</div><div class="v down">${acc.length - active}</div></div>
    <div class="card"><div class="k">Bài lên lịch hôm nay</div><div class="v">${todayPosts}</div></div>
  </div>
  <div class="row">
    <label class="sr" for="acc-q">Tìm tài khoản</label>
    <input id="acc-q" type="search" placeholder="Tìm theo tên tài khoản…" value="${esc(accFilter.q)}" style="width:280px">
    <button class="pill ${accFilter.group === 'all' ? 'on' : ''}" data-g="all">Tất cả</button>
    ${state.groups.map((g) => `<button class="pill ${accFilter.group == g.id ? 'on' : ''}" data-g="${g.id}">${esc(g.name)}</button>`).join('')}
    <button class="pill ${accFilter.group === 'none' ? 'on' : ''}" data-g="none">Chưa có nhóm</button>
  </div>
  <div id="acc-table"></div>`;

  const drawTable = () => {
    const q = accFilter.q.toLowerCase();
    const rows = acc.filter((a) =>
      (accFilter.group === 'all' || (accFilter.group === 'none' ? !a.group_id : a.group_id == accFilter.group)) &&
      (!q || `${a.username} ${a.display_name}`.toLowerCase().includes(q)));
    if (!acc.length) {
      $('#acc-table').innerHTML = `<div class="panel empty">Chưa có tài khoản nào. Bấm <b>+ Kết nối với TikTok</b>, đăng nhập tài khoản trên trang của TikTok và cho phép AFF Studio. Lặp lại cho từng tài khoản (đăng xuất TikTok trên trình duyệt trước khi kết nối tài khoản tiếp theo).</div>`;
      return;
    }
    $('#acc-table').innerHTML = `<div class="tablewrap"><table class="t"><thead><tr>
      <th scope="col" style="width:22%">Tài khoản</th><th scope="col" class="num" style="width:9%">Điểm</th><th scope="col" style="width:12%">Nhóm</th><th scope="col" style="width:13%">Kết nối</th>
      <th scope="col" class="num" style="width:11%">Người theo dõi</th><th scope="col" class="num" style="width:10%">Bài 24h</th>
      <th scope="col" class="num" style="width:11%">View 7 ngày</th><th scope="col" style="width:18%"><span class="sr">Thao tác</span></th>
    </tr></thead><tbody>${rows.map((a) => `<tr>
      <th scope="row"><div class="acc">${avatar(a)}<div><a href="#account" data-detail="${a.id}" style="color:inherit">${esc(a.display_name || a.username)}</a><div class="small">@${esc(a.username || '')}</div></div></div></th>
      <td class="num"><span class="tag ${gradeTag(a.score)}" title="${esc(a.grade)}">${a.score ?? 'Chưa đủ'}</span></td>
      <td><label class="sr" for="g-${a.id}">Nhóm của ${esc(a.username)}</label><select id="g-${a.id}" data-acc="${a.id}" style="height:36px">
        <option value="">—</option>${state.groups.map((g) => `<option value="${g.id}" ${a.group_id == g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
      </select></td>
      <td>${connTag(a)}</td>
      <td class="num">${short(a.follower_count)}</td>
      <td class="num">${a.posts_24h} / ${state.dailyLimit}</td>
      <td class="num">${short(a.views_7d)}</td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap">
        <a class="btn sm primary" href="#account" data-detail="${a.id}">Chi tiết</a>
        ${a.status === 'needs_reconnect' ? '<a class="btn sm danger" href="/auth/tiktok">Kết nối lại</a>' : `<button class="btn sm" data-sync="${a.id}">Đồng bộ</button>`}
        ${window.affDesktop ? `<button class="btn sm" data-ttopen="${a.id}" data-user="${esc(a.username || '')}" title="Mở trình duyệt riêng của tài khoản này">Mở TikTok</button>` : ''}
        <button class="btn sm" data-del="${a.id}" aria-label="Gỡ ${esc(a.username)}">Gỡ</button>
      </div></td></tr>`).join('') || '<tr><td colspan="8" class="empty">Không có tài khoản phù hợp</td></tr>'}
    </tbody></table></div>
    <p class="small" style="margin:8px 0 0">Hiển thị ${rows.length} / ${acc.length} tài khoản</p>`;
  };
  drawTable();

  $('#acc-q').addEventListener('input', (e) => { accFilter.q = e.target.value; drawTable(); });
  $$('[data-g]').forEach((b) => b.addEventListener('click', () => { accFilter.group = b.dataset.g; renderAccounts(); }));
  $('#new-group').addEventListener('click', async () => {
    const name = await askText('Tên nhóm (ví dụ: Mỹ phẩm)');
    if (!name) return;
    await api('/groups', { method: 'POST', body: { name } }).catch((e) => toast(e.message, true));
    renderAccounts();
  });
  view.onchange = async (e) => {
    const id = e.target.dataset.acc;
    if (!id) return;
    await api(`/accounts/${id}`, { method: 'PATCH', body: { group_id: e.target.value || null } });
    const a = state.accounts.find((x) => x.id == id); if (a) a.group_id = e.target.value || null;
    toast('Đã đổi nhóm');
  };
  view.onclick = async (e) => {
    const det = e.target.closest('[data-detail]'); if (det) { accView.id = det.dataset.detail; return; } // link #account tự chuyển trang
    const o = e.target.closest('[data-ttopen]');
    if (o) {
      window.affDesktop.openAccount('tt-' + o.dataset.ttopen, '@' + o.dataset.user, 'https://www.tiktok.com/tiktokstudio');
      return;
    }
    const s = e.target.closest('[data-sync]'); const d = e.target.closest('[data-del]');
    if (s) {
      s.disabled = true; s.textContent = 'Đang…';
      try { await api(`/accounts/${s.dataset.sync}/sync`, { method: 'POST' }); toast('Đã đồng bộ số liệu'); renderAccounts(); }
      catch (err) { toast(err.message, true); s.disabled = false; s.textContent = 'Đồng bộ'; }
    }
    if (d && confirm('Gỡ tài khoản này khỏi AFF Studio? Quyền truy cập sẽ bị thu hồi và các bài đang chờ của tài khoản sẽ bị xóa.')) {
      await api(`/accounts/${d.dataset.del}`, { method: 'DELETE' }).catch((err) => toast(err.message, true));
      renderAccounts();
    }
  };
}

// ================= 2. Hàng chờ & lịch đăng =================

const compose = { mediaId: null, duration: null, mode: 'draft', selected: new Map(), creator: new Map(), day: null };

function toLocalInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function renderQueue() {
  await loadAccounts();
  const usable = state.accounts.filter((a) => a.status === 'connected');
  const def = new Date(Date.now() + 60 * 60e3); def.setMinutes(0, 0, 0);

  view.innerHTML = `
  <div><h1>Hàng chờ &amp; lịch đăng</h1><p class="sub">Tải video lên một lần, chọn nhiều tài khoản, hẹn giờ. Mỗi bài cần bạn bấm duyệt trước khi đăng.</p></div>
  <div class="split">
    <section class="panel compose" aria-labelledby="c-h">
      <h2 id="c-h">Tạo bài mới</h2>
      <div class="drop" id="drop" tabindex="0" role="button" aria-label="Chọn video để tải lên">
        <div id="drop-inner"><b>Kéo thả video vào đây</b><div class="small" style="margin-top:4px">MP4 / MOV / WebM · dọc 9:16</div>
        <span class="btn" style="margin-top:12px">Chọn tệp</span></div>
        <input type="file" id="file" accept="video/mp4,video/quicktime,video/webm" hidden>
        <div class="bar" id="bar" hidden><div></div></div>
      </div>
      <label class="f">Mô tả &amp; hashtag<textarea id="title" rows="3" maxlength="2200" placeholder="Viết mô tả… #review #xuhuong"></textarea></label>
      <label class="f">Link sản phẩm cần gắn giỏ (không bắt buộc)<input type="text" id="p-link" maxlength="1500" placeholder="Dán link TikTok Shop hoặc Shopee"></label>
      <label class="f">Tên trên thẻ giỏ hàng<input type="text" id="p-name" maxlength="100" placeholder="Ngắn gọn, ví dụ: Khăn giấy TopGia XL"></label>
      <div class="note" id="p-note"></div>
      <fieldset style="border:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px">
        <legend style="font-size:13px;font-weight:600;margin-bottom:8px;padding:0">Cách đăng</legend>
        <button type="button" class="mode" data-mode="draft"><b>Gửi vào bản nháp TikTok</b><span>Bạn nhận thông báo trong app, gắn giỏ hàng rồi bấm đăng</span></button>
        <button type="button" class="mode" data-mode="direct"><b>Đăng trực tiếp theo lịch</b><span>Tự đăng đúng giờ sau khi bạn duyệt</span></button>
      </fieldset>
      <div>
        <div style="font-size:13px;font-weight:600;margin-bottom:8px">Tài khoản (<span id="sel-n">0</span> đã chọn)</div>
        <div class="acct-pick" id="pick">${usable.length ? usable.map((a) => `
          <div class="acct-row" data-row="${a.id}">
            <label class="check"><input type="checkbox" data-pick="${a.id}">${esc(a.display_name || a.username)} <span class="small">@${esc(a.username || '')}</span></label>
            <div data-extra="${a.id}" hidden></div>
          </div>`).join('') : '<div class="small">Chưa có tài khoản đang kết nối. Vào mục Tài khoản để kết nối.</div>'}
        </div>
      </div>
      <div id="direct-opts" hidden style="display:flex;flex-direction:column;gap:12px">
        <div>
          <div style="font-size:13px;font-weight:600;margin-bottom:6px">Cho phép người xem</div>
          <div class="row" style="gap:16px">
            <label class="check"><input type="checkbox" id="allow-comment">Bình luận</label>
            <label class="check"><input type="checkbox" id="allow-duet">Duet</label>
            <label class="check"><input type="checkbox" id="allow-stitch">Stitch</label>
          </div>
        </div>
        <div>
          <label class="check"><input type="checkbox" id="commercial">Đây là nội dung thương mại (quảng bá sản phẩm/thương hiệu)</label>
          <div id="commercial-opts" hidden style="padding-left:26px;display:flex;flex-direction:column;gap:4px">
            <label class="check"><input type="checkbox" id="brand-organic">Thương hiệu của bạn – video gắn nhãn "Promotional content"</label>
            <label class="check"><input type="checkbox" id="brand-content">Nội dung hợp tác có trả phí – gắn nhãn "Paid partnership"</label>
          </div>
        </div>
        <label class="check"><input type="checkbox" id="aigc">Video do AI tạo</label>
      </div>
      <label class="f">Giờ đăng<input type="datetime-local" id="when" value="${toLocalInput(def)}"></label>
      <label class="note check" id="consent-wrap" hidden style="align-items:flex-start"><input type="checkbox" id="consent" style="margin-top:2px">
        <span id="consent-text"></span></label>
      <button class="btn primary" id="submit" style="height:48px" disabled>Thêm vào hàng chờ</button>
    </section>

    <section class="queue" aria-labelledby="q-h">
      <div class="head" style="align-items:center">
        <h2 id="q-h">Lịch đăng</h2>
        <div class="row" id="q-sum"></div>
      </div>
      <div class="week" id="week"></div>
      <div id="q-list"></div>
    </section>
  </div>`;

  // --- tải video ---
  const drop = $('#drop'), file = $('#file');
  drop.addEventListener('click', () => file.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) uploadVideo(e.dataTransfer.files[0]); });
  file.addEventListener('change', () => file.files[0] && uploadVideo(file.files[0]));

  // --- chế độ đăng ---
  const setMode = (m) => {
    compose.mode = m;
    $$('.mode').forEach((b) => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', b.dataset.mode === m); });
    $('#p-note').textContent = m === 'direct'
      ? 'Đăng trực tiếp thì video lên KHÔNG có giỏ hàng, vì TikTok không cho app gắn sản phẩm. Muốn bán hàng, hãy chọn "Gửi vào bản nháp".'
      : 'TikTok không cho app tự gắn sản phẩm. App giữ sẵn link, tên thẻ và mô tả, khi video vào Hộp thư TikTok thì nhắc bạn gắn rồi đăng.';
    $('#direct-opts').hidden = m !== 'direct';
    $('#direct-opts').style.display = m === 'direct' ? 'flex' : 'none';
    compose.selected.forEach((_, id) => drawExtra(id));
    updateConsent();
  };
  $$('.mode').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  // --- chọn tài khoản ---
  $$('[data-pick]').forEach((cb) => cb.addEventListener('change', async () => {
    const id = Number(cb.dataset.pick);
    if (cb.checked) {
      compose.selected.set(id, { privacy_level: '' });
      drawExtra(id);
      if (!compose.creator.has(id)) {
        try { compose.creator.set(id, await api(`/accounts/${id}/creator-info`)); }
        catch (e) { compose.creator.set(id, { error: e.message }); }
        drawExtra(id);
      }
    } else {
      compose.selected.delete(id);
      drawExtra(id);
    }
    $('#sel-n').textContent = compose.selected.size;
    updateConsent();
  }));

  $('#commercial').addEventListener('change', (e) => {
    $('#commercial-opts').hidden = !e.target.checked;
    if (!e.target.checked) { $('#brand-organic').checked = false; $('#brand-content').checked = false; }
    compose.selected.forEach((_, id) => drawExtra(id));
    updateConsent();
  });
  ['brand-organic', 'brand-content', 'consent'].forEach((id) => $('#' + id).addEventListener('change', () => {
    compose.selected.forEach((_, i) => drawExtra(i));
    updateConsent();
  }));
  $('#submit').addEventListener('click', submitPost);

  compose.selected.clear(); compose.mediaId = null; compose.duration = null;
  // Video vừa dựng ở mục Làm video
  const pre = compose.preset; compose.preset = null;
  if (pre) {
    compose.mediaId = pre.mediaId; compose.duration = pre.duration;
    $('#aigc').checked = pre.ai; $('#title').value = pre.title || '';
    $('#p-link').value = pre.link || ''; $('#p-name').value = pre.product || '';
    $('#drop-inner').innerHTML = `<video src="/api/media/${pre.mediaId}/file" controls muted playsinline></video><div><b>${esc(pre.name)}</b></div><div class="small">Video từ mục Làm video ✓</div>`;
  }
  setMode(compose.mode);
  await drawQueue();
}

function drawExtra(id) {
  const box = $(`[data-extra="${id}"]`);
  if (!box) return;
  if (!compose.selected.has(id)) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  const ci = compose.creator.get(id);
  if (!ci) { box.innerHTML = '<span class="small">Đang lấy thông tin tài khoản…</span>'; return; }
  if (ci.error) { box.innerHTML = `<span class="tag bad">${esc(ci.error)}</span>`; return; }
  const notes = [];
  if (compose.duration && ci.max_video_post_duration_sec && compose.duration > ci.max_video_post_duration_sec) {
    notes.push(`<span class="tag bad">Video dài hơn giới hạn ${ci.max_video_post_duration_sec}s của tài khoản này</span>`);
  }
  if (compose.mode !== 'direct') { box.innerHTML = `<span class="small">Đăng với tên: <b>${esc(ci.creator_nickname || '')}</b></span>${notes.join('')}`; return; }
  const sel = compose.selected.get(id);
  const brandContent = $('#brand-content')?.checked;
  const opts = (ci.privacy_level_options || []).map((p) => {
    const dis = brandContent && p === 'SELF_ONLY';
    return `<option value="${p}" ${sel.privacy_level === p ? 'selected' : ''} ${dis ? 'disabled' : ''}>${PRIVACY_LABEL[p] || p}${dis ? ' (không dùng được với hợp tác trả phí)' : ''}</option>`;
  }).join('');
  if (ci.comment_disabled) notes.push('<span class="small">Tài khoản đã tắt bình luận</span>');
  if (ci.duet_disabled) notes.push('<span class="small">Tài khoản đã tắt Duet</span>');
  if (ci.stitch_disabled) notes.push('<span class="small">Tài khoản đã tắt Stitch</span>');
  box.innerHTML = `<span class="small">Đăng với tên: <b>${esc(ci.creator_nickname || '')}</b></span>
    <label class="sr" for="pv-${id}">Ai được xem</label>
    <select id="pv-${id}" data-priv="${id}"><option value="">Ai được xem? (bắt buộc chọn)</option>${opts}</select>
    ${notes.join(' · ')}`;
  box.style.display = 'flex'; box.style.flexDirection = 'column'; box.style.gap = '6px';
  $(`[data-priv="${id}"]`).addEventListener('change', (e) => { sel.privacy_level = e.target.value; updateConsent(); });
}

function updateConsent() {
  const direct = compose.mode === 'direct';
  const bc = $('#brand-content')?.checked, bo = $('#brand-organic')?.checked;
  const wrap = $('#consent-wrap');
  wrap.hidden = !direct; wrap.style.display = direct ? 'flex' : 'none';
  let text = 'Tôi đã xem trước video. Khi đăng, tôi đồng ý với Music Usage Confirmation của TikTok';
  if (bc) text += ' và Branded Content Policy của TikTok';
  $('#consent-text').textContent = text + '.';
  let ok = compose.mediaId && compose.selected.size > 0;
  let why = '';
  if (!compose.mediaId) why = 'Tải video lên trước';
  else if (!compose.selected.size) why = 'Chọn ít nhất 1 tài khoản';
  if (direct && ok) {
    for (const [id, s] of compose.selected) {
      const ci = compose.creator.get(id);
      if (!ci || ci.error) { ok = false; why = 'Có tài khoản chưa lấy được thông tin'; break; }
      if (!s.privacy_level) { ok = false; why = 'Chọn "Ai được xem" cho từng tài khoản'; break; }
      if (compose.duration && ci.max_video_post_duration_sec && compose.duration > ci.max_video_post_duration_sec) { ok = false; why = 'Video quá dài'; break; }
    }
    if (ok && $('#commercial').checked && !bc && !bo) { ok = false; why = 'Chọn loại nội dung thương mại'; }
    if (ok && !$('#consent').checked) { ok = false; why = 'Tick ô xác nhận'; }
  }
  const btn = $('#submit');
  btn.disabled = !ok;
  btn.textContent = ok ? `Thêm vào hàng chờ (${compose.selected.size} bài)` : (why || 'Thêm vào hàng chờ');
}

function uploadVideo(f) {
  const inner = $('#drop-inner');
  const url = URL.createObjectURL(f);
  inner.innerHTML = `<video src="${url}" controls muted playsinline></video><div><b>${esc(f.name)}</b> · ${fmtSize(f.size)}</div><div class="small" id="up-status">Đang tải lên…</div>`;
  const v = $('video', inner);
  v.addEventListener('loadedmetadata', () => {
    compose.duration = Math.round(v.duration);
    compose.selected.forEach((_, id) => drawExtra(id)); updateConsent();
  });
  const bar = $('#bar'); bar.hidden = false; $('div', bar).style.width = '0';
  const xhr = new XMLHttpRequest();
  const fd = new FormData(); fd.append('video', f);
  xhr.open('POST', '/api/media');
  xhr.setRequestHeader('X-AFF', '1');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) $('div', bar).style.width = (e.loaded / e.total) * 100 + '%'; };
  xhr.onload = () => {
    let j = {}; try { j = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status === 200) { compose.mediaId = j.id; $('#up-status').textContent = 'Đã tải lên ✓'; }
    else { $('#up-status').textContent = j.error || 'Tải lên thất bại'; toast(j.error || 'Tải lên thất bại', true); }
    bar.hidden = true; updateConsent();
  };
  xhr.onerror = () => { toast('Mất kết nối khi tải lên', true); bar.hidden = true; };
  xhr.send(fd);
  updateConsent();
}

async function submitPost() {
  const btn = $('#submit'); btn.disabled = true;
  const allow = (id) => $('#' + id).checked;
  const items = [...compose.selected].map(([id, s]) => {
    const ci = compose.creator.get(id) || {};
    return {
      account_id: id, privacy_level: s.privacy_level,
      disable_comment: ci.comment_disabled || !allow('allow-comment'),
      disable_duet: ci.duet_disabled || !allow('allow-duet'),
      disable_stitch: ci.stitch_disabled || !allow('allow-stitch'),
    };
  });
  try {
    const r = await api('/posts', { method: 'POST', body: {
      media_id: compose.mediaId, mode: compose.mode, title: $('#title').value,
      product_link: $('#p-link').value, product_name: $('#p-name').value,
      scheduled_at: new Date($('#when').value).getTime(), items,
      brand_organic: $('#brand-organic').checked, brand_content: $('#brand-content').checked,
      is_aigc: $('#aigc').checked, consent: $('#consent').checked,
    } });
    toast(`Đã thêm ${r.ids.length} bài vào hàng chờ – hãy bấm Duyệt để lên lịch`);
    renderQueue();
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}

// Tên hàng trên sàn thường rất dài: bỏ phần trong ngoặc, lấy vài từ đầu làm tên thẻ
function cardName(s) {
  const t = String(s || '').replace(/\[[^\]]*\]|【[^】]*】/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length <= 30 ? t : t.slice(0, 31).replace(/\s+\S*$/, '').slice(0, 30);
}

function productDialog(p) {
  const d = openDialog('Sản phẩm cần gắn giỏ', `<form style="display:flex;flex-direction:column;gap:14px">
    <label class="f">Link sản phẩm<input type="text" name="link" maxlength="1500" value="${esc(p.product_link || '')}" placeholder="Dán link TikTok Shop hoặc Shopee"></label>
    <label class="f">Tên trên thẻ giỏ hàng<input type="text" name="name" maxlength="100" value="${esc(p.product_name || '')}" placeholder="Ngắn gọn, ví dụ: Khăn giấy TopGia XL"></label>
    <div role="alert" style="color:var(--bad)" hidden></div>
    <button class="btn primary">Lưu</button></form>`);
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    try {
      await api(`/posts/${p.id}/product`, { method: 'POST', body: { product_link: f.link.value, product_name: f.name.value } });
      d.close(); toast('Đã lưu sản phẩm'); drawQueue();
    } catch (err) { const a = $('[role=alert]', d); a.textContent = err.message; a.hidden = false; }
  });
}

function cartDialog(p) {
  const d = openDialog(`Gắn giỏ cho @${p.username || ''}`, `
    <ol style="margin:0;padding-left:20px;line-height:1.7">
      <li>Mở TikTok trên điện thoại, đúng tài khoản <b>@${esc(p.username || '')}</b>, vào <b>Hộp thư</b>, bấm thông báo video.</li>
      <li>Ở màn hình đăng, bấm <b>Thêm liên kết</b>, chọn <b>Sản phẩm</b>, tìm món bên dưới rồi thêm.</li>
      <li>Dán mô tả (TikTok không nhận mô tả kèm bản nháp).${p.is_aigc ? ' Bật nhãn nội dung do AI tạo.' : ''}</li>
      <li>Bấm <b>Đăng</b>, rồi quay lại đây bấm "Đã gắn &amp; đăng".</li>
    </ol>
    ${p.product_name ? copyRow('Tên thẻ', p.product_name) : ''}
    ${p.product_link ? copyRow('Link', p.product_link) : '<div class="note">Bài này chưa có link sản phẩm.</div>'}
    ${p.title ? copyRow('Mô tả', p.title) : ''}
    ${p.product_link ? `<a class="btn" href="${esc(p.product_link)}" target="_blank" rel="noopener">Mở trang sản phẩm</a>` : ''}
    <div data-qr></div>`);
  const codes = [['Mô tả bài đăng', p.title], ['Link sản phẩm', p.product_link]].filter(([, t]) => t);
  if (codes.length) qrCodes($('[data-qr]', d), codes);
}
// Quét bằng điện thoại để khỏi gõ lại; mã tạo trong máy, không gửi nội dung ra ngoài
async function qrCodes(box, codes) {
  const list = await Promise.all(codes.map(([label, text]) => api('/qr', { method: 'POST', body: { text } }).then((r) => [label, r.svg], (e) => [label, null, e.message])));
  box.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px"><b>Quét để đưa sang điện thoại</b><div style="display:flex;flex-wrap:wrap;gap:16px">${list.map(([label, svg, err]) => `<figure style="margin:0;flex:1 1 220px;max-width:300px">
      ${svg ? `<img src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}" alt="Mã QR ${label.toLowerCase()}" style="width:100%;display:block;border-radius:10px">` : `<div class="note">${esc(err)}. Hãy dùng nút Sao chép.</div>`}
      <figcaption class="small" style="margin-top:6px;text-align:center">${label}</figcaption></figure>`).join('')}</div>
    <span class="small">Dùng camera điện thoại. Camera không chép được chữ thì thử quét bằng Zalo.</span></div>`;
}

async function drawQueue() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const { posts } = await api(`/posts?from=${start.getTime() - 7 * 864e5}&to=${start.getTime() + 30 * 864e5}`);
  const counts = {};
  posts.forEach((p) => { if (p.status !== 'canceled') counts[p.status] = (counts[p.status] || 0) + 1; });
  $('#q-sum').innerHTML = `
    ${counts.pending_approval ? `<span class="tag warn">${counts.pending_approval} chờ duyệt</span><button class="btn sm" id="approve-all">Duyệt tất cả</button>` : ''}
    ${counts.needs_cart ? `<span class="tag violet">${counts.needs_cart} chờ gắn giỏ</span>` : ''}
    ${counts.failed ? `<span class="tag bad">${counts.failed} lỗi</span>` : ''}`;
  $('#approve-all')?.addEventListener('click', async () => {
    const r = await api('/posts/approve-all', { method: 'POST' }); toast(`Đã duyệt ${r.count} bài`); drawQueue();
  });

  const days = [...Array(7)].map((_, i) => new Date(start.getTime() + i * 864e5));
  const wd = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const sel = compose.day;
  $('#week').innerHTML = days.map((d) => {
    const key = d.toDateString();
    const n = posts.filter((p) => new Date(p.scheduled_at).toDateString() === key && p.status !== 'canceled').length;
    return `<button type="button" class="day ${sel === key ? 'on' : ''}" data-day="${key}"><div class="s">${wd[d.getDay()]}</div><div class="n">${d.getDate()}</div><div class="s">${n} bài</div></button>`;
  }).join('');
  $$('[data-day]').forEach((b) => b.addEventListener('click', () => { compose.day = compose.day === b.dataset.day ? null : b.dataset.day; drawQueue(); }));

  const product = (p) => {
    const name = p.product_name || (p.product_link ? 'Mở sản phẩm' : '');
    const show = name ? `Giỏ: ${p.product_link ? `<a href="${esc(p.product_link)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name)}` : '';
    if (p.status === 'published') return show ? `<div class="small" style="margin-top:4px">${show}</div>` : '';
    return `<div class="small" style="margin-top:6px">${show} <button type="button" class="btn sm" data-product="${p.id}">${name ? 'Sửa' : '+ Link sản phẩm'}</button></div>`;
  };
  const list = posts.filter((p) => p.status !== 'canceled' && (!sel || new Date(p.scheduled_at).toDateString() === sel));
  $('#q-list').innerHTML = list.length ? `<div class="tablewrap"><table class="t" style="min-width:600px"><thead><tr>
    <th scope="col" style="width:13%">Giờ</th><th scope="col" style="width:27%">Video</th><th scope="col" style="width:18%">Tài khoản</th>
    <th scope="col" style="width:12%">Cách đăng</th><th scope="col" style="width:14%">Trạng thái</th><th scope="col" style="width:16%"><span class="sr">Thao tác</span></th>
  </tr></thead><tbody>${list.map((p) => {
    const [label, cls] = STATUS[p.status] || [p.status, 'gray'];
    let act = '';
    if (p.status === 'pending_approval') act = `<button class="btn sm primary" data-approve="${p.id}">Duyệt</button>`;
    if (p.status === 'needs_cart') act = `<button class="btn sm primary" data-howcart="${p.id}">Gắn giỏ</button> <button class="btn sm" data-cart="${p.id}">Đã gắn &amp; đăng</button>`;
    if (p.status === 'failed') act = `<button class="btn sm" data-resched="${p.id}">Dời lịch</button>`;
    if (['pending_approval', 'scheduled', 'failed'].includes(p.status)) act += ` <button class="btn sm" data-cancel="${p.id}">Hủy</button>`;
    return `<tr>
      <td><b>${fmtTime(p.scheduled_at)}</b></td>
      <td>${esc(p.title ? p.title.slice(0, 60) : p.original_name)}<div class="small">${esc(p.original_name || '')} · ${fmtSize(p.size)}</div>${product(p)}</td>
      <td>@${esc(p.username || '')}</td>
      <td>${p.mode === 'direct' ? 'Trực tiếp' + `<div class="small">${PRIVACY_LABEL[p.privacy_level] || ''}</div>` : 'Bản nháp'}</td>
      <td><span class="tag ${cls}" title="${esc(p.error || '')}">${label}</span>${p.error && p.status === 'failed' ? `<div class="small" style="margin-top:4px;max-width:200px">${esc(p.error)}</div>` : ''}</td>
      <td><div class="row" style="gap:6px">${act}</div></td></tr>`;
  }).join('')}</tbody></table></div>` : '<div class="panel empty">Chưa có bài nào trong khoảng này.</div>';

  $('#q-list').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const post = posts.find((p) => String(p.id) === (b.dataset.product || b.dataset.howcart));
    if (post) return b.dataset.product ? productDialog(post) : cartDialog(post);
    try {
      if (b.dataset.approve) await api(`/posts/${b.dataset.approve}/approve`, { method: 'POST' });
      if (b.dataset.cancel) await api(`/posts/${b.dataset.cancel}/cancel`, { method: 'POST' });
      if (b.dataset.cart) await api(`/posts/${b.dataset.cart}/cart-done`, { method: 'POST' });
      if (b.dataset.resched) {
        const v = await askText('Giờ đăng mới', toLocalInput(new Date(Date.now() + 36e5)), 'datetime-local');
        if (v == null) return;
        const when = new Date(v).getTime();
        if (!when) return toast('Hãy chọn đủ ngày và giờ', true);
        await api(`/posts/${b.dataset.resched}/reschedule`, { method: 'POST', body: { scheduled_at: when } });
        toast('Đã dời lịch – bấm Duyệt lại để xác nhận');
      }
      drawQueue();
    } catch (err) { toast(err.message, true); }
  };
}

// ================= 3. Phân tích =================

let anaDays = 7, anaAcc = '';

async function renderAnalytics() {
  await loadAccounts();
  const d = await api(`/analytics?days=${anaDays}${anaAcc ? `&account_id=${anaAcc}` : ''}`);
  const c = d.kpi.current, p = d.kpi.previous;
  const eng = c.likes + c.comments + c.shares, engP = p.likes + p.comments + p.shares;
  const delta = (a, b) => {
    if (!b) return '<div class="d" style="color:var(--muted)">chưa có kỳ trước</div>';
    const r = ((a - b) / b) * 100;
    return `<div class="d ${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '+' : ''}${r.toFixed(0)}% so với kỳ trước</div>`;
  };
  const rate = c.views ? (eng / c.views) * 100 : 0, rateP = p.views ? (engP / p.views) * 100 : 0;
  const maxDay = Math.max(1, ...d.daily.map((x) => x.views));
  const maxAcc = Math.max(1, ...d.byAccount.map((x) => x.views));
  const heatVals = d.heat.values.flat().filter((x) => x != null);
  const hMax = Math.max(1, ...heatVals);
  const shade = (v) => {
    if (v == null) return 'var(--track)';
    const t = v / hMax;
    return t > 0.75 ? '#0F766E' : t > 0.5 ? '#14B8A6' : t > 0.25 ? '#99F6E4' : 'var(--accent-bg)';
  };
  let best = null;
  d.heat.values.forEach((r, i) => r.forEach((v, j) => { if (v != null && (!best || v > best.v)) best = { v, r: d.heat.rows[i], c: d.heat.cols[j] }; }));

  view.innerHTML = `
  <div class="head">
    <div><h1>Phân tích kết quả</h1><p class="sub">Số liệu các video đăng trong ${anaDays} ngày gần nhất · đồng bộ tự động mỗi giờ</p></div>
    <div class="row">
      <label class="sr" for="ana-acc">Tài khoản</label>
      <select id="ana-acc"><option value="">Tất cả tài khoản</option>${state.accounts.map((a) => `<option value="${a.id}" ${anaAcc == a.id ? 'selected' : ''}>@${esc(a.username)}</option>`).join('')}</select>
      ${[7, 30, 90].map((n) => `<button class="pill ${anaDays === n ? 'on' : ''}" data-days="${n}">${n} ngày</button>`).join('')}
      <button class="btn" id="csv">Xuất CSV</button>
    </div>
  </div>
  <div class="cards">
    <div class="card"><div class="k">Lượt xem</div><div class="v">${short(c.views)}</div>${delta(c.views, p.views)}</div>
    <div class="card"><div class="k">Lượt tương tác</div><div class="v">${short(eng)}</div>${delta(eng, engP)}</div>
    <div class="card"><div class="k">Tỉ lệ tương tác</div><div class="v">${pct(eng, c.views)}</div>${p.views ? `<div class="d ${rate >= rateP ? 'up' : 'down'}">${rate >= rateP ? '+' : '−'}${Math.abs(rate - rateP).toFixed(1).replace('.', ',')} điểm</div>` : ''}</div>
    <div class="card"><div class="k">Video đã đăng</div><div class="v">${c.n}</div><div class="d" style="color:var(--muted)">TB ${short(c.n ? c.views / c.n : 0)} view/video</div></div>
  </div>
  <div class="split">
    <section class="panel" style="flex:3 1 460px;min-width:0" aria-labelledby="h-daily">
      <h2 id="h-daily" style="margin-bottom:18px">Lượt xem tăng theo ngày</h2>
      ${d.daily.length ? `<div class="chart" role="img" aria-label="Biểu đồ lượt xem theo ngày">${d.daily.slice(-14).map((x) => `
        <div class="col ${x.views === maxDay ? 'max' : ''}"><span>${short(x.views)}</span><div style="height:${(x.views / maxDay) * 85}%"></div></div>`).join('')}</div>
        <div class="xlab" aria-hidden="true">${d.daily.slice(-14).map((x) => `<span>${x.day.slice(8)}/${x.day.slice(5, 7)}</span>`).join('')}</div>`
        : '<div class="empty">Cần ít nhất 2 ngày đồng bộ để vẽ biểu đồ.</div>'}
    </section>
    <section class="panel" style="flex:2 1 300px;min-width:0;display:flex;flex-direction:column;gap:14px" aria-labelledby="h-acc">
      <h2 id="h-acc">Lượt xem theo tài khoản</h2>
      ${d.byAccount.slice(0, 8).map((a) => `<div><div class="row" style="justify-content:space-between;font-size:13px"><span>@${esc(a.username)}</span><b>${short(a.views)}</b></div>
        <div class="hbar"><div style="width:${(a.views / maxAcc) * 100}%"></div></div></div>`).join('') || '<div class="empty">Chưa có dữ liệu</div>'}
    </section>
  </div>
  <div class="split">
    <section style="flex:3 1 460px;min-width:0;display:flex;flex-direction:column;gap:12px" aria-labelledby="h-top">
      <h2 id="h-top">Video hiệu quả nhất</h2>
      ${d.top.length ? `<div class="tablewrap"><table class="t" style="min-width:640px"><thead><tr>
        <th scope="col" style="width:36%">Video</th><th scope="col" class="num" style="width:14%">Lượt xem</th><th scope="col" class="num" style="width:12%">Thích</th>
        <th scope="col" class="num" style="width:12%">B.luận</th><th scope="col" class="num" style="width:12%">Chia sẻ</th><th scope="col" class="num" style="width:14%">Tương tác</th>
      </tr></thead><tbody>${d.top.map((v) => `<tr>
        <th scope="row" style="font-weight:600">${v.share_url ? `<a href="${esc(v.share_url)}" target="_blank" rel="noopener">${esc((v.title || 'Video').slice(0, 60))}</a>` : esc((v.title || 'Video').slice(0, 60))}
          <div class="small">@${esc(v.username)} · ${fmtTime(v.create_time * 1000)}</div></th>
        <td class="num">${short(v.view_count)}</td><td class="num">${short(v.like_count)}</td><td class="num">${short(v.comment_count)}</td>
        <td class="num">${short(v.share_count)}</td><td class="num"><b>${pct(v.like_count + v.comment_count + v.share_count, v.view_count)}</b></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="panel empty">Chưa có video trong khoảng này.</div>'}
    </section>
    <section class="panel" style="flex:2 1 300px;min-width:0" aria-labelledby="h-heat">
      <h2 id="h-heat">Khung giờ đăng hiệu quả</h2>
      <p class="small" style="margin:4px 0 14px">Lượt xem trung bình theo giờ đăng (90 ngày) · màu đậm = cao hơn</p>
      <div class="heat"><span></span>${d.heat.cols.map((c) => `<span>${c}</span>`).join('')}
        ${d.heat.rows.map((r, i) => `<span style="text-align:left">${r}</span>${d.heat.values[i].map((v) => `<div class="c" style="background:${shade(v)}" title="${v == null ? 'Chưa có dữ liệu' : short(v) + ' view TB'}"></div>`).join('')}`).join('')}
      </div>
      <p style="margin:16px 0 0;line-height:1.5">${best ? `<b>Gợi ý:</b> khung ${esc(best.c)} ${esc(best.r)} đang cho lượt xem trung bình cao nhất (${short(best.v)}).` : 'Chưa đủ dữ liệu để gợi ý.'}</p>
    </section>
  </div>`;

  $$('[data-days]').forEach((b) => b.addEventListener('click', () => { anaDays = Number(b.dataset.days); renderAnalytics(); }));
  $('#ana-acc').addEventListener('change', (e) => { anaAcc = e.target.value; renderAnalytics(); });
  $('#csv').addEventListener('click', () => {
    const rows = [['video_id', 'tai_khoan', 'tieu_de', 'ngay_dang', 'luot_xem', 'thich', 'binh_luan', 'chia_se', 'link']];
    d.top.forEach((v) => rows.push([v.id, v.username, v.title, new Date(v.create_time * 1000).toISOString(), v.view_count, v.like_count, v.comment_count, v.share_count, v.share_url]));
    const csv = '﻿' + rows.map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `aff-studio-${anaDays}ngay.csv`; a.click();
  });
}

// ================= Tổng quan =================

async function renderOverview() {
  const [st, cfgR] = await Promise.all([api('/status'), api('/config')]);
  let sp30 = null;
  if (st.shopee.n) sp30 = await api('/sp/results?days=30').catch(() => null);
  const card = (href, k, v, d = '') => `<a class="card" href="${href}" style="text-decoration:none;color:inherit"><div class="k">${k}</div><div class="v">${v}</div>${d}</a>`;
  const q = st.queue;
  view.innerHTML = `
  <div class="head"><div><h1>Tổng quan</h1><p class="sub">Tình hình tất cả tài khoản TikTok và Shopee Affiliate.</p></div></div>
  ${!st.tiktok.n && !st.shopee.n ? `<div class="panel" style="display:flex;flex-direction:column;gap:12px">
    <h2>Bắt đầu</h2>
    <p style="margin:0;line-height:1.6">1. <b>Shopee:</b> vào <a href="#sp-accounts">Tài khoản &amp; link</a> để thêm tài khoản Shopee Affiliate (chưa có API vẫn dùng được).<br>
    2. <b>TikTok:</b> vào <a href="#settings">Cài đặt</a> điền khóa app TikTok, rồi <a href="#accounts">kết nối tài khoản</a>.</p>
    ${window.affDesktop && !cfgR.demo ? '<div><button class="btn" id="ov-demo">Mở bản dùng thử với dữ liệu mẫu</button></div>' : ''}
  </div>` : ''}
  <h2>TikTok</h2>
  <div class="cards">
    ${card('#accounts', 'Tài khoản đang hoạt động', `${st.tiktok.ok || 0}<span class="small"> / ${st.tiktok.n}</span>`, st.tiktok.n - (st.tiktok.ok || 0) ? `<div class="d down">${st.tiktok.n - (st.tiktok.ok || 0)} cần kết nối lại</div>` : '')}
    ${card('#queue', 'Chờ bạn duyệt', q.pending || 0, q.pending ? '<div class="d" style="color:var(--warn)">Bấm để duyệt</div>' : '')}
    ${card('#queue', 'Đã lên lịch', q.scheduled || 0, st.nextPostAt ? `<div class="d" style="color:var(--muted)">Bài kế tiếp ${fmtTime(st.nextPostAt)}</div>` : '')}
    ${card('#queue', 'Chờ gắn giỏ hàng', q.cart || 0, q.failed ? `<div class="d down">${q.failed} bài lỗi</div>` : '')}
  </div>
  <h2>Shopee Affiliate · 30 ngày</h2>
  <div class="cards">
    ${card('#sp-accounts', 'Tài khoản', `${st.shopee.ok || 0}<span class="small"> / ${st.shopee.n}</span>`)}
    ${card('#sp-results', 'Hoa hồng ước tính', sp30 ? money(sp30.kpi.current.commission) + ' ₫' : '–')}
    ${card('#sp-results', 'Đơn hàng', sp30 ? nf.format(sp30.kpi.current.orders) : '–')}
    ${card('#sp-results', 'Doanh số', sp30 ? money(sp30.kpi.current.gmv) : '–')}
  </div>`;
  $('#ov-demo')?.addEventListener('click', () => { window.affDesktop.openDemo(); toast('Đang mở bản dùng thử trong cửa sổ mới…'); });
}

// ================= Cài đặt =================

async function renderSettings() {
  const s = await api('/settings');
  const desk = !!window.affDesktop;
  view.innerHTML = `
  <div class="head"><div><h1>Cài đặt</h1><p class="sub">Thay đổi được lưu vào file cấu hình và có hiệu lực sau khi khởi động lại AFF Studio.</p></div></div>
  ${s.defaultPassword ? '<div class="note"><b>Hãy đặt mật khẩu riêng.</b> Mật khẩu dùng khi mở AFF Studio từ trình duyệt hoặc máy khác (qua ngrok). Trong ứng dụng Windows bạn được đăng nhập tự động.</div>' : ''}
  <form id="set-form" style="display:flex;flex-direction:column;gap:20px">
    <section class="panel kv" aria-labelledby="set-acc">
      <h2 id="set-acc" style="grid-column:1/-1">Đăng nhập AFF Studio</h2>
      <label class="f">Mật khẩu mới<input type="password" name="new_password" autocomplete="new-password" placeholder="Để trống = giữ nguyên"></label>
    </section>
    <section class="panel kv" aria-labelledby="set-tt">
      <h2 id="set-tt" style="grid-column:1/-1">Khóa app TikTok</h2>
      <p class="small" style="grid-column:1/-1;margin:0">Lấy ở developers.tiktok.com → Manage apps. Để trống nếu chỉ dùng Shopee. Redirect URI cần khai báo trên TikTok: <b>${esc(s.redirectUri)}</b></p>
      <label class="f">Client key<input type="text" name="TIKTOK_CLIENT_KEY" value="${esc(s.TIKTOK_CLIENT_KEY)}" autocomplete="off"></label>
      <label class="f">Client secret<input type="password" name="TIKTOK_CLIENT_SECRET" placeholder="${s.TIKTOK_CLIENT_SECRET_SET ? 'Đã lưu – để trống = giữ nguyên' : 'Chưa có'}" autocomplete="new-password"></label>
    </section>
    <section class="panel" style="display:flex;flex-direction:column;gap:12px;align-items:flex-start" aria-labelledby="set-vc">
      <h2 id="set-vc">Giọng đọc Vclip</h2>
      <p class="small" style="margin:0">Dùng cho phần lồng tiếng ở mục Làm video. Lưu riêng, không cần khởi động lại.</p>
      <button class="btn" type="button" id="set-vclip">Khóa và giọng Vclip</button>
    </section>
    <section class="panel kv" aria-labelledby="set-run">
      <h2 id="set-run" style="grid-column:1/-1">Vận hành</h2>
      <label class="f">Đồng bộ số liệu mỗi (phút)<input type="text" inputmode="numeric" name="SYNC_INTERVAL_MINUTES" value="${esc(s.SYNC_INTERVAL_MINUTES)}"></label>
      <label class="f">Giới hạn bài đăng trực tiếp / tài khoản / ngày<input type="text" inputmode="numeric" name="DAILY_POST_LIMIT" value="${esc(s.DAILY_POST_LIMIT)}"></label>
      <label class="f">Múi giờ<input type="text" name="TIMEZONE" value="${esc(s.TIMEZONE)}"></label>
    </section>
    <section class="panel kv" aria-labelledby="set-net">
      <h2 id="set-net" style="grid-column:1/-1">Địa chỉ &amp; cổng</h2>
      <p class="small" style="grid-column:1/-1;margin:0">Chỉ đổi khi dùng ngrok/tên miền riêng cho TikTok, hoặc khi cổng bị trùng.</p>
      <label class="f">BASE_URL<input type="text" name="BASE_URL" value="${esc(s.BASE_URL)}"></label>
      <label class="f">Cổng (PORT)<input type="text" inputmode="numeric" name="PORT" value="${esc(s.PORT)}"></label>
    </section>
    <div class="row">
      <button class="btn primary" type="submit">${desk ? 'Lưu &amp; khởi động lại' : 'Lưu'}</button>
      ${desk ? '<button class="btn" type="button" id="set-folder">Mở thư mục dữ liệu</button>' : ''}
      <span class="small">Dữ liệu: ${esc(s.dataDir)}</span>
    </div>
  </form>`;
  $('#set-vclip').onclick = async () => { try { st_.vclip = await api('/studio/vclip'); vclipDialog(); } catch (e) { toast(e.message, true); } };
  $('#set-folder')?.addEventListener('click', () => window.affDesktop.openDataFolder());
  $('#set-form').onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api('/settings', { method: 'POST', body });
      if (desk) { toast('Đã lưu – đang khởi động lại…'); setTimeout(() => window.affDesktop.relaunch(), 600); }
      else toast('Đã lưu. Hãy tắt rồi chạy lại AFF Studio để áp dụng.');
    } catch (err) { toast(err.message, true); }
  };
}

// ================= Giao diện chung: chủ đề, thanh trạng thái =================

function applyTheme(t) {
  try { localStorage.setItem('aff-theme', t); } catch {}
  const real = t === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t;
  document.documentElement.dataset.theme = real;
  $$('[data-theme-set]').forEach((b) => b.classList.toggle('on', b.dataset.themeSet === t));
}
$$('[data-theme-set]').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.themeSet)));
applyTheme((() => { try { return localStorage.getItem('aff-theme') || 'dark'; } catch { return 'dark'; } })());

async function refreshTopbar() {
  try {
    const st = await api('/status');
    const parts = [];
    parts.push(`<span class="pillstat"><span class="dot"></span>TikTok: ${st.tiktok.ok || 0}/${st.tiktok.n} tài khoản · Shopee: ${st.shopee.ok || 0}/${st.shopee.n} tài khoản</span>`);
    if (st.queue.pending) parts.push(`<a href="#queue" class="warn">${st.queue.pending} bài chờ duyệt</a>`);
    if (st.queue.running) parts.push(`${st.queue.running} bài đang đăng`);
    if (st.nextPostAt) parts.push(`Bài kế tiếp: ${fmtTime(st.nextPostAt)}`);
    parts.push(`Đã đăng 24h: ${st.posted24}`);
    const sync = Math.max(st.tiktok.synced || 0, st.shopee.synced || 0);
    if (sync) parts.push(`Đồng bộ lúc ${fmtTime(sync)}`);
    $('#topbar').innerHTML = parts.join('<span aria-hidden="true">·</span>');
  } catch {}
}

(async () => {
  try {
    const c = await api('/config');
    state.config = c;
    $('#ver').textContent = `AFF Studio v${c.version}${c.demo ? ' · Dùng thử' : ''}`;
    if (window.affDesktop) $('#logout-form').hidden = true;
  } catch {}
})();
refreshTopbar();
setInterval(refreshTopbar, 30000);

route();
setInterval(() => { if ((location.hash || '#accounts').startsWith('#queue') && $('#q-list')) drawQueue().catch(() => {}); }, 30000);
