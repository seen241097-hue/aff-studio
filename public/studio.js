// AFF Studio – Làm video: link sản phẩm → ảnh → dựng video / AIdancing → giọng Vclip → xuất
'use strict';

const st_ = { id: null, project: null, files: [], data: null, mode: 'edit', vclip: { hasKey: false, voices: [] }, ai: {}, chars: [], timer: null, save: null, busy: false };
const AID = [
  ['264', 'Unbox POV', 'Mở hộp, cầm sản phẩm. Sửa được lời thoại và chọn giọng.'],
  ['209', 'Bán Hàng - Gia Dụng', 'Nhân vật giới thiệu đồ gia dụng, AI tự viết lời.'],
  ['263', 'Ảnh + Prompt', 'Biến một ảnh thật thành cảnh ngắn để ghép thêm.'],
];
const fileUrl = (id) => `/api/studio/files/${id}`;
const sec = (n) => (Math.round((n || 0) * 10) / 10).toLocaleString('vi-VN') + ' giây';
const stFiles = (kind) => st_.files.filter((f) => f.kind === kind);
const stFile = (id) => st_.files.find((f) => f.id === Number(id));

async function openStudio(body) {
  const r = await api('/studio/projects', { method: 'POST', body });
  st_.id = r.id; location.hash = 'studio';
  return r.id;
}

