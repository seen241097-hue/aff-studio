// Đọc sheet đầu tiên của file .xlsx thành mảng dòng (không cần thư viện ngoài).
const zlib = require('zlib');

const MAX_PART = 200e6; // chặn file nén phình quá lớn
const bad = (msg) => Object.assign(new Error(msg), { httpStatus: 400 });
const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (m, e) => {
  if (e[0] !== '#') return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()];
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const texts = (xml) => [...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unxml(m[1])).join('');

function unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw bad('File Excel bị hỏng');
  const files = new Map();
  let p = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw bad('File Excel bị hỏng');
    const n = buf.readUInt16LE(p + 28);
    files.set(buf.toString('utf8', p + 46, p + 46 + n), { method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), at: buf.readUInt32LE(p + 42) });
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return {
    names: [...files.keys()],
    read(name) {
      const f = files.get(name);
      if (!f) return '';
      const start = f.at + 30 + buf.readUInt16LE(f.at + 26) + buf.readUInt16LE(f.at + 28);
      const raw = buf.subarray(start, start + f.size);
      return (f.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_PART }) : raw).toString('utf8');
    },
  };
}

function readXlsx(buf) {
  try {
    const zip = unzip(buf);
    const sheet = zip.names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
    if (!sheet) throw bad('Không tìm thấy bảng tính trong file Excel');
    const shared = [...zip.read('xl/sharedStrings.xml').matchAll(/<(?:\w+:)?si\s*(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => texts(m[1] || ''));
    const rows = [];
    for (const r of zip.read(sheet).matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const row = [];
      for (const c of (r[1] || '').matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = c[1].match(/\br="([A-Z]{1,3})\d+"/)?.[1];
        const col = ref ? [...ref].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length;
        const type = c[1].match(/\bt="(\w+)"/)?.[1];
        const v = unxml(c[2]?.match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1] || '');
        while (row.length < col) row.push('');
        row[col] = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(c[2] || '') : v;
      }
      if (row.some((x) => x.trim())) rows.push(row);
    }
    return rows;
  } catch (e) {
    if (e.httpStatus) throw e;
    throw bad('Không đọc được file Excel này. Mở bằng Excel, chọn Lưu thành → CSV UTF-8, rồi nhập lại.');
  }
}

module.exports = { readXlsx };
