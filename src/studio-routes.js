// /api/studio: làm video – sản phẩm từ link, ảnh, clip, giọng đọc Vclip và dựng video
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const db = require('./db');
const ff = require('./ffmpeg');
const vclip = require('./vclip');
const ai = require('./ai-script');
const { render } = require('./studio-render');
const { randomToken } = require('./crypto');

const dir = path.join(cfg.dataDir, 'studio');
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (f.startsWith('tmp-')) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); // sót lại khi app tắt giữa chừng

const r = express.Router();
const bad = (m, s = 400) => Object.assign(new Error(m), { httpStatus: s });
const { platformOf, cleanLink } = require('./links');
const wrap = (fn) => (req, res) => Promise.resolve().then(() => fn(req, res)).catch((e) => {
  console.error('[studio]', e.message);
  for (const f of [...(Array.isArray(req.files) ? req.files : []), req.file].filter(Boolean)) fs.rmSync(f.path, { force: true });
  res.status(e.httpStatus || 500).json({ error: e.message });
});
const num = (v, min, max, def) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

const EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm',
  'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a',
};
const newName = (ext) => `${Date.now()}-${randomToken(6)}${ext}`;
const upload = (max, count) => {
  const m = multer({
    storage: multer.diskStorage({ destination: dir, filename: (q, f, cb) => cb(null, newName(EXT[f.mimetype])) }),
    limits: { fileSize: max, files: count, fieldSize: 2e6 }, fileFilter: (q, f, cb) => { if (!EXT[f.mimetype]) q.skippedFile = true; cb(null, !!EXT[f.mimetype]); },
  }).array('files', count);
  return (req, res, next) => m(req, res, (e) => (e ? res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'File quá lớn' : 'Không nhận được file' }) : next()));
};

const project = (id) => { const p = db.prepare('SELECT * FROM studio_projects WHERE id=?').get(Number(id)); if (!p) throw bad('Không tìm thấy video này', 404); return p; };
const fileOf = (id, pid) => db.prepare('SELECT * FROM studio_files WHERE id=? AND project_id=?').get(Number(id), pid);
const view = (f) => ({ id: f.id, kind: f.kind, name: f.original_name, duration: f.duration, width: f.width, height: f.height, audio: !!f.has_audio, ai: !!f.ai, size: f.size, created_at: f.created_at });
const files = (pid) => db.prepare('SELECT * FROM studio_files WHERE project_id=? ORDER BY id').all(pid).map(view);