async function renderStudio() {
  clearTimeout(st_.timer);
  await flushStudio();
  if (st_.id) return renderStudioProject();
  const { projects, formats } = await api('/studio/projects');
  view.innerHTML = `
  <div><h1>Làm video</h1><p class="sub">Dán link sản phẩm, lấy ảnh, ghép video, lồng tiếng rồi đưa vào hàng chờ đăng.</p></div>
  <form class="panel row" id="st-new" style="align-items:flex-end">
    <label class="f" style="flex:3 1 320px">Link sản phẩm TikTok Shop hoặc Shopee<input type="text" name="link" placeholder="https://…" autocomplete="off"></label>
    <label class="f" style="flex:2 1 220px">Tên sản phẩm<input type="text" name="name" maxlength="300" placeholder="Có thể điền sau"></label>
    <button class="btn primary" type="submit" value="auto">AI tự làm từ link</button><button class="btn" type="submit" value="new">Tự làm từng bước</button></form>
  ${projects.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px">${projects.map((p) => `
    <article class="card" style="display:flex;flex-direction:column;gap:12px"><div class="acc" style="align-items:flex-start">${thumb(p.image_id ? fileUrl(p.image_id) : '', 64)}
      <div style="min-width:0"><b style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(p.name)}</b>
      <div class="small">${[p.platform === 'tiktok' ? 'TikTok Shop' : p.platform === 'shopee' ? 'Shopee' : '', p.price ? vnd(p.price) : '', formats.find((x) => x.id === p.format)?.name || '', p.outputs ? `${p.outputs} video đã xuất` : 'chưa xuất'].filter(Boolean).join(' · ')}</div></div></div>
      <div class="row"><button class="btn sm primary" data-open="${p.id}">Mở</button><button class="btn sm" data-delp="${p.id}" aria-label="Xóa ${esc(p.name)}">Xóa</button></div></article>`).join('')}</div>`
    : '<div class="panel empty">Chưa có video nào. Dán link sản phẩm ở trên rồi bấm "AI tự làm từ link".</div>'}`;
  $('#st-new').onsubmit = async (e) => {
    e.preventDefault();
    const auto = e.submitter?.value !== 'new', body = Object.fromEntries(new FormData(e.target));
    if (auto && !body.link.trim()) return toast('Hãy dán link sản phẩm, hoặc bấm "Tự làm từng bước"', true);
    try { await openStudio(body); await renderStudio(); if (auto) await autoFromLink(); } catch (err) { toast(err.message, true); }
  };
  view.onclick = async (e) => {
    const o = e.target.closest('[data-open]'); if (o) { st_.id = Number(o.dataset.open); return renderStudio(); }
    const d = e.target.closest('[data-delp]');
    if (d && confirm('Xóa video này cùng toàn bộ ảnh, clip và bản đã xuất? Video đã đưa vào hàng chờ không bị ảnh hưởng.')) {
      try { await api('/studio/projects/' + d.dataset.delp, { method: 'DELETE' }); renderStudio(); } catch (err) { toast(err.message, true); }
    }
  };
}

const ST_DEFAULT = { items: [], fit: 'cover', clip_volume: null, music_volume: 0.15, music_id: null, voice_id: null, script: '', script_prev: '', rw_len: 'longer', rw_wish: '', caption: true, ratio: 'doc', res: 1080, fps: 30, cover: { file_id: null, title: '', reason: '' }, heading: '', speed: 1, vclip_voice: '', ai: { provider: 'gemini', seconds: 20, style: 'daily', format: '', character_id: null, notes: '', wish: '', page: '' } };

const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
// Kích thước khung hình đang chọn
function stSize() { const { ratio, res } = st_.data, long = (Number(res) * 16) / 9; return ratio === 'ngang' ? [long, Number(res)] : [Number(res), long]; }

async function renderStudioProject() {
  const id = st_.id;
  let r;
  try { r = await api('/studio/projects/' + id); } catch (e) { st_.id = null; toast(e.message, true); return renderStudio(); }
  [st_.vclip, st_.ai, { characters: st_.chars }] = await Promise.all([api('/studio/vclip'), api('/studio/ai'), api('/studio/characters')]);
  st_.project = r.project; st_.files = r.files; st_.data = { ...ST_DEFAULT, items: [], ...r.project.data, cover: { ...ST_DEFAULT.cover, ...r.project.data.cover }, ai: { ...ST_DEFAULT.ai, ...r.project.data.ai } };
  const p = r.project, d = st_.data;
  view.innerHTML = `
  <div class="head"><div><h1>Làm video</h1><p class="sub" id="st-title">${esc(p.name)}</p></div><button class="btn" id="st-back">← Tất cả video</button></div>
  <section class="panel" style="display:flex;flex-direction:column;gap:16px" aria-labelledby="st-h1"><h2 id="st-h1">1. Sản phẩm</h2>
    <div class="row" style="align-items:flex-end">
      <label class="f" style="flex:3 1 280px">Link sản phẩm<input type="text" id="st-link" value="${esc(p.link || '')}" placeholder="https://…"></label>
      <label class="f" style="flex:3 1 240px">Tên sản phẩm<input type="text" id="st-name" value="${esc(p.name)}" maxlength="300"></label>
      <label class="f" style="flex:1 1 120px">Giá (₫)<input type="text" inputmode="numeric" id="st-price" value="${p.price ?? ''}"></label></div>
    <div class="row"><button class="btn primary" id="st-auto">AI tự làm từ link</button><button class="btn" id="st-grab">Chọn ảnh từ link</button><button class="btn" data-up="image">Tải ảnh lên</button>
      <span class="small">Bấm vào ảnh để thêm vào video. Có thể kéo thả hoặc dán ảnh (Ctrl+V) vào trang này.</span></div>
    <div id="st-images"></div></section>
  <section class="panel" style="display:flex;flex-direction:column;gap:16px" aria-labelledby="st-h2"><div class="row" style="justify-content:space-between"><h2 id="st-h2">2. Kịch bản và lời thoại</h2><button class="btn sm" id="ai-key">Khóa AI</button></div>
    <label class="f">Điểm nổi bật của sản phẩm<textarea id="ai-notes" rows="3" maxlength="1500" placeholder="Càng rõ thì kịch bản càng đúng. Ví dụ: 10 gói một thùng, có móc treo, giấy 4 lớp">${esc(d.ai.notes)}</textarea></label>
    <label class="f">Yêu cầu riêng cho AI<textarea id="ai-wish" rows="2" maxlength="1500" placeholder="Có thể để trống. Ví dụ: mở đầu bằng câu hỏi, xưng em gọi cả nhà, có cảnh tay cầm sản phẩm">${esc(d.ai.wish)}</textarea></label>
    <div id="ai-page"></div>
    <div class="row" style="align-items:flex-end"><label class="f">AI<select id="ai-who"><option value="gemini" ${d.ai.provider === 'gemini' ? 'selected' : ''}>Gemini (có bậc miễn phí)</option><option value="claude" ${d.ai.provider === 'claude' ? 'selected' : ''}>Claude (trả phí)</option></select></label>
      <label class="f">Độ dài<select id="ai-seconds">${[15, 20, 25, 30, 45, 60].map((x) => `<option value="${x}" ${d.ai.seconds === x ? 'selected' : ''}>${x} giây</option>`).join('')}</select></label>
      <label class="f">Kiểu video<select id="ai-format">${opts([['', 'Để AI tự chọn'], ...st_.ai.formats.map((x) => [x.id, x.name])], d.ai.format)}</select></label>
      <label class="f">Giọng văn<select id="ai-style">${[['daily', 'Đời thường'], ['story', 'Kể chuyện'], ['tips', 'Mẹo vặt'], ['fun', 'Vui nhộn'], ['tet', 'Sắm Tết']].map(([v, l]) => `<option value="${v}" ${d.ai.style === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Nhân vật<select id="ai-char"></select></label><button class="btn" id="ch-open">Lưu nhân vật…</button></div>
    <div id="st-char"></div>
    <div class="row"><button class="btn primary" id="ai-write">AI viết kịch bản</button><button class="btn" id="ai-three">Viết 3 kiểu cùng lúc</button><button class="btn" id="ai-free">Dùng chatbot miễn phí</button></div>
    <div id="st-aijob" role="status" style="display:flex;flex-direction:column;gap:8px"></div><div id="st-plan"></div></section>
  <section class="panel" style="display:flex;flex-direction:column;gap:16px" aria-labelledby="st-h3"><div class="row" style="justify-content:space-between"><h2 id="st-h3">3. Video</h2>
      <div class="row"><button class="pill" data-stmode="edit">Edit video</button><button class="pill" data-stmode="ai">Làm bằng AIdancing</button></div></div>
    <div id="st-video" style="display:flex;flex-direction:column;gap:14px"></div></section>
  <section class="panel" style="display:flex;flex-direction:column;gap:16px" aria-labelledby="st-h4"><div class="row" style="justify-content:space-between"><h2 id="st-h4">4. Lồng tiếng</h2><button class="btn sm" id="st-vkey">Khóa và giọng Vclip</button></div>
    <label class="f">Lời thoại<textarea id="st-script" rows="5" maxlength="5000" placeholder="Bếp nhà mình hay thiếu chỗ để khăn giấy?…">${esc(d.script)}</textarea></label>
    <div id="st-count" class="small"></div>
    <div class="row" style="align-items:flex-end"><label class="f" style="flex:3 1 280px">Nhờ AI sửa lời thoại<input type="text" id="rw-wish" maxlength="1000" value="${esc(d.rw_wish)}" placeholder="Có thể để trống. Ví dụ: vui hơn, thêm đoạn nhà có khách"></label>
      <label class="f">Độ dài<select id="rw-len">${[['longer', 'Dài hơn'], ['shorter', 'Ngắn hơn'], ['same', 'Giữ nguyên'], ['video', 'Vừa với video'], ...[10, 15, 20, 30, 45, 60].map((x) => [String(x), `${x} giây`])].map(([v, l]) => `<option value="${v}" ${d.rw_len === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn" id="rw-go">AI sửa</button><button class="btn" id="rw-undo" ${d.script_prev ? '' : 'hidden'}>Lấy lại lời cũ</button></div>
    <div id="st-vjob" role="status" style="display:flex;flex-direction:column;gap:8px"></div><div id="st-voice"></div></section>
  <section class="panel" style="display:flex;flex-direction:column;gap:16px" aria-labelledby="st-h5"><h2 id="st-h5">5. Xuất video</h2>
    <div class="row" style="align-items:flex-end"><label class="f" style="flex:1 1 280px">Dòng chữ lớn 3 giây đầu<input type="text" id="st-heading" value="${esc(d.heading)}" maxlength="80" placeholder="Có thể để trống"></label>
      <label class="check"><input type="checkbox" id="st-caption" ${d.caption ? 'checked' : ''}>Hiện phụ đề từ lời thoại</label></div>
    <div class="row" style="align-items:flex-end"><label class="f">Khổ video<select id="st-ratio">${opts([['doc', 'Dọc 9:16'], ['ngang', 'Ngang 16:9']], d.ratio)}</select></label>
      <label class="f">Độ phân giải<select id="st-res">${opts([[720, '720p (nhẹ, xuất nhanh)'], [1080, '1080p (nên dùng)'], [1440, '2K (file nặng, xuất lâu)']], d.res)}</select></label>
      <label class="f">Khung hình mỗi giây<select id="st-fps">${opts([[24, '24'], [30, '30 (nên dùng)'], [60, '60 (mượt, file nặng)']], d.fps)}</select></label></div>
    <div id="st-cover"></div>
    <div id="st-job" role="status" style="display:flex;flex-direction:column;gap:8px"></div><div id="st-out"></div></section>`;
  drawStudio();
  bindStudio();
  followJob(r.job);
}

function drawStudio() { drawStChar(); drawStImages(); drawStPlan(); drawStVideo(); drawStVoice(); drawStCover(); drawStOut(); }

function drawStImages() {
  const list = stFiles('image'), marks = new Map((st_.project.script?.images || []).map((x) => [x.file_id, x]));
  const best = Math.max(0, ...list.map((f) => marks.get(f.id)?.score || 0));
  $('#st-images').innerHTML = list.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(${marks.size ? 150 : 110}px,1fr));gap:10px">${list.map((f) => { const m = marks.get(f.id); return `
    <div style="position:relative"><button type="button" data-addfile="${f.id}" title="Thêm vào video" aria-label="Thêm ${esc(f.name)} vào video" style="padding:0;border:1px solid var(--line2);border-radius:10px;overflow:hidden;cursor:pointer;background:var(--track);width:100%;aspect-ratio:1">
      <img src="${fileUrl(f.id)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block"></button>
      <div class="row" style="gap:4px;margin-top:4px;flex-wrap:nowrap"><a class="btn sm" style="flex:1;padding:0 6px" href="${fileUrl(f.id)}?download=1" download aria-label="Lưu ảnh về máy">Lưu</a><button class="btn sm" style="flex:1;padding:0 6px" data-delf="${f.id}" aria-label="Xóa ảnh">Xóa</button></div>${m ? `<div class="small" style="margin-top:6px"><b>${m.score}/10${m.score === best && best > 0 ? ' · đẹp nhất' : ''}</b> ${esc(m.note)}</div>` : ''}</div>`; }).join('')}</div>`
    : '<div class="empty small">Chưa có ảnh sản phẩm.</div>';
}

function drawStPlan() {
  const s = st_.project.script, page = st_.data.ai.page;
  $('#ai-page').innerHTML = page ? `<details><summary class="small" style="cursor:pointer">Đã đọc thông tin từ trang sản phẩm</summary><pre class="small" style="white-space:pre-wrap;max-height:220px;overflow:auto;margin:8px 0">${esc(page)}</pre><button class="btn sm" id="ai-page-del">Bỏ thông tin này</button></details>` : '';
  if (!s) { $('#st-plan').innerHTML = ''; return; }
  const post = [s.caption, s.hashtags.join(' ')].filter(Boolean).join('\n');
  const kinds = Object.keys(st_.project.scripts || {}), prompts = s.scenes.some((x) => x.prompt);
  $('#st-plan').innerHTML = `<div style="display:flex;flex-direction:column;gap:14px">
    ${kinds.length > 1 ? `<div class="row" role="group" aria-label="Kịch bản đã viết">${kinds.map((k) => `<button class="pill ${k === (s.format || '') ? 'on' : ''}" data-kind="${esc(k)}" aria-pressed="${k === (s.format || '')}">${esc(formatName(k))}</button>`).join('')}</div>` : ''}
    <div class="row"><b>Kịch bản: ${esc(formatName(s.format))}</b>${s.character ? `<span class="tag gray">Nhân vật: ${esc(s.character.name)}</span>` : ''}</div>
    ${s.hooks.length ? `<div style="display:flex;flex-direction:column;gap:8px"><b>Dòng chữ mở đầu</b><div class="row">${s.hooks.map((h, i) => `<button class="pill ${st_.data.heading === h ? 'on' : ''}" data-hook="${i}" aria-pressed="${st_.data.heading === h}">${esc(h)}</button>`).join('')}</div></div>` : ''}
    <div class="tablewrap"><table class="t" style="min-width:640px;white-space:normal"><thead><tr><th scope="col">Cảnh</th><th scope="col">Quay gì</th><th scope="col">Lời thoại</th><th scope="col">Giây</th><th scope="col">Prompt tạo video</th></tr></thead><tbody>
      ${s.scenes.map((x, i) => `<tr><td>${i + 1}</td><td style="white-space:normal"><div style="display:flex;gap:10px;align-items:flex-start">${stFile(x.file_id) ? thumb(fileUrl(x.file_id), 48) : ''}<span>${esc(x.shot)}</span></div></td><td style="white-space:normal">${esc(x.voice)}</td><td>${x.seconds.toLocaleString('vi-VN')}</td><td>${x.prompt ? `<button class="btn sm" data-copy="${esc(scenePrompt(s, x))}" title="${esc(scenePrompt(s, x))}">Chép prompt</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    ${post ? copyRow('Mô tả', post) : ''}
    ${prompts ? `<div class="row"><button class="btn sm" data-copy="${esc(fullPrompt(s))}">Chép một prompt cho cả video</button>${kinds.length > 1 ? `<button class="btn sm" id="ai-copyall">Chép prompt của ${kinds.length} kịch bản</button>` : ''}<span class="small">Dán vào Google Flow, AIdancing hoặc AI làm video khác, kèm ảnh sản phẩm${s.character ? ' và ảnh nhân vật' : ''}.</span></div>` : ''}
    <div class="row"><button class="btn primary" id="ai-use">Dùng lời thoại này</button>${s.scenes.some((x) => stFile(x.file_id)) ? '<button class="btn" id="ai-items">Ghép ảnh theo kịch bản</button>' : ''}${kinds.length > 1 ? '<button class="btn" id="ai-split">Tách thành video riêng</button>' : ''}<span class="small">AI có thể viết sai chi tiết, bạn đọc lại trước khi dùng.</span></div></div>`;
}

const formatName = (id) => st_.ai.formats.find((x) => x.id === id)?.name || 'AI tự chọn kiểu';
// Cảnh có người thì ghép thêm phần tả nhân vật, giống hệt nhau ở mọi cảnh để AI giữ một gương mặt
const charLine = (s) => `The character is ${s.character.text.replace(/[.\s]+$/, '')}. Keep the same face, hair, body and outfit as the character reference image.`;
const scenePrompt = (s, x) => (s.character && x.person ? `${x.prompt} ${charLine(s)}` : x.prompt);
function fullPrompt(s) {
  let t = 0;
  const list = s.scenes.filter((x) => x.prompt), total = list.reduce((n, x) => n + x.seconds, 0), n1 = (n) => Math.round(n * 10) / 10;
  return [`One continuous vertical 9:16 video, about ${Math.round(total)} seconds, ${list.length} scenes. Keep the product exactly the same shape, color and label as the product image in every scene. No on-screen text, no captions, no speech.`,
    ...(s.character && list.some((x) => x.person) ? [charLine(s)] : []),
    ...list.map((x, i) => `Scene ${i + 1} (${n1(t)}s to ${n1(t += x.seconds)}s): ${x.prompt}`)].join('\n');
}

// ---------- Nhân vật dùng lại cho nhiều video ----------
const SLOT = { face: 'Khuôn mặt', body: 'Toàn thân', side: 'Góc nghiêng' };
const charPic = (c, k) => `/api/studio/characters/${c.id}/${k}?v=${c.updated_at}`;
const charPics = (c, size) => c.images.map((k) => `<a href="${charPic(c, k)}&download=1" download title="Lưu ảnh ${SLOT[k].toLowerCase()}" aria-label="Lưu ảnh ${SLOT[k].toLowerCase()} của ${esc(c.name)}">${thumb(charPic(c, k), size)}</a>`).join('');
function drawStChar() {
  const d = st_.data.ai, c = st_.chars.find((x) => x.id === d.character_id);
  if (d.character_id && !c) d.character_id = null;
  $('#ai-char').innerHTML = opts([['', 'Không dùng'], ...st_.chars.map((x) => [x.id, esc(x.name)])], c ? c.id : '');
  $('#ch-open').textContent = st_.chars.length ? 'Sửa nhân vật…' : 'Lưu nhân vật…';
  $('#st-char').innerHTML = c ? `<div class="row">${charPics(c, 48)}<span class="small">${esc([c.look, c.outfit].filter(Boolean).join('. '))}${c.images.length ? '. Bấm vào ảnh để lưu về máy, rồi tải lên web làm video cùng ảnh sản phẩm.' : ''}</span></div>` : '';
}
function charDialog(cur = st_.chars.find((x) => x.id === st_.data.ai.character_id)) {
  const c = cur || { name: '', look: '', outfit: '', images: [] };
  const d = openDialog('Nhân vật của kênh', `${st_.chars.length ? `<div class="row">${st_.chars.map((x) => `<button type="button" class="pill ${x.id === c.id ? 'on' : ''}" data-ch="${x.id}">${esc(x.name)}</button>`).join('')}<button type="button" class="pill ${c.id ? '' : 'on'}" data-ch="">+ Thêm mới</button></div>` : ''}
    <form id="ch" style="display:flex;flex-direction:column;gap:14px">
    <label class="f">Tên<input type="text" name="name" maxlength="40" required value="${esc(c.name)}" placeholder="Ví dụ: Bảo Hân"></label>
    <label class="f">Ngoại hình<textarea name="look" rows="3" maxlength="600" required placeholder="Ví dụ: nữ người Việt khoảng 25 tuổi, mặt trái xoan, tóc đen dài buộc thấp, da sáng, dáng nhỏ">${esc(c.look)}</textarea></label>
    <label class="f">Trang phục hay mặc<input type="text" name="outfit" maxlength="300" value="${esc(c.outfit)}" placeholder="Ví dụ: áo thun trắng, tạp dề màu be"></label>
    <div class="row" style="align-items:flex-start">${Object.entries(SLOT).map(([k, l]) => `<label class="f" style="flex:1 1 150px">${l}${c.images.includes(k) ? thumb(charPic(c, k), 72) : ''}<input type="file" name="${k}" accept="image/jpeg,image/png,image/webp" style="max-width:100%;font-weight:400"></label>`).join('')}</div>
    <p class="small" style="margin:0">Ảnh chỉ lưu trong máy này. Phần chữ tả nhân vật được gửi cho AI viết kịch bản. Chỉ dùng nhân vật AI, ảnh của bạn hoặc người đã đồng ý.</p>
    <div role="alert" style="color:var(--bad)" hidden></div>
    <div class="row"><button class="btn primary" type="submit">Lưu</button>${c.id ? '<button class="btn" type="button" id="ch-del">Xóa nhân vật</button>' : ''}</div></form>`, 620);
  const done = (r, id) => { st_.chars = r.characters; d.close(); if (!$('#ai-char')) return; st_.data.ai.character_id = id; saveStudio(); drawStChar(); };
  const fail = (m) => { const a = $('[role=alert]', d); a.textContent = m; a.hidden = false; };
  d.addEventListener('click', (e) => { const b = e.target.closest('[data-ch]'); if (b) { d.close(); charDialog(st_.chars.find((x) => x.id === Number(b.dataset.ch)) || { name: '', look: '', outfit: '', images: [] }); } });
  $('#ch', d).onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target); if (c.id) fd.append('id', c.id);
    for (const k of Object.keys(SLOT)) if (!fd.get(k)?.size) fd.delete(k);
    try {
      const res = await fetch('/api/studio/characters', { method: 'POST', headers: { 'X-AFF': '1' }, body: fd }), j = await res.json();
      if (!res.ok) throw new Error(j.error);
      done(j, j.id); toast('Đã lưu nhân vật');
    } catch (err) { fail(err.message || 'Không lưu được'); }
  };
  if (c.id) $('#ch-del', d).onclick = async () => {
    if (!confirm(`Xóa nhân vật "${c.name}" và ảnh của nhân vật này? Kịch bản đã viết không bị ảnh hưởng.`)) return;
    try { done(await api('/studio/characters/' + c.id, { method: 'DELETE' }), null); toast('Đã xóa nhân vật'); } catch (err) { fail(err.message); }
  };
}

// Chọn các kiểu để AI viết một lượt
function threeDialog() {
  const list = st_.ai.formats, first = st_.data.ai.format || list[0].id, on = new Set([first, ...list.map((x) => x.id).filter((x) => x !== first)].slice(0, 3)), have = st_.project.scripts || {};
  const d = openDialog('Viết nhiều kiểu từ một sản phẩm', `<form id="th" style="display:flex;flex-direction:column;gap:12px"><p style="margin:0;line-height:1.6">Chọn tối đa 3 kiểu. AI viết từng bản, mỗi bản dùng một lượt${st_.data.ai.provider === 'claude' ? ' và tính tiền riêng' : ''}.</p>
    ${list.map((x) => `<label class="check"><input type="checkbox" value="${x.id}" ${on.has(x.id) ? 'checked' : ''}>${esc(x.name)}${have[x.id] ? ' <span class="small">(thay bản đang có)</span>' : ''}</label>`).join('')}
    <div><button class="btn primary" type="submit">AI viết</button></div></form>`, 460);
  const form = $('#th', d), picked = () => $$('input', form).filter((x) => x.checked).map((x) => x.value);
  form.onchange = () => { const n = picked().length; $$('input', form).forEach((x) => { x.disabled = !x.checked && n >= 3; }); $('button', form).disabled = !n; };
  form.onchange();
  form.onsubmit = (e) => { e.preventDefault(); const kinds = picked(); d.close(); startScript(kinds).catch((err) => toast(err.message, true)); };
}

// Khóa API của AI viết kịch bản
const AI_INFO = {
  gemini: { name: 'Gemini', url: 'https://aistudio.google.com/apikey', hint: 'Dán khóa Gemini',
    how: 'Mở Google AI Studio, đăng nhập tài khoản Google rồi bấm tạo khóa API. Khóa chưa bật thanh toán thì dùng bậc miễn phí, có giới hạn lượt mỗi ngày. Nếu dự án của khóa đã bật thanh toán, Google có thể tính tiền.',
    note: 'Ở bậc miễn phí, Google có thể dùng nội dung gửi lên để cải thiện sản phẩm của họ, nên đừng ghi thông tin riêng vào ghi chú.' },
  claude: { name: 'Claude', url: 'https://platform.claude.com/settings/keys', hint: 'sk-ant-…',
    how: 'Tạo tài khoản Claude Console, nạp tiền rồi tạo khóa API. Đây là tài khoản trả theo lượt dùng, khác gói Claude Pro. Mỗi kịch bản ước tính tốn khoảng 3.000 đến 5.000 đồng khi gửi đủ 8 ảnh.',
    note: 'Claude có thể lưu nội dung tới 30 ngày.' },
};
function aiKeyDialog() {
  const who = st_.data.ai.provider, x = AI_INFO[who], has = st_.ai[who];
  const d = openDialog(`Khóa ${x.name} để AI viết kịch bản`, `<form id="ak" style="display:flex;flex-direction:column;gap:14px">
    <p style="margin:0;line-height:1.6">${x.how}</p>
    <p class="small" style="margin:0">Tên, giá, ghi chú, thông tin trên trang sản phẩm và tối đa 8 ảnh được gửi tới ${x.name}. ${x.note} Khóa được mã hóa và chỉ lưu trong máy này.</p>
    <div><a class="btn sm" href="${x.url}" target="_blank" rel="noopener">Mở trang tạo khóa</a></div>
    <label class="f">Khóa API<input type="password" name="key" autocomplete="new-password" required placeholder="${has ? 'Đã lưu. Dán khóa mới để thay' : x.hint}"></label>
    <div class="row"><button class="btn primary" type="submit">Lưu</button>${has ? '<button class="btn" type="button" id="ak-del">Xóa khóa</button>' : ''}</div></form>`);
  const save = async (body) => { try { st_.ai = await api('/studio/ai', { method: 'POST', body: { provider: who, ...body } }); d.close(); toast(st_.ai[who] ? 'Đã lưu khóa' : 'Đã xóa khóa'); } catch (e) { toast(e.message, true); } };
  $('#ak', d).onsubmit = (e) => { e.preventDefault(); save({ key: e.target.key.value }); };
  if (has) $('#ak-del', d).onclick = () => save({ removeKey: true });
}

// Không cần khóa: chép yêu cầu sang chatbot bất kỳ rồi dán kết quả về
async function aiFreeDialog() {
  const pid = st_.project.id, pick = { format: st_.data.ai.format, character_id: st_.data.ai.character_id };
  await flushStudio();
  const { prompt } = await api(`/studio/projects/${pid}/script-prompt`, { method: 'POST', body: { ...st_.data.ai, rate: stRate() } });
  const d = openDialog('Dùng chatbot miễn phí', `<form id="af" style="display:flex;flex-direction:column;gap:14px">
    <p style="margin:0;line-height:1.6"><b>1.</b> Chép yêu cầu rồi dán vào Claude, ChatGPT hoặc Gemini. Gửi kèm các ảnh ở mục 1 theo đúng thứ tự (tối đa 8 ảnh) để AI chấm ảnh.</p>
    <div class="row"><button type="button" class="btn primary" id="af-copy">Chép yêu cầu</button><a class="btn sm" href="https://claude.ai/new" target="_blank" rel="noopener">Claude</a><a class="btn sm" href="https://chatgpt.com/" target="_blank" rel="noopener">ChatGPT</a><a class="btn sm" href="https://gemini.google.com/app" target="_blank" rel="noopener">Gemini</a></div>
    <label class="f"><span><b>2.</b> Chép câu trả lời của chatbot và dán vào đây</span><textarea name="text" rows="8" required></textarea></label>
    <div><button class="btn primary" type="submit">Lấy kịch bản</button></div></form>`, 620);
  $('#af-copy', d).onclick = () => copyText(prompt);
  $('#af', d).onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api(`/studio/projects/${pid}/script-paste`, { method: 'POST', body: { ...pick, text: e.target.text.value } });
      d.close(); if (st_.project?.id === pid && $('#st-plan')) { gotScript(r); toast('Đã có kịch bản'); }
    } catch (err) { toast(err.message, true); }
  };
}

