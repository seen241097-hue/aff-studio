// Mã QR để đưa chữ hoặc link sang điện thoại. Tạo ngay trong máy, không gửi nội dung đi đâu.
const qrcode = require('qrcode-generator');
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

const MAX_BYTES = 1200; // nhiều hơn thì ô quá nhỏ, điện thoại khó quét
function qrSvg(text) {
  const t = String(text || '').trim(), bytes = Buffer.byteLength(t);
  if (!t) throw Object.assign(new Error('Chưa có nội dung để tạo mã QR'), { httpStatus: 400 });
  if (bytes > MAX_BYTES) throw Object.assign(new Error('Nội dung quá dài để làm mã QR'), { httpStatus: 400 });
  const q = qrcode(0, bytes > 500 ? 'L' : 'M');
  q.addData(t, 'Byte'); q.make();
  const n = q.getModuleCount(), quiet = 4;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  // Luôn đen trên trắng, kể cả chủ đề tối, để máy quét đọc được
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + quiet * 2} ${n + quiet * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

module.exports = { qrSvg };