async function addFile(p, kind, filename, name, ai) {
  const full = path.join(dir, filename);
  const info = await ff.probe(full);
  const okKind = kind === 'image' || kind === 'clip' || kind === 'output' ? info.video : info.audio;
  if (!okKind || (kind !== 'image' && !(info.duration > 0.1))) { fs.rmSync(full, { force: true }); throw bad(`Không đọc được file "${name}"`); }
  const id = db.prepare(`INSERT INTO studio_files (project_id, kind, filename, original_name, size, duration, width, height, has_audio, ai, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(p.id, kind, filename, String(name).slice(0, 200), fs.statSync(full).size, kind === 'image' ? null : info.duration, info.video?.width ?? null, info.video?.height ?? null, info.audio ? 1 : 0, ai ? 1 : 0, Date.now()).lastInsertRowid;
  return Number(id);
}

// ---------- Vclip ----------
r.get('/vclip', wrap((req, res) => res.json(vclip.settings())));
r.post('/vclip', wrap(async (req, res) => { await vclip.saveSettings(req.body || {}); res.json(vclip.settings()); }));

// ---------- Kịch bản AI ----------
const aiInfo = () => ({ ...ai.settings(), formats: ai.formats });
r.get('/ai', wrap((req, res) => res.json(aiInfo())));
r.post('/ai', wrap(async (req, res) => { await ai.saveKey(req.body || {}); res.json(aiInfo()); }));
// Tùy chọn viết kịch bản kèm nhân vật đã lưu
const aiOpts = (b = {}) => ({ ...b, format: ai.isFormat(b.format) ? b.format : '', character: b.character_id ? db.prepare('SELECT * FROM studio_characters WHERE id=?').get(Number(b.character_id)) : null });
const aiImages = (pid) => db.prepare(`SELECT id, filename FROM studio_files WHERE project_id=? AND kind='image' ORDER BY id LIMIT ?`).all(pid, ai.MAX_IMAGES).map((f) => ({ id: f.id, path: path.join(dir, f.filename) }));
r.post('/projects/:id/script-prompt', wrap((req, res) => { const p = project(req.params.id); res.json({ prompt: ai.chatPrompt(p, aiOpts(req.body), aiImages(p.id).length) }); }));
const scriptsOf = (p) => (p.scripts ? JSON.parse(p.scripts) : p.script ? { [JSON.parse(p.script).format || '']: JSON.parse(p.script) } : {});
// Mỗi kiểu video giữ một kịch bản; bản vừa lưu thành bản đang xem
function saveScript(pid, s) {
  const all = { ...scriptsOf(project(pid)), [s.format || '']: s };
  db.prepare('UPDATE studio_projects SET script=?, scripts=?, updated_at=? WHERE id=?').run(JSON.stringify(s), JSON.stringify(all), Date.now(), pid);
  return { script: s, scripts: all };
}
r.post('/projects/:id/script-paste', wrap((req, res) => {
  const p = project(req.params.id), script = ai.parse(req.body.text, aiImages(p.id).map((x) => x.id), aiOpts(req.body));
  res.json(saveScript(p.id, script));
}));
r.post('/projects/:id/script-use', wrap((req, res) => {
  const p = project(req.params.id), s = scriptsOf(p)[String(req.body.format || '')];
  if (!s) throw bad('Kịch bản này không còn', 404);
  res.json(saveScript(p.id, s));
}));
// Tách một kịch bản thành video riêng: chép ảnh sản phẩm và kịch bản, giữ nguyên tùy chọn
r.post('/projects/:id/split', wrap((req, res) => {
  const p = project(req.params.id), s = scriptsOf(p)[String(req.body.format || '')];
  if (!s) throw bad('Kịch bản này không còn', 404);
  const old = JSON.parse(p.data || '{}'), now = Date.now(), copies = [], map = new Map();
  const list = db.prepare(`SELECT * FROM studio_files WHERE project_id=? AND kind='image' ORDER BY id`).all(p.id).filter((f) => fs.existsSync(path.join(dir, f.filename)));
  try {
    for (const f of list) { const name = newName(path.extname(f.filename)); fs.copyFileSync(path.join(dir, f.filename), path.join(dir, name)); copies.push({ f, name }); }
    const id = db.transaction(() => {
      const pid = Number(db.prepare('INSERT INTO studio_projects (name, link, platform, price, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run(p.name, p.link, p.platform, p.price, '{}', now, now).lastInsertRowid);
      for (const { f, name } of copies) {
        map.set(f.id, Number(db.prepare(`INSERT INTO studio_files (project_id, kind, filename, original_name, size, duration, width, height, has_audio, ai, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
          .run(pid, 'image', name, f.original_name, f.size, f.duration, f.width, f.height, f.has_audio, f.ai, now).lastInsertRowid));
      }
      const swap = (x) => ({ ...x, file_id: map.get(x.file_id) || null });
      const mine = { ...s, images: s.images.map(swap).filter((x) => x.file_id), scenes: s.scenes.map(swap) };
      const keep = Object.fromEntries(['fit', 'clip_volume', 'music_volume', 'caption', 'ratio', 'res', 'fps', 'speed', 'vclip_voice'].filter((k) => k in old).map((k) => [k, old[k]]));
      const data = { ...keep, script: s.scenes.map((x) => x.voice).filter(Boolean).join(' '), heading: s.hooks[0] || '', ai: { ...old.ai, format: s.format || '' } };
      db.prepare('UPDATE studio_projects SET data=?, script=?, scripts=? WHERE id=?').run(JSON.stringify(data), JSON.stringify(mine), JSON.stringify({ [s.format || '']: mine }), pid);
      return pid;
    })();
    res.json({ id });
  } catch (e) { for (const c of copies) fs.rmSync(path.join(dir, c.name), { force: true }); throw e; }
}));