function itemSeconds(it) { const f = stFile(it.file_id); return !f ? 0 : f.kind === 'image' ? Number(it.seconds) || 0 : Math.max(0, (Number(it.end) || 0) - (Number(it.start) || 0)); }

function drawStVideo() {
  const d = st_.data;
  $$('[data-stmode]').forEach((b) => b.classList.toggle('on', b.dataset.stmode === st_.mode));
  if (st_.mode === 'ai') {
    const name = st_.project.name;
    $('#st-video').innerHTML = `<ol style="margin:0;padding-left:20px;line-height:1.7;display:flex;flex-direction:column;gap:14px">
      <li><b>Chuẩn bị:</b> bấm "Lưu" dưới ảnh sản phẩm đẹp nhất ở mục 1. Lời thoại lấy ở mục 4.
        <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">${copyRow('Tên', name)}${d.script.trim() ? copyRow('Lời thoại', d.script.trim()) : '<span class="small">Chưa có lời thoại, để AI viết ở mục 2 hoặc tự viết ở mục 4.</span>'}${(st_.project.script?.scenes || []).map((x, i) => (x.prompt ? copyRow('Prompt ' + (i + 1), scenePrompt(st_.project.script, x)) : '')).join('')}</div></li>
      <li><b>Mở AIdancing</b> và chọn model:
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-top:8px">${AID.map(([id, n, t]) => `<a class="mode" style="display:block;text-decoration:none;color:inherit" href="https://aidancing.net/create/general?id=${id}" target="_blank" rel="noopener"><b>${n}</b><br><span class="small">${t}</span></a>`).join('')}</div></li>
      <li><b>Tải video đã tạo về máy</b>, rồi đưa vào đây để ghép:<div style="margin-top:8px"><button class="btn primary" data-up="clip" data-ai="1">Đưa video AI vào</button></div></li></ol>
      <p class="small" style="margin:0">AIdancing chưa có khóa API tự đăng ký nên bước tạo làm trên web của họ và tốn credit của bạn. Video có phần AI sẽ được đánh dấu sẵn "nội dung AI" khi đưa vào hàng chờ.</p>`;
    return;
  }
  const total = d.items.reduce((s, x) => s + itemSeconds(x), 0), clips = stFiles('clip'), music = stFiles('music');
  $('#st-video').innerHTML = `
    <div class="row"><button class="btn primary" data-up="clip">Thêm clip</button><span class="small">Clip quay thật hoặc clip AI. Thứ tự dưới đây là thứ tự trong video.</span></div>
    ${clips.length ? `<div class="row">${clips.map((f) => `<span class="tag gray" style="display:inline-flex;align-items:center;gap:8px">${esc(f.name.slice(0, 30))}${f.ai ? ' · AI' : ''} · ${sec(f.duration)}<button class="btn sm" style="height:28px" data-addfile="${f.id}">Thêm</button><button class="btn sm" style="height:28px" data-delf="${f.id}" aria-label="Xóa clip ${esc(f.name)}">Xóa</button></span>`).join('')}</div>` : ''}
    ${d.items.length ? `<div class="tablewrap"><table class="t" style="min-width:640px"><thead><tr><th scope="col">Đoạn</th><th scope="col">Thời lượng</th><th scope="col"><span class="sr">Thao tác</span></th></tr></thead><tbody>${d.items.map((it, i) => {
      const f = stFile(it.file_id); if (!f) return '';
      return `<tr><th scope="row"><div class="acc"><span class="small">${i + 1}</span>${f.kind === 'image' ? thumb(fileUrl(f.id), 48) : `<video src="${fileUrl(f.id)}#t=${Number(it.start) + 0.1}" width="36" height="64" muted preload="metadata" style="border-radius:6px;object-fit:cover;background:var(--track)"></video>`}<span style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc(f.name)}</span></div></th>
        <td><div class="row" style="gap:6px;flex-wrap:nowrap">${f.kind === 'image' ? `<input type="text" inputmode="decimal" data-it="${i}" data-f="seconds" value="${it.seconds}" aria-label="Số giây hiện ảnh" style="width:72px"> giây`
          : `từ <input type="text" inputmode="decimal" data-it="${i}" data-f="start" value="${it.start}" aria-label="Giây bắt đầu" style="width:72px"> đến <input type="text" inputmode="decimal" data-it="${i}" data-f="end" value="${it.end}" aria-label="Giây kết thúc" style="width:72px"><span class="small">/ ${sec(f.duration)}</span>`}</div></td>
        <td><div class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end"><button class="btn sm" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Đưa lên">↑</button><button class="btn sm" data-mv="${i}" data-d="1" ${i < d.items.length - 1 ? '' : 'disabled'} aria-label="Đưa xuống">↓</button><button class="btn sm" data-rm="${i}">Bỏ</button></div></td></tr>`;
    }).join('')}</tbody></table></div>` : '<div class="empty small">Chưa có đoạn nào. Thêm clip hoặc bấm vào ảnh ở mục 1.</div>'}
    <div class="row"><b id="st-total">Tổng: ${sec(total)}</b></div>
    <div class="row" style="align-items:flex-end;gap:16px">
      <label class="f">Khung hình<select id="st-fit"><option value="cover" ${d.fit === 'cover' ? 'selected' : ''}>Lấp đầy khung (cắt viền)</option><option value="blur" ${d.fit === 'blur' ? 'selected' : ''}>Giữ đủ hình, nền mờ</option></select></label>
      <label class="f">Tiếng gốc của clip<select id="st-cv">${[['', 'Tự động (nhỏ khi có lồng tiếng)'], ['0', 'Tắt'], ['0.2', 'Nhỏ'], ['0.5', 'Vừa'], ['1', 'Giữ nguyên']].map(([v, l]) => `<option value="${v}" ${String(d.clip_volume ?? '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Nhạc nền<select id="st-music"><option value="">Không có</option>${music.map((f) => `<option value="${f.id}" ${d.music_id === f.id ? 'selected' : ''}>${esc(f.name.slice(0, 40))}</option>`).join('')}</select></label>
      <label class="f">Âm lượng nhạc<select id="st-mv">${[['0.08', 'Rất nhỏ'], ['0.15', 'Nhỏ'], ['0.35', 'Vừa'], ['0.8', 'Lớn']].map(([v, l]) => `<option value="${v}" ${String(d.music_volume) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn" data-up="music">Tải nhạc lên</button></div>
    <p class="small" style="margin:0">Chỉ dùng nhạc và video bạn có quyền sử dụng cho mục đích bán hàng.</p>`;
}

function drawStVoice() {
  const d = st_.data, v = st_.vclip, list = stFiles('voice');
  $('#st-voice').innerHTML = `<div style="display:flex;flex-direction:column;gap:14px"><div class="row" style="align-items:flex-end">
      <label class="f" style="min-width:200px">Giọng Vclip<select id="st-vv">${v.voices.length ? v.voices.map((x) => `<option value="${esc(x.id)}" ${d.vclip_voice === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') : '<option value="">Chưa có giọng</option>'}</select></label>
      <label class="f">Tốc độ<select id="st-speed">${[0.8, 0.9, 1, 1.1, 1.2, 1.3].map((x) => `<option value="${x}" ${Number(d.speed) === x ? 'selected' : ''}>${String(x).replace('.', ',')}×</option>`).join('')}</select></label>
      <button class="btn primary" id="st-tts">Tạo giọng đọc</button><button class="btn" data-up="voice">Tải file giọng lên</button></div>
    ${v.hasKey && v.voices.length ? '' : '<div class="note">Muốn tạo giọng ngay trong app, bấm "Khóa và giọng Vclip" để dán khóa API và mã giọng. Chưa có thì vẫn tải được file giọng làm sẵn lên.</div>'}
    ${list.map((f) => `<div class="row"><label class="check"><input type="radio" name="st-vsel" value="${f.id}" ${d.voice_id === f.id ? 'checked' : ''}>${esc(f.name.slice(0, 50))} · ${sec(f.duration)}</label><audio controls preload="metadata" src="${fileUrl(f.id)}" style="height:36px"></audio><button class="btn sm" data-delf="${f.id}">Xóa</button></div>`).join('')}
    ${list.length ? `<label class="check"><input type="radio" name="st-vsel" value="" ${d.voice_id ? '' : 'checked'}>Không lồng tiếng</label>` : ''}</div>`;
  drawStCount();
}
// Số ký tự đọc được mỗi giây của giọng đang chọn; chưa tạo lần nào thì dùng mức trung bình
const stRate = () => (st_.vclip.rates?.[st_.data.vclip_voice] || 21) * (Number(st_.data.speed) || 1);
function drawStCount() {
  const n = st_.data.script.trim().length;
  $('#st-count').textContent = n ? `${nf.format(n)} ký tự · tối đa ${nf.format(n)} credit Vclip · đọc khoảng ${Math.round(n / stRate())} giây` : 'Vclip tính 1 credit cho mỗi ký tự.';
}

function drawStOut() {
  const out = stFiles('output').reverse();
  $('#st-out').innerHTML = `<div style="display:flex;flex-direction:column;gap:16px"><div class="row"><button class="btn primary" id="st-render" ${st_.busy ? 'disabled' : ''}>Xuất video ${stSize().join('×')}</button></div>
    ${out.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px">${out.map((f) => `<div style="display:flex;flex-direction:column;gap:8px"><video controls preload="metadata" playsinline src="${fileUrl(f.id)}" style="width:100%;aspect-ratio:${f.width && f.height ? f.width + '/' + f.height : '9/16'};border-radius:12px;background:var(--track)"></video>
      <span class="small">${fmtTime(f.created_at)} · ${f.width}×${f.height} · ${sec(f.duration)} · ${fmtSize(f.size)}${f.ai ? ' · có AI' : ''}</span>
      <div class="row" style="gap:6px"><button class="btn sm primary" data-toq="${f.id}">Đưa vào hàng chờ</button><a class="btn sm" href="${fileUrl(f.id)}?download=1" download>Lưu</a><button class="btn sm" data-delf="${f.id}">Xóa</button></div></div>`).join('')}</div>` : ''}</div>`;
}

// ---------- Lưu tự động ----------
function saveStudio(extra) {
  st_.pending = { ...(st_.pending || {}), id: st_.project.id, ...extra, data: st_.data };
  clearTimeout(st_.save); st_.save = setTimeout(() => flushStudio().catch((e) => toast(e.message, true)), 500);
}
async function flushStudio() {
  clearTimeout(st_.save);
  const b = st_.pending; if (!b) return;
  st_.pending = null;
  const { id, ...body } = b;
  await api('/studio/projects/' + id, { method: 'PUT', body });
}

function setFiles(files) {
  st_.files = files;
  const has = (id) => files.some((f) => f.id === id), d = st_.data;
  const before = JSON.stringify(d);
  d.items = d.items.filter((x) => has(x.file_id));
  if (!has(d.voice_id)) d.voice_id = null;
  if (!has(d.music_id)) d.music_id = null;
  if (JSON.stringify(d) !== before) saveStudio();
}
function addItem(f) {
  st_.data.items.push(f.kind === 'image' ? { file_id: f.id, seconds: 3 } : { file_id: f.id, start: 0, end: Math.floor(f.duration * 10) / 10 });
}

async function uploadStudio(kind, list, ai) {
  const id = st_.project.id, fd = new FormData();
  for (const f of list) fd.append('files', f, f.name || 'anh.png');
  toast('Đang tải lên…');
  try {
    const res = await fetch(`/api/studio/projects/${id}/files?kind=${kind}${ai ? '&ai=1' : ''}`, { method: 'POST', headers: { 'X-AFF': '1' }, body: fd });
    const j = await res.json(); if (!res.ok) throw new Error(j.error);
    if (st_.project?.id !== id || !$('#st-images')) return;
    st_.files = j.files;
    if (kind === 'clip') { j.ids.forEach((x) => addItem(stFile(x))); st_.mode = 'edit'; }
    if (kind === 'music') st_.data.music_id = j.ids[0];
    if (kind === 'voice') st_.data.voice_id = j.ids[0];
    saveStudio(); drawStudio(); toast('Đã thêm');
  } catch (e) { toast(e.message || 'Tải lên thất bại', true); }
}
function pickFiles(kind, ai) {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = kind === 'image' || kind === 'clip';
  i.accept = { image: 'image/jpeg,image/png,image/webp', clip: 'video/mp4,video/quicktime,video/webm' }[kind] || 'audio/mpeg,audio/wav,audio/mp4,audio/x-m4a';
  i.onchange = () => i.files.length && uploadStudio(kind, i.files, ai);
  i.click();
}

// ---------- Lấy ảnh từ link ----------
async function grabImages() {
  const link = $('#st-link').value.trim();
  if (!link) return toast('Hãy dán link sản phẩm trước', true);
  try { await flushStudio(); } catch (e) { return toast(e.message, true); }
  const url = link.match(/https:\/\/[^\s"'<>]+/)?.[0];
  if (!window.affDesktop?.grabOpen) {
    window.open(url, '_blank', 'noopener');
    return toast('Lấy ảnh tự động chỉ có trong ứng dụng Windows. Hãy lưu ảnh từ trang vừa mở rồi kéo thả vào đây.');
  }
  if (!(await window.affDesktop.grabOpen(url))) return toast('Không mở được link này', true);
  const pid = st_.project.id;
  const d = openDialog('Lấy ảnh từ trang sản phẩm', `<p style="margin:0;line-height:1.6">Trang sản phẩm đang mở trong cửa sổ riêng. Nếu trang hỏi xác minh hoặc đăng nhập, bạn tự làm trong cửa sổ đó. Khi thấy ảnh sản phẩm thì bấm nút dưới.</p>
    <div class="row"><button type="button" class="btn primary" id="gr-read">Đọc ảnh trên trang</button><button type="button" class="btn" id="gr-show">Hiện lại cửa sổ</button></div><div id="gr-list"></div>`, 760);
  d.addEventListener('close', () => window.affDesktop.grabClose());
  $('#gr-show', d).onclick = () => window.affDesktop.grabOpen(url);
  $('#gr-read', d).onclick = async () => {
    const r = await window.affDesktop.grabRead();
    if (!r || !r.images.length) { $('#gr-list', d).innerHTML = '<div class="note">Chưa thấy ảnh sản phẩm. Hãy chờ trang tải xong, bấm qua vài ảnh rồi đọc lại.</div>'; return; }
    const chosen = new Set();
    $('#gr-list', d).innerHTML = `<div style="display:flex;flex-direction:column;gap:12px">${r.title ? `<label class="check"><input type="checkbox" id="gr-name" checked>Dùng tên: ${esc(r.title)}</label>` : ''}
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px">${r.images.map((u, i) => `<button type="button" data-gi="${i}" aria-pressed="false" aria-label="Ảnh ${i + 1}" style="padding:0;border:3px solid transparent;border-radius:10px;overflow:hidden;cursor:pointer;aspect-ratio:1;background:var(--track)"><img src="${esc(u)}" alt="" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;display:block"></button>`).join('')}</div>
      <button type="button" class="btn primary" id="gr-save" disabled>Chọn ảnh ở trên</button></div>`;
    $('#gr-list', d).onclick = async (e) => {
      const b = e.target.closest('[data-gi]');
      if (b) {
        const i = Number(b.dataset.gi); chosen.has(i) ? chosen.delete(i) : chosen.add(i);
        b.setAttribute('aria-pressed', chosen.has(i)); b.style.borderColor = chosen.has(i) ? 'var(--accent)' : 'transparent';
        const s = $('#gr-save', d); s.disabled = !chosen.size; s.textContent = chosen.size ? `Lấy ${chosen.size} ảnh` : 'Chọn ảnh ở trên';
      }
      const s = e.target.closest('#gr-save'); if (!s) return;
      s.disabled = true; s.textContent = 'Đang tải…';
      try {
        const x = await api(`/studio/projects/${pid}/images-from-urls`, { method: 'POST', body: { urls: [...chosen].map((i) => r.images[i]) } });
        const useName = $('#gr-name', d)?.checked;
        d.close();
        if (st_.project?.id !== pid || !$('#st-images')) return;
        setFiles(x.files);
        if (useName) { st_.project.name = r.title; $('#st-name').value = r.title; $('#st-title').textContent = r.title; saveStudio({ name: r.title }); }
        drawStudio(); toast(x.failed ? `Đã lấy ảnh, ${x.failed} ảnh không tải được` : 'Đã lấy ảnh sản phẩm');
      } catch (err) { toast(err.message, true); s.disabled = false; s.textContent = `Lấy ${chosen.size} ảnh`; }
    };
  };
}

// Nhận kịch bản mới: điền sẵn các ô còn trống
function gotScript({ script: s, scripts }) {
  st_.project.script = s; st_.project.scripts = scripts;
  const d = st_.data, extra = {};
  if (!d.ai.notes.trim() && s.facts?.length) { d.ai.notes = s.facts.join('. '); $('#ai-notes').value = d.ai.notes; }
  if (!st_.project.price && s.price) { st_.project.price = s.price; $('#st-price').value = s.price; extra.price = s.price; }
  saveStudio(extra); drawStImages(); drawStPlan();
}

async function startScript(formats) {
  const d = st_.data;
  if (!st_.ai[d.ai.provider]) return aiKeyDialog();
  await flushStudio();
  followJob((await api(`/studio/projects/${st_.project.id}/script`, { method: 'POST', body: { ...d.ai, rate: stRate(), formats } })).job);
}

// AI sửa lời thoại ở mục 4
async function startRewrite() {
  const d = st_.data, n = d.script.trim().length, cut = d.items.reduce((s, x) => s + itemSeconds(x), 0);
  if (!n) return toast('Chưa có lời thoại để sửa. Hãy để AI viết kịch bản ở mục 2 hoặc tự gõ vài câu.', true);
  if (d.rw_len === 'video' && !cut) return toast('Mục 3 chưa có đoạn nào để tính độ dài video', true);
  if (!st_.ai[d.ai.provider]) return aiKeyDialog();
  const seconds = d.rw_len === 'video' ? cut : Number(d.rw_len);
  const chars = { longer: n * 1.6, shorter: n * 0.65, same: n }[d.rw_len] || seconds * stRate() * 0.95; // chừa chút để không đọc lố
  await flushStudio();
  followJob((await api(`/studio/projects/${st_.project.id}/rewrite`, { method: 'POST', body: { provider: d.ai.provider, text: d.script, wish: d.rw_wish, notes: d.ai.notes, page: d.ai.page, chars } })).job);
}
function setScript(text) {
  const d = st_.data;
  d.script_prev = d.script; d.script = text; $('#st-script').value = text; $('#rw-undo').hidden = !d.script_prev;
  saveStudio(); drawStCount(); drawStVideo();
}
const oldVoice = () => (st_.data.voice_id ? ' Giọng đọc đang chọn là của lời cũ, hãy tạo lại.' : '');

// ---------- AI tự làm từ link: mở trang, đọc thông tin và ảnh, rồi giao cho AI ----------
async function autoFromLink() {
  const d = st_.data, pid = st_.project.id, url = $('#st-link').value.match(/https:\/\/[^\s"'<>]+/)?.[0];
  if (!url) return toast('Hãy dán link sản phẩm trước', true);
  if (st_.busy) return toast('Đang có việc khác chạy, hãy chờ xong', true);
  if (!window.affDesktop?.grabOpen) return toast('Tính năng này chỉ có trong ứng dụng Windows', true);
  if (!st_.ai[d.ai.provider]) { toast('Dán khóa AI một lần, lưu xong bấm lại "AI tự làm từ link"'); return aiKeyDialog(); }
  if (st_.project.script && !confirm(`AI sẽ xem lại sản phẩm và thay kịch bản đang có${d.ai.provider === 'claude' ? ', tính tiền thêm một lượt' : ''}. Tiếp tục?`)) return;
  await flushStudio();
  if (!(await window.affDesktop.grabOpen(url))) return toast('Không mở được link này', true);
  const dlg = openDialog('AI đang xem sản phẩm', `<p id="au-msg" role="status" style="margin:0;line-height:1.6">Đang mở trang sản phẩm…</p>
    <p class="small" style="margin:0">Nếu trang hỏi đăng nhập hoặc xác minh, bạn tự làm trong cửa sổ đó. Đăng nhập một lần, app nhớ cho lần sau. Xong thì app tự làm tiếp.</p>
    <div class="row"><button type="button" class="btn" id="au-show">Hiện cửa sổ sản phẩm</button></div>`);
  let stop = false;
  dlg.addEventListener('close', () => { stop = true; window.affDesktop.grabClose(); });
  $('#au-show', dlg).onclick = () => window.affDesktop.grabOpen(url);
  const say = (m) => { const x = $('#au-msg', dlg); if (x) x.textContent = m; };
  let page = null, seen = -1;
  for (const end = Date.now() + 5 * 60e3; Date.now() < end && !stop;) {
    await new Promise((r) => setTimeout(r, 1500));
    if (stop) return;
    const x = await window.affDesktop.grabRead();
    if (x && !x.blocked && x.title && x.own && x.own === seen) { // số ảnh đã ổn định, tức là trang tải xong
      say('Đang đọc chi tiết sản phẩm…');
      page = (await window.affDesktop.grabRead(true)) || x;
      if (page.blocked) { page = null; seen = -1; continue; }
      break;
    }
    seen = x?.own ?? -1;
    say(x?.blocked ? 'Trang đang hỏi đăng nhập hoặc xác minh. Bạn làm giúp trong cửa sổ sản phẩm nhé.' : 'Đang chờ trang sản phẩm tải xong…');
  }
  if (stop) return;
  if (!page) { dlg.close(); return toast('Chưa đọc được trang sản phẩm. Hãy dùng "Chọn ảnh từ link".', true); }
  try {
    d.ai.page = page.text;
    const extra = {};
    if (st_.project.name === 'Sản phẩm mới') { st_.project.name = extra.name = page.title; }
    if (!stFiles('image').length) {
      say('Đang lấy ảnh sản phẩm…');
      const x = await api(`/studio/projects/${pid}/images-from-urls`, { method: 'POST', body: { urls: page.images.slice(0, Math.min(8, page.own)) } }).catch((e) => { toast(e.message, true); return null; });
      if (stop || st_.project?.id !== pid || !$('#st-images')) return;
      if (x) setFiles(x.files);
    }
    if (st_.project?.id !== pid || !$('#st-images')) return dlg.close();
    if (extra.name) { $('#st-name').value = extra.name; $('#st-title').textContent = extra.name; }
    saveStudio(extra); drawStudio();
    await startScript();
    dlg.close(); $('#st-aijob').scrollIntoView({ block: 'center' });
  } catch (e) { dlg.close(); toast(e.message, true); }
}

// ---------- Khóa và giọng Vclip ----------
function vclipDialog() {
  const v = st_.vclip;
  const row = (x = { id: '', name: '' }) => `<div class="row" data-vrow style="flex-wrap:nowrap"><input type="text" data-k="name" value="${esc(x.name)}" placeholder="Tên gợi nhớ" aria-label="Tên giọng" style="flex:1"><input type="text" data-k="id" value="${esc(x.id)}" placeholder="Mã giọng (Voice ID)" aria-label="Mã giọng" style="flex:2"><button type="button" class="btn sm" data-vdel>Bỏ</button></div>`;
  const d = openDialog('Khóa và giọng Vclip', `<form id="vk" style="display:flex;flex-direction:column;gap:14px">
    <p style="margin:0;line-height:1.6">Đăng nhập Vclip, tạo khóa trong mục API, rồi chép mã của giọng bạn thích. Khóa được mã hóa và chỉ lưu trong máy này.</p>
    <div><a class="btn sm" href="https://tts.vclip.io/docs/api-keys" target="_blank" rel="noopener">Mở trang khóa API của Vclip</a></div>
    <label class="f">Khóa API<input type="password" name="key" autocomplete="new-password" placeholder="${v.hasKey ? 'Đã lưu – để trống = giữ nguyên' : 'Dán khóa vào đây'}"></label>
    <div style="font-size:13px;font-weight:600">Giọng hay dùng</div><div id="vk-list" style="display:flex;flex-direction:column;gap:8px">${(v.voices.length ? v.voices : [undefined]).map((x) => row(x)).join('')}</div>
    <div><button type="button" class="btn sm" id="vk-add">Thêm giọng</button></div>
    <div class="row"><button class="btn primary" type="submit">Lưu</button>${v.hasKey ? '<button class="btn" type="button" id="vk-del">Xóa khóa</button>' : ''}</div></form>`);
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-vdel]')) e.target.closest('[data-vrow]').remove();
    if (e.target.closest('#vk-add')) $('#vk-list', d).insertAdjacentHTML('beforeend', row());
    if (e.target.closest('#vk-del')) save({ removeKey: true });
  });
  async function save(extra) {
    const voices = $$('[data-vrow]', d).map((x) => ({ name: $('[data-k=name]', x).value, id: $('[data-k=id]', x).value }));
    try {
      st_.vclip = await api('/studio/vclip', { method: 'POST', body: { voices, ...extra } });
      d.close(); toast('Đã lưu'); if ($('#st-voice')) { pickVoice(); drawStVoice(); }
    } catch (err) { toast(err.message, true); }
  }
  $('#vk', d).onsubmit = (e) => { e.preventDefault(); save({ key: e.target.key.value }); };
}
function pickVoice() { const v = st_.vclip.voices; if (!v.some((x) => x.id === st_.data.vclip_voice)) st_.data.vclip_voice = v[0]?.id || ''; }

// ---------- Chữ trên video: vẽ bằng canvas để đủ dấu tiếng Việt và biểu tượng ----------
function splitCaptions(text) {
  const out = [];
  for (const s of text.split(/(?<=[.!?…,;:])\s+|\n+/)) {
    const w = s.trim().split(/\s+/).filter(Boolean), parts = Math.ceil(w.length / 7);
    for (let i = 0; i < parts; i++) out.push(w.slice(Math.round((i * w.length) / parts), Math.round(((i + 1) * w.length) / parts)).join(' '));
  }
  return out.map((x) => x.replace(/[,;:.]+$/, '')).filter(Boolean);
}
async function textPng(text, size, box, maxWidth, k) {
  const font = `700 ${size}px "Be Vietnam Pro","Segoe UI",sans-serif`;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  x.font = font;
  const lines = []; let cur = '';
  for (const w of text.split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (cur && x.measureText(t).width > maxWidth) { lines.push(cur); cur = w; } else cur = t; }
  lines.push(cur);
  const lh = Math.round(size * 1.35), pad = Math.round(28 * k);
  const width = Math.ceil(Math.max(...lines.map((l) => x.measureText(l).width)) + pad * 2 + 20 * k);
  c.width = width; c.height = lines.length * lh + pad * 2;
  x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  // Màu chữ in vào video, không theo chủ đề của app
  if (box) { x.fillStyle = 'rgba(255,214,10,.95)'; x.beginPath(); x.roundRect(0, 0, c.width, c.height, 28 * k); x.fill(); }
  lines.forEach((l, i) => {
    const y = pad + lh * (i + 0.5);
    if (!box) { x.strokeStyle = 'rgba(0,0,0,.85)'; x.lineWidth = size * 0.22; x.strokeText(l, width / 2, y, maxWidth * 1.15); }
    x.fillStyle = box ? 'rgb(17,17,17)' : 'rgb(255,255,255)'; x.fillText(l, width / 2, y, maxWidth * 1.15);
  });
  return { blob: await new Promise((r) => c.toBlob(r, 'image/png')), height: c.height };
}

// Ảnh bìa: nền là chính ảnh đó làm mờ, ảnh sản phẩm để nguyên không cắt, chữ lớn phía trên (khổ dọc) hoặc bên trái (khổ ngang)
async function coverCanvas(W, H) {
  const { file_id, title } = st_.data.cover, img = new Image();
  img.src = fileUrl(file_id);
  await img.decode();
  try { await document.fonts.load('700 60px "Be Vietnam Pro"', 'ảẫếộ'); } catch {}
  const c = document.createElement('canvas'), x = c.getContext('2d'), text = title.trim(), wide = W > H, k = Math.min(W, H) / 1080;
  c.width = W; c.height = H;
  const s = Math.max(W / img.width, H / img.height) * 1.15;
  x.filter = `blur(${36 * k}px) brightness(.62)`; x.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s); x.filter = 'none';
  const area = !text ? [W * 0.05, H * 0.08, W * 0.9, H * 0.84] : wide ? [W * 0.5, H * 0.08, W * 0.46, H * 0.84] : [W * 0.05, H * 0.36, W * 0.9, H * 0.5];
  const f = Math.min(area[2] / img.width, area[3] / img.height), w = img.width * f, h = img.height * f, px = area[0] + (area[2] - w) / 2, py = text && !wide ? area[1] : area[1] + (area[3] - h) / 2;
  x.save(); x.beginPath(); x.roundRect(px, py, w, h, 36 * k); x.clip(); x.drawImage(img, px, py, w, h); x.restore();
  if (text) {
    const box = wide ? [W * 0.04, H * 0.1, W * 0.43, H * 0.8] : [W * 0.06, H * 0.13, W * 0.88, H * 0.21];
    let size = 150 * k, lines;
    for (; ; size *= 0.93) { // thu chữ tới khi vừa ô
      x.font = `700 ${size}px "Be Vietnam Pro","Segoe UI",sans-serif`; lines = [];
      let cur = '';
      for (const q of text.split(/\s+/)) { const t = cur ? cur + ' ' + q : q; if (cur && x.measureText(t).width > box[2]) { lines.push(cur); cur = q; } else cur = t; }
      lines.push(cur);
      if ((lines.length * size * 1.25 <= box[3] && lines.every((l) => x.measureText(l).width <= box[2])) || size < 30 * k) break;
    }
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = size * 0.2;
    lines.forEach((l, i) => { // màu in vào ảnh, không theo chủ đề của app
      const y = box[1] + box[3] / 2 + (i - (lines.length - 1) / 2) * size * 1.25;
      x.strokeStyle = 'rgba(0,0,0,.9)'; x.strokeText(l, box[0] + box[2] / 2, y, box[2]); x.fillStyle = 'rgb(255,214,10)'; x.fillText(l, box[0] + box[2] / 2, y, box[2]);
    });
  }
  return c;
}
const coverBlob = async () => { const c = await coverCanvas(...stSize()); return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92)); };
function drawStCover() {
  const d = st_.data, list = stFiles('image'), v = d.cover;
  if (v.file_id && !stFile(v.file_id)) d.cover = { file_id: null, title: v.title, reason: '' };
  $('#st-cover').innerHTML = `<div class="row" style="align-items:flex-start;gap:16px"><div id="cv-view" style="flex:none"></div>
    <div style="display:flex;flex-direction:column;gap:12px;flex:1 1 280px"><div class="row" style="align-items:flex-end">
      <label class="f">Ảnh bìa<select id="cv-file">${opts([['', 'Không dùng'], ...list.map((f, i) => [f.id, `Ảnh ${i + 1}`])], d.cover.file_id || '')}</select></label>
      <label class="f" style="flex:1 1 200px">Chữ trên bìa<input type="text" id="cv-title" maxlength="60" value="${esc(d.cover.title)}" placeholder="Có thể để trống"></label></div>
      <div class="row"><button class="btn" id="cv-ai" ${st_.busy ? 'disabled' : ''}>AI chọn ảnh bìa</button>${d.cover.file_id ? '<button class="btn" id="cv-save">Lưu ảnh bìa</button>' : ''}</div>
      <span class="small">${d.cover.reason ? `AI chọn vì: ${esc(d.cover.reason)}. ` : ''}Ảnh bìa hiện nửa giây đầu video, nên khi đăng chọn khung hình đầu tiên làm bìa.</span></div></div>`;
  drawCoverView();
}
let coverTurn = 0;
async function drawCoverView() {
  const turn = ++coverTurn;
  const id = st_.data.cover.file_id, box = $('#cv-view');
  if (!id) { box.innerHTML = ''; return; }
  const [w, h] = stSize(), z = 640 / Math.max(w, h);
  try {
    const c = await coverCanvas(Math.round(w * z), Math.round(h * z));
    c.style.cssText = `height:${w > h ? 135 : 240}px;border-radius:12px;display:block`; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Xem trước ảnh bìa');
    if ($('#cv-view') === box && turn === coverTurn) box.replaceChildren(c);
  } catch { box.innerHTML = '<span class="small">Không mở được ảnh này</span>'; }
}
async function startCover() {
  const d = st_.data;
  if (!stFiles('image').length) return toast('Chưa có ảnh sản phẩm nào ở mục 1', true);
  if (!st_.ai[d.ai.provider]) return aiKeyDialog();
  await flushStudio();
  followJob((await api(`/studio/projects/${st_.project.id}/cover`, { method: 'POST', body: { provider: d.ai.provider, text: d.script, notes: d.ai.notes, ratio: d.ratio } })).job);
}

