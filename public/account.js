// AFF Studio – chi tiết và chấm điểm từng tài khoản TikTok
'use strict';

const accView = { id: null };
const gradeTag = (n) => (n == null ? 'gray' : n >= 60 ? 'ok' : n >= 40 ? 'warn' : 'bad');

async function renderAccountDetail() {
  if (!accView.id) { location.hash = 'accounts'; return; }
  const d = await api(`/accounts/${accView.id}/detail`);
  const a = d.account, s = d.score;
  const follow = (c) => (c ? `<div class="d ${c.followers >= 0 ? 'up' : 'down'}">${c.followers >= 0 ? '+' : ''}${nf.format(c.followers)} trong ${c.days} ngày</div>` : '<div class="d" style="color:var(--muted)">chưa đủ ngày để so</div>');
  const er = (v) => (v.view_count ? (((v.like_count + v.comment_count + v.share_count) / v.view_count) * 100).toFixed(1).replace('.', ',') + '%' : '–');
  const date = (ms) => new Date(ms).toLocaleDateString('vi-VN');
  const tips = s.parts.filter((p) => p.tip);
  const chart = [...d.recent].reverse();
  const max = Math.max(1, ...chart.map((v) => v.view_count));
  const table = (list) => `<div class="tablewrap"><table class="t" style="min-width:720px"><thead><tr><th scope="col">Video</th><th scope="col">Đăng</th><th scope="col" class="num">View</th>
    <th scope="col" class="num">Thích</th><th scope="col" class="num">Bình luận</th><th scope="col" class="num">Chia sẻ</th><th scope="col" class="num">Tương tác</th></tr></thead><tbody>
    ${list.map((v) => `<tr><th scope="row" style="font-weight:600;max-width:340px">${v.share_url ? `<a href="${esc(v.share_url)}" target="_blank" rel="noopener" style="color:inherit">${esc(v.title || 'Không có tiêu đề')}</a>` : esc(v.title || 'Không có tiêu đề')}</th>
      <td class="small">${fmtTime(v.create_time * 1000)}</td><td class="num"><b>${short(v.view_count)}</b></td><td class="num">${short(v.like_count)}</td><td class="num">${short(v.comment_count)}</td><td class="num">${short(v.share_count)}</td><td class="num">${er(v)}</td></tr>`).join('')}
    </tbody></table></div>`;

  view.innerHTML = `
  <div class="head"><div class="acc" style="gap:14px">${avatar(a)}<div><h1>${esc(a.display_name || a.username)}</h1>
      <p class="sub">@${esc(a.username || '')} · ${esc(a.group_name || 'chưa có nhóm')} · ${a.last_synced_at ? 'đồng bộ ' + fmtTime(a.last_synced_at) : 'chưa đồng bộ'}</p></div></div>
    <div class="row"><a class="btn" href="#accounts">← Tài khoản</a><button class="btn primary" id="ad-sync">Đồng bộ</button></div></div>
  <div class="split">
    <section class="panel" style="flex:1 1 240px;max-width:320px;text-align:center;display:flex;flex-direction:column;gap:10px;align-items:center" aria-labelledby="ad-score">
      <h2 id="ad-score">Điểm tài khoản</h2>
      <div role="img" aria-label="${s.total == null ? 'Chưa đủ dữ liệu' : s.total + ' trên 100 điểm'}" style="width:150px;height:150px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--accent) ${(s.total || 0) * 3.6}deg,var(--track) 0)">
        <div style="width:120px;height:120px;border-radius:50%;background:var(--surface);display:grid;place-items:center"><span style="font-size:40px;font-weight:700">${s.total ?? '–'}</span></div></div>
      <span class="tag ${gradeTag(s.total)}">${esc(s.grade)}</span>
      <p class="small" style="margin:0;line-height:1.5">${s.total == null ? `Cần ít nhất 3 video công khai đăng quá 1 ngày (hiện có ${s.settled}).` : 'Thang điểm của AFF Studio, dựa trên số liệu công khai của kênh. Không phải điểm của TikTok.'}</p>
    </section>
    <section class="panel" style="flex:999 1 460px;min-width:0;display:flex;flex-direction:column;gap:14px" aria-labelledby="ad-parts">
      <h2 id="ad-parts">Điểm từng phần</h2>
      ${s.parts.map((p) => `<div><div class="row" style="justify-content:space-between;font-size:14px"><span><b>${esc(p.label)}</b> <span class="small">${esc(p.value)} · điểm tối đa khi ${esc(p.target)}</span></span><b>${p.points == null ? 'không tính' : `${p.points}/${p.weight}`}</b></div>
        <div class="hbar"><div style="width:${p.points == null ? 0 : (p.points / p.weight) * 100}%"></div></div></div>`).join('')}
    </section>
  </div>
  ${tips.length ? `<section class="panel" aria-labelledby="ad-tips"><h2 id="ad-tips" style="margin-bottom:10px">Nên cải thiện</h2><ul style="margin:0;padding-left:20px;line-height:1.7">${tips.map((p) => `<li><b>${esc(p.label)}:</b> ${esc(p.tip)}</li>`).join('')}</ul></section>` : ''}
  <div class="cards">
    <div class="card"><div class="k">Người theo dõi</div><div class="v">${nf.format(a.follower_count || 0)}</div>${follow(d.change30)}</div>
    <div class="card"><div class="k">Tổng lượt thích</div><div class="v">${short(a.likes_count)}</div></div>
    <div class="card"><div class="k">Tổng số video</div><div class="v">${nf.format(a.video_count || 0)}</div></div>
    <div class="card"><div class="k">View trung vị mỗi video</div><div class="v">${s.median_views == null ? '–' : short(s.median_views)}</div><div class="d" style="color:var(--muted)">15 video gần nhất</div></div>
    <div class="card"><div class="k">Đơn affiliate 30 ngày</div><div class="v">${s.orders ? nf.format(s.orders.orders) : '–'}</div><div class="d" style="color:var(--muted)">${s.orders ? 'hoa hồng ' + vnd(s.orders.commission) : 'chưa nhập báo cáo'}</div></div>
  </div>
  <section class="panel" aria-labelledby="ad-info"><h2 id="ad-info" style="margin-bottom:12px">Kết nối và đăng bài</h2>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;font-size:14px">
      ${[['Trạng thái', connTag(a)], ['Kết nối từ', date(a.created_at)], ['Quyền truy cập hết hạn', a.refresh_expires_at ? date(a.refresh_expires_at) : '–'], ['Đăng trực tiếp 24 giờ qua', `${a.posts_24h} bài`],
        ['Đã đăng qua app', `${d.posts.published || 0} bài`], ['Chờ gắn giỏ', `${d.posts.draft || 0} bài`], ['Đang chờ', `${d.posts.waiting || 0} bài`], ['Bị lỗi', `${d.posts.failed || 0} bài`]]
        .map(([k, v]) => `<div><div class="small">${k}</div><div style="margin-top:4px;font-weight:600">${v}</div></div>`).join('')}</div></section>
  ${chart.length ? `<section class="panel" aria-labelledby="ad-chart"><h2 id="ad-chart" style="margin-bottom:18px">Lượt xem ${chart.length} video gần nhất</h2>
    <div class="chart" role="img" aria-label="Lượt xem các video gần nhất, cũ ở bên trái">${chart.map((v) => `<div class="col ${v.view_count === max ? 'max' : ''}" title="${esc(v.title || '')}: ${nf.format(v.view_count)} view"><span>${short(v.view_count)}</span><div style="height:${(v.view_count / max) * 85}%"></div></div>`).join('')}</div>
    <div class="xlab" aria-hidden="true">${chart.map((v) => `<span>${fmtTime(v.create_time * 1000).slice(0, 5)}</span>`).join('')}</div></section>
  <h2>Video nhiều lượt xem nhất</h2>${table(d.top)}
  <h2>Video mới nhất</h2>${table(d.recent)}` : '<div class="panel empty">Chưa có video công khai nào. Đăng video rồi bấm Đồng bộ.</div>'}`;

  $('#ad-sync').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Đang đồng bộ…';
    try { await api(`/accounts/${a.id}/sync`, { method: 'POST' }); toast('Đã đồng bộ số liệu'); } catch (err) { toast(err.message, true); }
    if (location.hash === '#account') renderAccountDetail();
  };
}

window.EXTRA_ROUTES.account = renderAccountDetail;