r.post('/projects/:id/script', wrap((req, res) => {
  const p = project(req.params.id), o = aiOpts(req.body);
  const kinds = Array.isArray(req.body.formats) ? [...new Set(req.body.formats.map(String))] : [o.format];
  if (!kinds.length || kinds.length > 3 || kinds.some((k) => k && !ai.isFormat(k))) throw bad('Chọn từ 1 đến 3 kiểu video');
  if (!ai.settings()[o.provider]) throw bad('Chưa có khóa API cho AI đang chọn');
  if (p.name === 'Sản phẩm mới') throw bad('Hãy điền tên sản phẩm trước');
  const images = aiImages(p.id);
  startJob(p.id, 'script', async (job) => { await ai.write(p, o, kinds, images, job, (s) => saveScript(p.id, s)); return null; });
  res.json({ job: jobOf(p.id) });
}));

// Sửa lời thoại: trả chữ mới về qua việc đang chạy, giao diện tự thay và giữ bản cũ để lấy lại
r.post('/projects/:id/rewrite', wrap((req, res) => {
  const p = project(req.params.id), b = req.body || {}, text = String(b.text || '').trim();
  if (!ai.settings()[b.provider]) throw bad('Chưa có khóa API cho AI đang chọn');
  if (!text) throw bad('Chưa có lời thoại để sửa');
  if (text.length > 5000) throw bad('Lời thoại dài quá 5.000 ký tự');
  const o = { provider: b.provider, text, wish: b.wish, notes: b.notes, page: b.page, chars: Math.round(num(b.chars, 40, 4500, text.length)) };
  const facts = p.script ? JSON.parse(p.script).facts : [];
  startJob(p.id, 'rewrite', async (job) => { job.text = await ai.rewrite({ name: p.name, facts }, o, job); return null; });
  res.json({ job: jobOf(p.id) });
}));

// AI chọn ảnh bìa và chữ trên bìa
r.post('/projects/:id/cover', wrap((req, res) => {
  const p = project(req.params.id), b = req.body || {}, images = aiImages(p.id);
  if (!ai.settings()[b.provider]) throw bad('Chưa có khóa API cho AI đang chọn');
  if (!images.length) throw bad('Chưa có ảnh sản phẩm nào ở mục 1 để chọn');
  startJob(p.id, 'cover', async (job) => { job.cover = await ai.pickCover(p, { provider: b.provider, text: String(b.text || '').slice(0, 5000), notes: b.notes, ratio: b.ratio }, images, job); return null; });
  res.json({ job: jobOf(p.id) });
}));