async function exportStudio() {
  const d = st_.data, pid = st_.project.id;
  if (!d.items.length) return toast('Hãy thêm ít nhất một clip hoặc ảnh', true);
  const v0 = d.voice_id && stFile(d.voice_id), miss = v0 ? v0.duration - d.items.reduce((s, x) => s + itemSeconds(x), 0) : 0;
  if (miss > 1 && !confirm(`Giọng đọc dài hơn hình ${sec(miss)}, nên hình cuối sẽ đứng yên trong đoạn đó. Vẫn xuất? Bấm Hủy để thêm clip hoặc ảnh.`)) return;
  const btn = $('#st-render'); btn.disabled = true;
  try {
    await flushStudio();
    try { await document.fonts.load('700 60px "Be Vietnam Pro"', 'ảẫếộ'); } catch {}
    const cut = d.items.reduce((s, x) => s + itemSeconds(x), 0), voice = d.voice_id ? stFile(d.voice_id) : null;
    const overlays = [], fd = new FormData(), [W, H] = stSize(), k = Math.min(W, H) / 1080, wide = W > H, textW = wide ? W * 0.72 : W * 0.8;
    if (d.heading.trim()) { const t = await textPng(d.heading.trim(), 76 * k, true, textW, k); overlays.push({ y: (wide ? 80 : 300) * k, from: 0, to: 3 }); fd.append('files', t.blob, 'h.png'); }
    if (d.caption && d.script.trim()) {
      const caps = splitCaptions(d.script), len = caps.reduce((s, c) => s + c.length + 4, 0), dur = voice ? voice.duration : cut;
      if (caps.length > 110) throw new Error('Lời thoại quá dài để làm phụ đề, hãy rút ngắn hoặc tắt phụ đề');
      let t = 0;
      for (const c of caps) {
        const s = ((c.length + 4) / len) * dur, img = await textPng(c, 58 * k, false, textW, k);
        overlays.push({ y: (wide ? 1020 : 1380) * k - img.height, from: t, to: t + s - 0.01 }); fd.append('files', img.blob, 'c.png'); t += s;
      }
    }
    if (d.cover.file_id) { overlays.push({ y: 0, from: 0, to: 0.5 }); fd.append('files', await coverBlob(), 'b.jpg'); } // nằm trên cùng, thành khung hình đầu tiên
    fd.append('spec', JSON.stringify({ ratio: d.ratio, res: d.res, fps: d.fps, items: d.items, fit: d.fit, clip_volume: d.clip_volume, music_id: d.music_id, music_volume: d.music_volume, voice_id: d.voice_id, overlays }));
    const res = await fetch(`/api/studio/projects/${pid}/render`, { method: 'POST', headers: { 'X-AFF': '1' }, body: fd });
    const j = await res.json(); if (!res.ok) throw new Error(j.error);
    followJob(j.job);
  } catch (e) { toast(e.message, true); btn.disabled = false; }
}

