// Giao diện (thư mục public/). Khi đóng gói .exe, các file được nhúng sẵn vào assets.generated.js.
const fs = require('fs');
const path = require('path');

let embedded = null;
try {
  embedded = require('./assets.generated');
} catch {
  embedded = null;
}

const TYPES = { '.svg': 'image/svg+xml', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };
const publicDir = path.join(__dirname, '..', 'public');

function read(name) {
  if (embedded) return embedded[name] ?? null;
  const p = path.join(publicDir, path.basename(name));
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

// Gửi một file giao diện; trả về false nếu không có
function send(res, name) {
  const body = read(name);
  if (body == null) return false;
  res.setHeader('Content-Type', TYPES[path.extname(name)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(body);
  return true;
}

module.exports = { send };