// ---------- Nhân vật dùng lại ----------
const SLOTS = ['face', 'body', 'side'];
const character = (id) => { const c = db.prepare('SELECT * FROM studio_characters WHERE id=?').get(Number(id)); if (!c) throw bad('Nhân vật này không còn', 404); return c; };
const characters = () => db.prepare('SELECT * FROM studio_characters ORDER BY name').all().map((c) => ({ id: c.id, name: c.name, look: c.look, outfit: c.outfit, updated_at: c.updated_at, images: SLOTS.filter((k) => c[k]) }));
const charUpload = multer({
  storage: multer.diskStorage({ destination: dir, filename: (q, f, cb) => cb(null, newName(EXT[f.mimetype])) }), limits: { fileSize: 20e6 },
  fileFilter: (q, f, cb) => { const ok = /^image\//.test(f.mimetype) && !!EXT[f.mimetype]; if (!ok) q.skippedFile = true; cb(null, ok); },
}).fields(SLOTS.map((name) => ({ name, maxCount: 1 })));
r.get('/characters', wrap((req, res) => res.json({ characters: characters() })));
r.post('/characters', (req, res, next) => charUpload(req, res, (e) => (e ? res.status(400).json({ error: e.code === 'LIMIT_FILE_SIZE' ? 'Ảnh quá lớn, tối đa 20 MB' : 'Không nhận được ảnh' }) : next())), wrap(async (req, res) => {
  const b = req.body || {}, up = SLOTS.filter((k) => req.files?.[k]).map((k) => [k, req.files[k][0]]), text = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  let id;
  try {
    const old = b.id ? character(b.id) : null, name = text(b.name, 40), look = text(b.look, 600), outfit = text(b.outfit, 300);
    if (req.skippedFile) throw bad('Chỉ nhận ảnh JPG, PNG hoặc WebP');
    if (!name) throw bad('Hãy đặt tên nhân vật');
    if (!look) throw bad('Hãy tả ngoại hình nhân vật');
    for (const [, f] of up) if (!(await ff.probe(f.path)).video) throw bad('Có ảnh không đọc được');
    const pic = (k) => up.find(([s]) => s === k)?.[1].filename || old?.[k] || null;
    if (old) db.prepare('UPDATE studio_characters SET name=?, look=?, outfit=?, face=?, body=?, side=?, updated_at=? WHERE id=?').run(name, look, outfit, ...SLOTS.map(pic), Date.now(), old.id);
    id = old ? old.id : Number(db.prepare('INSERT INTO studio_characters (name, look, outfit, face, body, side, updated_at) VALUES (?,?,?,?,?,?,?)').run(name, look, outfit, ...SLOTS.map(pic), Date.now()).lastInsertRowid);
    if (old) for (const [k] of up) if (old[k]) fs.rmSync(path.join(dir, old[k]), { force: true });
  } catch (e) { for (const [, f] of up) fs.rmSync(f.path, { force: true }); throw e; }
  res.json({ id, characters: characters() });
}));
r.get('/characters/:id/:slot', wrap((req, res) => {
  const c = character(req.params.id), f = SLOTS.includes(req.params.slot) && c[req.params.slot];
  if (!f || !fs.existsSync(path.join(dir, f))) throw bad('Ảnh không còn', 404);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!req.query.download) return res.sendFile(path.join(dir, f));
  res.download(path.join(dir, f), `${c.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'nhan-vat'}-${req.params.slot}${path.extname(f)}`);
}));
r.delete('/characters/:id', wrap((req, res) => {
  const c = character(req.params.id);
  db.prepare('DELETE FROM studio_characters WHERE id=?').run(c.id);
  for (const k of SLOTS) if (c[k]) fs.rmSync(path.join(dir, c[k]), { force: true });
  res.json({ characters: characters() });
}));