// ---------- Theo dõi việc đang chạy ----------
function followJob(job) {
  clearTimeout(st_.timer);
  if (!$('#st-job')) return;
  const box = $({ script: '#st-aijob', voice: '#st-vjob', rewrite: '#st-vjob' }[job?.type] || '#st-job');
  $('#st-job').innerHTML = $('#st-aijob').innerHTML = $('#st-vjob').innerHTML = '';
  st_.busy = job?.state === 'running';
  for (const id of ['#st-render', '#st-tts', '#ai-write', '#ai-three', '#rw-go', '#cv-ai']) { const b = $(id); if (b) b.disabled = st_.busy; }
  if (!st_.busy) { box.innerHTML = job?.state === 'failed' ? `<div class="note" style="color:var(--bad)">${esc(job.error)}</div>` : ''; return; }
  const pct = Math.round(job.progress * 100);
  box.innerHTML = `<div class="row"><b>${{ voice: `Đang tạo giọng đọc… ${pct}%`, script: `AI đang xem ảnh và viết kịch bản${job.step?.[1] > 1 ? ` ${job.step[0]}/${job.step[1]}` : ''}, thường mất khoảng một phút${job.step?.[1] > 1 ? ' mỗi bản' : ''}…`, rewrite: 'AI đang sửa lời thoại…', cover: 'AI đang xem ảnh để chọn bìa…' }[job.type] || `Đang xuất video… ${pct}%`}</b><button class="btn sm" id="st-cancel">Hủy</button></div>${['script', 'rewrite', 'cover'].includes(job.type) ? '' : `<div class="hbar"><div style="width:${pct}%"></div></div>`}`;
  const pid = st_.project.id;
  st_.timer = setTimeout(async () => {
    try {
      const { job: j } = await api(`/studio/projects/${pid}/job`);
      if (st_.project?.id !== pid || !$('#st-job')) return;
      if (j?.state === 'done') {
        const r = await api('/studio/projects/' + pid);
        setFiles(r.files);
        if (j.type === 'voice') { st_.data.voice_id = j.file_id; st_.vclip = await api('/studio/vclip'); saveStudio(); drawStVoice(); toast('Đã có giọng đọc, bấm nghe thử'); }
        else if (j.type === 'script') { gotScript(r.project); toast('AI đã xem sản phẩm, chấm ảnh và viết kịch bản'); }
        else if (j.type === 'rewrite') { setScript(j.text); toast('AI đã sửa lời thoại, bạn đọc lại nhé.' + oldVoice()); }
        else if (j.type === 'cover') { st_.data.cover = j.cover; saveStudio(); drawStCover(); toast('AI đã chọn ảnh bìa'); }
        else toast('Đã xuất video');
        st_.busy = false; drawStOut(); $('#cv-ai').disabled = false;
      }
      else if (j?.state === 'failed' && j.type === 'script' && j.step?.[0] > 1) gotScript((await api('/studio/projects/' + pid)).project); // các bản viết xong trước khi lỗi vẫn dùng được
      followJob(j);
    } catch { st_.timer = setTimeout(() => followJob(job), 2000); }
  }, 1000);
}

