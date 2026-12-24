// Giọng đọc AI của Vclip.io (API JSON-RPC chính thức). Khóa API do người dùng tạo, lưu mã hóa trong máy.
const cfg = require('./config');
const db = require('./db');
const { encrypt, decrypt } = require('./crypto');

const URL_API = cfg.demo ? 'http://127.0.0.1:4000/vclip/json-rpc' : 'https://api-tts.vclip.io/json-rpc';
const get = (k) => db.prepare('SELECT value FROM kv WHERE key=?').get(k)?.value ?? null;
const set = (k, v) => db.prepare('INSERT INTO kv (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
const bad = (m) => Object.assign(new Error(m), { httpStatus: 400 });

async function call(method, input, key = decrypt(get('vclip_key'))) {
  if (!key) throw bad('Chưa có khóa API Vclip. Bấm "Khóa và giọng Vclip" để dán khóa.');
  let res, j;
  try {
    res = await fetch(URL_API, {
      method: 'POST', signal: AbortSignal.timeout(60e3),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ method, input }),
    });
    j = await res.json();
  } catch { throw bad('Không kết nối được Vclip. Kiểm tra mạng rồi thử lại.'); }
  if (j.error || !res.ok) {
    const m = String(j.error?.message || `HTTP ${res.status}`);
    const e = bad(/unauthor|api key/i.test(m) ? 'Vclip không nhận khóa API này. Kiểm tra lại khóa trong tài khoản Vclip.'
      : /credit|insufficient|balance/i.test(m) ? `Tài khoản Vclip không đủ credit (${m})` : `Vclip báo lỗi: ${m.slice(0, 200)}`);
    e.unauthorized = /unauthor|api key/i.test(m);
    throw e;
  }
  return j.result ?? j;
}

// Tốc độ thật của từng giọng (ký tự mỗi giây ở mức 1×), đo sau mỗi lần tạo để ước tính thời lượng cho đúng
const rates = () => JSON.parse(get('vclip_rates') || '{}');
function learnRate({ text, voiceId, speed, seconds }) {
  const r = text.length / seconds / speed;
  if (text.length >= 40 && r >= 5 && r <= 60) set('vclip_rates', JSON.stringify({ ...rates(), [voiceId]: Math.round(r * 10) / 10 }));
}
const settings = () => ({ hasKey: !!get('vclip_key'), voices: JSON.parse(get('vclip_voices') || '[]'), rates: rates() });

async function saveSettings({ key, voices, removeKey }) {
  const list = (Array.isArray(voices) ? voices : []).slice(0, 50).map((v) => ({ id: String(v.id || '').trim().slice(0, 120), name: String(v.name || '').trim().slice(0, 60) })).filter((v) => v.id);
  key = String(key || '').trim();
  if (key) {
    if (/\s/.test(key) || key.length > 500) throw bad('Khóa API không hợp lệ');
    // Hỏi trạng thái một mã không có thật: không tốn credit, chỉ để biết khóa có được nhận không
    try { await call('getExportStatus', { projectExportId: '00000000-0000-0000-0000-000000000000' }, key); } catch (e) { if (e.unauthorized || /kết nối/.test(e.message)) throw e; }
    set('vclip_key', encrypt(key));
  } else if (removeKey) db.prepare(`DELETE FROM kv WHERE key='vclip_key'`).run();
  set('vclip_voices', JSON.stringify(list.map((v) => ({ id: v.id, name: v.name || v.id }))));
}

// Trả về nội dung file âm thanh
async function speak({ text, voiceId, speed }, job) {
  const r = await call('ttsLongText', { text, userVoiceId: voiceId, speed });
  if (!r.projectExportId) throw bad('Vclip trả về dữ liệu lạ, chưa tạo được giọng đọc');
  const end = Date.now() + 10 * 60e3;
  while (Date.now() < end) {
    await new Promise((ok) => setTimeout(ok, cfg.demo ? 300 : 3000));
    if (job.canceled) throw bad('Đã hủy. Phần đã gửi cho Vclip có thể vẫn bị tính credit.');
    const s = await call('getExportStatus', { projectExportId: r.projectExportId });
    if (/fail|error|cancel/i.test(s.state || '')) throw bad('Vclip không tạo được giọng đọc. Theo chính sách của Vclip, credit được hoàn khi xuất lỗi.');
    if (s.state === 'completed' && s.url) {
      if (!cfg.demo && !/^https:\/\//.test(s.url)) throw bad('Vclip trả về link âm thanh không hợp lệ');
      const f = await fetch(s.url, { signal: AbortSignal.timeout(120e3) });
      if (!f.ok) throw bad('Không tải được file giọng đọc từ Vclip');
      return Buffer.from(await f.arrayBuffer());
    }
    job.progress = Math.min(0.9, job.progress + 0.05);
  }
  throw bad('Vclip xử lý quá lâu. Kiểm tra trong tài khoản Vclip trước khi tạo lại.');
}

module.exports = { settings, saveSettings, speak, learnRate };