// ---------- Dự án ----------
r.get('/projects', wrap((req, res) => {
  res.json({ formats: ai.formats, projects: db.prepare(`SELECT p.id, p.name, p.link, p.platform, p.price, p.updated_at, json_extract(p.script, '$.format') format,
    (SELECT id FROM studio_files WHERE project_id=p.id AND kind='image' ORDER BY id LIMIT 1) image_id,
    (SELECT COUNT(*) FROM studio_files WHERE project_id=p.id AND kind='output') outputs
    FROM studio_projects p ORDER BY p.updated_at DESC LIMIT 300`).all() });
}));
r.post('/projects', wrap((req, res) => {
  const b = req.body || {}, link = cleanLink(b.link), now = Date.now();
  const name = String(b.name || '').trim().slice(0, 300);
  if (!link && !name) throw bad('Hãy dán link hoặc nhập tên sản phẩm');
  const id = db.prepare('INSERT INTO studio_projects (name, link, platform, price, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(name || 'Sản phẩm mới', link, link ? platformOf(link) : null, num(b.price, 0, 1e12, null), '{}', now, now).lastInsertRowid;
  res.json({ id: Number(id) });
}));
r.get('/projects/:id', wrap((req, res) => {
  const p = project(req.params.id);
  res.json({ project: { ...p, data: JSON.parse(p.data || '{}'), script: p.script ? JSON.parse(p.script) : null, scripts: scriptsOf(p) }, files: files(p.id), job: jobOf(p.id) });
}));
r.put('/projects/:id', wrap((req, res) => {
  const p = project(req.params.id), b = req.body || {};
  const link = b.link === undefined ? p.link : cleanLink(b.link);
  const data = b.data === undefined ? p.data : JSON.stringify(b.data);
  if (data.length > 200e3) throw bad('Dữ liệu quá lớn');
  db.prepare('UPDATE studio_projects SET name=?, link=?, platform=?, price=?, data=?, updated_at=? WHERE id=?').run(
    b.name === undefined ? p.name : String(b.name).trim().slice(0, 300) || 'Sản phẩm mới', link, link ? platformOf(link) : null,
    b.price === undefined ? p.price : num(b.price, 0, 1e12, null), data, Date.now(), p.id);
  res.json({ ok: true });
}));
r.delete('/projects/:id', wrap((req, res) => {
  const p = project(req.params.id);
  if (jobOf(p.id)?.state === 'running') throw bad('Đang xử lý video, hãy chờ xong hoặc bấm Hủy trước');
  const list = db.prepare('SELECT filename FROM studio_files WHERE project_id=?').all(p.id);
  db.prepare('DELETE FROM studio_projects WHERE id=?').run(p.id);
  for (const f of list) fs.rmSync(path.join(dir, f.filename), { force: true });
  jobs.delete(p.id);
  res.json({ ok: true });
}));

// ---------- File ----------
r.post('/projects/:id/files', upload(2 * 1024 ** 3, 20), wrap(async (req, res) => {
  const p = project(req.params.id), kind = String(req.query.kind);
  if (!['image', 'clip', 'music', 'voice'].includes(kind)) throw bad('Loại file không hợp lệ');
  const type = { image: 'image/', clip: 'video/', music: 'audio/', voice: 'audio/' }[kind];
  const list = req.files || [];
  if (!list.length || req.skippedFile || list.some((f) => !f.mimetype.startsWith(type))) {
    throw bad({ image: 'Chỉ nhận ảnh JPG, PNG hoặc WebP', clip: 'Chỉ nhận video MP4, MOV hoặc WebM' }[kind] || 'Chỉ nhận âm thanh MP3, WAV hoặc M4A');
  }
  const ids = [];
  try {
    for (const f of list) ids.push(await addFile(p, kind, f.filename, Buffer.from(f.originalname, 'latin1').toString('utf8'), req.query.ai === '1'));
  } catch (e) { // một file hỏng thì bỏ cả lượt, không để lại bản ghi trỏ tới file đã xóa
    for (const id of ids) db.prepare('DELETE FROM studio_files WHERE id=?').run(id);
    throw e;
  }
  res.json({ ids, files: files(p.id) });
}));

// Tải các ảnh người dùng đã chọn. Chỉ nhận máy chủ ảnh của TikTok Shop và Shopee.
const CDN = /^https:\/\/([a-z0-9-]+\.)+(ibyteimg\.com|byteimg\.com|tiktokcdn\.com|tiktokcdn-[a-z]+\.com|ttcdn-[a-z]+\.com|susercontent\.com|shopee\.vn)\//i;
r.post('/projects/:id/images-from-urls', wrap(async (req, res) => {
  const p = project(req.params.id);
  const urls = [...new Set((Array.isArray(req.body.urls) ? req.body.urls : []).map(String))].slice(0, 20);
  if (!urls.length) throw bad('Chưa chọn ảnh nào');
  if (urls.some((u) => !CDN.test(u))) throw bad('Chỉ tải được ảnh sản phẩm từ TikTok Shop hoặc Shopee');
  let failed = 0;
  await Promise.all(urls.map(async (u) => {
    try {
      const x = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(30e3) });
      const ext = EXT[(x.headers.get('content-type') || '').split(';')[0]];
      if (!x.ok || !ext || !['.jpg', '.png', '.webp'].includes(ext) || Number(x.headers.get('content-length') || 0) > 20e6) throw new Error('bad');
      const buf = Buffer.from(await x.arrayBuffer());
      if (buf.length > 20e6) throw new Error('big');
      const name = newName(ext);
      fs.writeFileSync(path.join(dir, name), buf);
      await addFile(p, 'image', name, 'Ảnh sản phẩm' + ext);
    } catch { failed++; }
  }));
  if (failed === urls.length) throw bad('Không tải được ảnh. Hãy lưu ảnh từ trang sản phẩm rồi kéo thả vào đây.');
  res.json({ files: files(p.id), failed });
}));