// ---------- Sự kiện ----------
function bindStudio() {
  const d = st_.data;
  pickVoice();
  view.onclick = async (e) => {
    const t = (s) => e.target.closest(s); let b;
    if (t('#st-back')) { st_.id = null; return renderStudio().catch((err) => toast(err.message, true)); }
    if (t('#st-auto')) return autoFromLink().catch((err) => toast(err.message, true));
    if (t('#ai-page-del')) { d.ai.page = ''; saveStudio(); return drawStPlan(); }
    if (t('#ai-items')) {
      const items = st_.project.script.scenes.filter((x) => stFile(x.file_id)).map((x) => ({ file_id: x.file_id, seconds: x.seconds }));
      if (d.items.length && !confirm('Thay các đoạn đang có ở mục 3 bằng ảnh theo kịch bản?')) return;
      d.items = items; st_.mode = 'edit'; saveStudio(); drawStVideo(); return toast('Đã ghép ảnh vào mục 3');
    }
    if (t('#st-grab')) return grabImages();
    if (t('#st-vkey')) return vclipDialog();
    if (t('#ai-key')) return aiKeyDialog();
    if (t('#ai-free')) return aiFreeDialog().catch((err) => toast(err.message, true));
    if (t('#ai-write')) {
      if (!st_.ai[d.ai.provider]) return aiKeyDialog();
      if (st_.project.scripts?.[d.ai.format] && !confirm(`Viết mới sẽ thay kịch bản "${formatName(d.ai.format)}" đang có${d.ai.provider === 'claude' ? ' và tính tiền thêm một lượt' : ''}. Tiếp tục?`)) return;
      try { await startScript(); } catch (err) { toast(err.message, true); }
      return;
    }
    if (t('#ai-three')) return st_.ai[d.ai.provider] ? threeDialog() : aiKeyDialog();
    if (t('#ch-open')) return charDialog();
    if ((b = t('[data-kind]'))) {
      try { gotScript(await api(`/studio/projects/${st_.project.id}/script-use`, { method: 'POST', body: { format: b.dataset.kind } })); drawStVideo(); } catch (err) { toast(err.message, true); }
      return;
    }
    if (t('#ai-copyall')) return copyText(Object.values(st_.project.scripts).map((x) => `===== ${formatName(x.format)} =====\n${fullPrompt(x)}`).join('\n\n'));
    if (t('#ai-split')) {
      const s = st_.project.script;
      if (st_.busy) return toast('Đang có việc khác chạy, hãy chờ xong', true);
      if (!confirm(`Tạo một video mới từ kịch bản "${formatName(s.format)}", chép sẵn ảnh sản phẩm và lời thoại? Video này vẫn giữ nguyên.`)) return;
      try { await flushStudio(); st_.id = (await api(`/studio/projects/${st_.project.id}/split`, { method: 'POST', body: { format: s.format } })).id; await renderStudio(); scrollTo(0, 0); toast('Đã tách thành video riêng'); } catch (err) { toast(err.message, true); }
      return;
    }
    if ((b = t('[data-hook]'))) { d.heading = st_.project.script.hooks[Number(b.dataset.hook)]; $('#st-heading').value = d.heading; saveStudio(); return drawStPlan(); }
    if (t('#ai-use')) {
      const s = st_.project.script, text = s.scenes.map((x) => x.voice).filter(Boolean).join(' ');
      if (d.script.trim() && d.script.trim() !== text && !confirm('Thay lời thoại đang có ở mục 4?')) return;
      if (d.script.trim() !== text) setScript(text);
      if (!d.heading && s.hooks[0]) { d.heading = s.hooks[0]; $('#st-heading').value = d.heading; }
      saveStudio(); drawStCount(); drawStVideo(); drawStPlan();
      if (d.voice_id) toast('Đã thay lời thoại. Giọng đọc đang chọn là của lời cũ, hãy tạo lại.'); else toast('Đã đưa lời thoại vào mục 4');
      return;
    }
    if (t('#rw-go')) return startRewrite().catch((err) => toast(err.message, true));
    if (t('#rw-undo')) { setScript(d.script_prev); return toast('Đã đổi lại lời thoại. Bấm lần nữa để quay về bản kia.' + oldVoice()); }
    if (t('#cv-ai')) return startCover().catch((err) => toast(err.message, true));
    if (t('#cv-save')) {
      try { const a = document.createElement('a'); a.href = URL.createObjectURL(await coverBlob()); a.download = 'anh-bia.jpg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3); } catch { toast('Không tạo được ảnh bìa', true); }
      return;
    }
    if (t('#st-render')) return exportStudio();
    if (t('#st-cancel')) return api(`/studio/projects/${st_.project.id}/cancel`, { method: 'POST' }).catch((err) => toast(err.message, true));
    if ((b = t('[data-copy]'))) return copyText(b.dataset.copy);
    if ((b = t('[data-up]'))) return pickFiles(b.dataset.up, b.dataset.ai);
    if ((b = t('[data-stmode]'))) { st_.mode = b.dataset.stmode; return drawStVideo(); }
    if ((b = t('[data-addfile]'))) { addItem(stFile(b.dataset.addfile)); st_.mode = 'edit'; saveStudio(); drawStVideo(); return toast('Đã thêm vào video'); }
    if ((b = t('[data-rm]'))) { d.items.splice(Number(b.dataset.rm), 1); saveStudio(); return drawStVideo(); }
    if ((b = t('[data-mv]'))) { const i = Number(b.dataset.mv), j = i + Number(b.dataset.d); [d.items[i], d.items[j]] = [d.items[j], d.items[i]]; saveStudio(); return drawStVideo(); }
    if ((b = t('[data-delf]'))) {
      if (!confirm('Xóa file này khỏi AFF Studio?')) return;
      try { setFiles((await api('/studio/files/' + b.dataset.delf, { method: 'DELETE' })).files); drawStudio(); } catch (err) { toast(err.message, true); }
      return;
    }
    if (t('#st-tts')) {
      const n = d.script.trim().length;
      if (!n) return toast('Chưa có lời thoại', true);
      if (!st_.vclip.hasKey || !st_.vclip.voices.length) return vclipDialog();
      if (!confirm(`Tạo giọng đọc sẽ dùng tối đa ${nf.format(n)} credit trong tài khoản Vclip của bạn. Tiếp tục?`)) return;
      try { followJob((await api(`/studio/projects/${st_.project.id}/voice`, { method: 'POST', body: { text: d.script, voice_id: d.vclip_voice, speed: d.speed } })).job); } catch (err) { toast(err.message, true); }
      return;
    }
    if ((b = t('[data-toq]'))) {
      try {
        const r = await api(`/studio/files/${b.dataset.toq}/to-queue`, { method: 'POST' });
        compose.preset = { mediaId: r.media_id, duration: r.duration, ai: r.ai, name: st_.project.name, link: r.link, product: cardName(r.product), title: st_.project.script ? [st_.project.script.caption, st_.project.script.hashtags.join(' ')].filter(Boolean).join('\n') : '' };
        location.hash = 'queue';
      } catch (err) { toast(err.message, true); }
    }
  };
  view.oninput = (e) => {
    if (!$('#st-images')) return;
    const el = e.target, v = el.value;
    if (el.id === 'st-script') { d.script = v; drawStCount(); return saveStudio(); }
    if (el.id === 'rw-wish') { d.rw_wish = v; return saveStudio(); }
    if (el.id === 'ai-wish') { d.ai.wish = v; return saveStudio(); }
    if (el.id === 'ai-notes') { d.ai.notes = v; return saveStudio(); }
    if (el.id === 'cv-title') { d.cover.title = v; drawCoverView(); return saveStudio(); }
    if (el.id === 'st-heading') { d.heading = v; return saveStudio(); }
    if (el.id === 'st-name') { st_.project.name = v.trim() || 'Sản phẩm mới'; $('#st-title').textContent = st_.project.name; return saveStudio({ name: v }); }
    if (el.id === 'st-price') return saveStudio({ price: v.replace(/\D/g, '') });
    if (el.dataset.it) {
      const n = Number(v.replace(',', '.')); if (!Number.isFinite(n)) return;
      d.items[Number(el.dataset.it)][el.dataset.f] = n;
      $('#st-total').textContent = 'Tổng: ' + sec(d.items.reduce((s, x) => s + itemSeconds(x), 0));
      saveStudio();
    }
  };
  view.onchange = (e) => {
    if (!$('#st-images')) return;
    const el = e.target, v = el.value;
    if (el.id === 'st-link') return saveStudio({ link: v });
    if (el.id === 'ai-who') d.ai.provider = v;
    else if (el.id === 'ai-seconds') d.ai.seconds = Number(v);
    else if (el.id === 'ai-style') d.ai.style = v;
    else if (el.id === 'ai-format') d.ai.format = v;
    else if (el.id === 'ai-char') { d.ai.character_id = Number(v) || null; drawStChar(); }
    else if (el.id === 'st-caption') d.caption = el.checked;
    else if (el.id === 'st-fit') d.fit = v;
    else if (el.id === 'st-ratio') { d.ratio = v; drawCoverView(); drawStOut(); }
    else if (el.id === 'st-res') { d.res = Number(v); drawStOut(); }
    else if (el.id === 'st-fps') d.fps = Number(v);
    else if (el.id === 'cv-file') { d.cover = { ...d.cover, file_id: Number(v) || null, reason: '' }; drawStCover(); }
    else if (el.id === 'st-cv') d.clip_volume = v === '' ? null : Number(v);
    else if (el.id === 'st-music') d.music_id = Number(v) || null;
    else if (el.id === 'st-mv') d.music_volume = Number(v);
    else if (el.id === 'rw-len') d.rw_len = v;
    else if (el.id === 'st-vv') { d.vclip_voice = v; drawStCount(); }
    else if (el.id === 'st-speed') { d.speed = Number(v); drawStCount(); }
    else if (el.name === 'st-vsel') d.voice_id = Number(v) || null;
    else return;
    saveStudio();
  };
}

const onStudio = () => location.hash.startsWith('#studio') && $('#st-images') && !document.querySelector('dialog[open]');
function dropStudio(list) {
  const pick = (re) => [...list].filter((f) => re.test(f.type));
  const im = pick(/^image\//), cl = pick(/^video\//);
  if (im.length) uploadStudio('image', im);
  if (cl.length) uploadStudio('clip', cl);
}
document.addEventListener('dragover', (e) => { if (onStudio()) e.preventDefault(); });
document.addEventListener('drop', (e) => { if (onStudio()) { e.preventDefault(); dropStudio(e.dataTransfer.files); } });
document.addEventListener('paste', (e) => { if (onStudio() && e.clipboardData.files.length) { e.preventDefault(); dropStudio(e.clipboardData.files); } });

window.EXTRA_ROUTES.studio = renderStudio;