const findFile = (id) => { const f = db.prepare('SELECT * FROM studio_files WHERE id=?').get(Number(id)); if (!f || !fs.existsSync(path.join(dir, f.filename))) throw bad('File không còn', 404); return f; };
r.get('/files/:id', wrap((req, res) => {
  const f = findFile(req.params.id), full = path.join(dir, f.filename);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!req.query.download) return res.sendFile(full);
  const p = project(f.project_id);
  res.download(full, `${p.name.replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'video'}-${f.id}${path.extname(f.filename)}`);
}));
r.delete('/files/:id', wrap((req, res) => {
  const f = db.prepare('SELECT * FROM studio_files WHERE id=?').get(Number(req.params.id));
  if (!f) throw bad('File không còn', 404);
  if (jobOf(f.project_id)?.state === 'running') throw bad('Đang xử lý video, hãy chờ xong đã');
  db.prepare('DELETE FROM studio_files WHERE id=?').run(f.id);
  fs.rmSync(path.join(dir, f.filename), { force: true });
  res.json({ files: files(f.project_id) });
}));

// Chép video đã dựng sang kho video của Hàng chờ & lịch đăng
r.post('/files/:id/to-queue', wrap((req, res) => {
  const f = findFile(req.params.id);
  if (f.kind !== 'output') throw bad('Chỉ đưa được video đã xuất');
  const name = newName('.mp4');
  fs.copyFileSync(path.join(dir, f.filename), path.join(cfg.uploadDir, name));
  const id = db.prepare('INSERT INTO media (filename, original_name, mime, size, created_at) VALUES (?,?,?,?,?)').run(name, f.original_name, 'video/mp4', f.size, Date.now()).lastInsertRowid;
  const p = project(f.project_id);
  res.json({ media_id: Number(id), duration: Math.round(f.duration), ai: !!f.ai, link: p.link || '', product: p.name });
}));

// ---------- Việc chạy lâu: mỗi dự án một việc, dựng video lần lượt ----------
const jobs = new Map();
let queue = Promise.resolve();
const jobOf = (pid) => { const j = jobs.get(pid); return j ? { type: j.type, state: j.state, progress: j.progress, error: j.error, file_id: j.file_id, text: j.text, cover: j.cover, step: j.step } : null; };
function startJob(pid, type, fn, serial) {
  if (jobs.get(pid)?.state === 'running') throw bad('Đang có việc khác chạy cho video này, hãy chờ xong');
  const job = { type, state: 'running', progress: 0, error: null, file_id: null };
  jobs.set(pid, job);
  const go = async () => {
    try {
      job.file_id = await fn(job); job.progress = 1; job.state = 'done';
    } catch (e) { console.error('[studio]', type, e.message); job.error = e.message; job.state = 'failed'; }
  };
  if (serial) queue = queue.then(go); else go();
}
r.get('/projects/:id/job', wrap((req, res) => res.json({ job: jobOf(project(req.params.id).id) })));
r.post('/projects/:id/cancel', wrap((req, res) => { const j = jobs.get(Number(req.params.id)); if (j?.state === 'running') { j.canceled = true; j.kill?.(); } res.json({ ok: true }); }));

r.post('/projects/:id/voice', wrap((req, res) => {
  const p = project(req.params.id), text = String(req.body.text || '').trim(), voiceId = String(req.body.voice_id || '').trim();
  if (!text) throw bad('Chưa có lời thoại');
  if (text.length > 5000) throw bad('Lời thoại dài quá 5.000 ký tự');
  if (!voiceId) throw bad('Chưa chọn giọng đọc');
  if (!vclip.settings().hasKey) throw bad('Chưa có khóa API Vclip');
  startJob(p.id, 'voice', async (job) => {
    const speed = num(req.body.speed, 0.5, 2, 1), buf = await vclip.speak({ text, voiceId, speed }, job);
    const name = newName(buf.subarray(0, 4).toString('latin1') === 'RIFF' ? '.wav' : '.mp3');
    fs.writeFileSync(path.join(dir, name), buf);
    const id = await addFile(p, 'voice', name, 'Giọng Vclip ' + new Date().toLocaleTimeString('vi-VN'), true);
    vclip.learnRate({ text, voiceId, speed, seconds: db.prepare('SELECT duration FROM studio_files WHERE id=?').get(id).duration });
    return id;
  });
  res.json({ job: jobOf(p.id) });
}));

r.post('/projects/:id/render', upload(8e6, 120), wrap((req, res) => {
  const p = project(req.params.id);
  let s; try { s = JSON.parse(req.body.spec); } catch { throw bad('Dữ liệu dựng video không hợp lệ'); }
  const caps = req.files || [];
  const items = (Array.isArray(s.items) ? s.items : []).map((it) => {
    const f = fileOf(it.file_id, p.id);
    if (!f || !['image', 'clip'].includes(f.kind)) throw bad('Có clip hoặc ảnh đã bị xóa, hãy bỏ khỏi danh sách');
    if (f.kind === 'image') return { f, file: path.join(dir, f.filename), image: true, hasAudio: false, start: 0, seconds: num(it.seconds, 0.5, 30, 3) };
    const start = num(it.start, 0, f.duration, 0), end = num(it.end, 0, f.duration, f.duration);
    if (end - start < 0.2) throw bad(`Đoạn cắt của "${f.original_name}" quá ngắn, kiểm tra giây bắt đầu và kết thúc`);
    return { f, file: path.join(dir, f.filename), image: false, hasAudio: !!f.has_audio, start, seconds: end - start };
  });
  if (!items.length) throw bad('Hãy thêm ít nhất một clip hoặc ảnh');
  if (items.length > 40 || items.reduce((n, x) => n + x.seconds, 0) > 600) throw bad('Video dài tối đa 10 phút và 40 đoạn');
  const audio = (id, kind) => { if (!id) return null; const f = fileOf(id, p.id); if (!f || f.kind !== kind) throw bad('File âm thanh không còn'); return f; };
  const voice = audio(s.voice_id, 'voice'), music = audio(s.music_id, 'music');
  if (voice && voice.duration > 600) throw bad('Giọng đọc dài quá 10 phút');
  const ov = Array.isArray(s.overlays) ? s.overlays : [];
  if (ov.length !== caps.length) throw bad('Thiếu ảnh phụ đề');
  const short = [720, 1080, 1440].includes(Number(s.res)) ? Number(s.res) : 1080, long = (short * 16) / 9;
  const [width, height] = s.ratio === 'ngang' ? [long, short] : [short, long], fps = [24, 30, 60].includes(Number(s.fps)) ? Number(s.fps) : 30;
  const overlays = ov.map((o, i) => ({ file: caps[i].path, y: Math.round(num(o.y, 0, height - 20, 0)), from: num(o.from, 0, 600, 0), to: num(o.to, 0, 600, 0) }));
  const ai = items.some((x) => x.f.ai) || !!voice?.ai;
  startJob(p.id, 'render', async (job) => {
    const tmp = fs.mkdtempSync(path.join(dir, 'tmp-')), name = newName('.mp4');
    try {
      await render({
        width, height, fps, items, overlays, fit: s.fit === 'blur' ? 'blur' : 'cover', clipVolume: num(s.clip_volume, 0, 1, voice ? 0.2 : 1),
        voice: voice && path.join(dir, voice.filename), voiceSeconds: voice?.duration || 0,
        music: music && path.join(dir, music.filename), musicVolume: num(s.music_volume, 0, 1, 0.15),
      }, path.join(dir, name), tmp, job);
      const id = await addFile(p, 'output', name, p.name + '.mp4', ai);
      db.prepare('UPDATE studio_projects SET updated_at=? WHERE id=?').run(Date.now(), p.id);
      return id;
    } catch (e) { fs.rmSync(path.join(dir, name), { force: true }); throw e; } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
      for (const c of caps) fs.rmSync(c.path, { force: true });
    }
  }, true);
  req.files = []; // từ đây việc dựng video tự dọn ảnh phụ đề
  res.json({ job: jobOf(p.id) });
}));

module.exports = r;
