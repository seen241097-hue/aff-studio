// Chạy ffmpeg đi kèm app (gói ffmpeg-static) để đọc thông tin và dựng video
const { spawn } = require('child_process');
const path = require('path');

let bin = null;
try { bin = require('ffmpeg-static'); } catch { /* chưa cài */ }
// Trong bản đóng gói, file chạy được phải nằm ngoài app.asar
if (bin) bin = bin.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

const running = new Set();
process.on('exit', () => { for (const p of running) p.kill('SIGKILL'); });

// job.kill() được gắn vào để hủy; onTime(giây) báo tiến độ
function run(args, { cwd, onTime, job, okCodes = [0] } = {}) {
  return new Promise((resolve, reject) => {
    if (!bin) return reject(new Error('Không tìm thấy công cụ xử lý video (ffmpeg)'));
    if (job?.canceled) return reject(new Error('Đã hủy'));
    const p = spawn(bin, ['-hide_banner', '-nostdin', '-y', ...(onTime ? ['-progress', 'pipe:1'] : []), ...args], { cwd, windowsHide: true });
    running.add(p);
    if (job) job.kill = () => p.kill('SIGKILL');
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    p.stdout.on('data', (d) => {
      const m = onTime && [...String(d).matchAll(/out_time_us=(\d+)/g)].pop();
      if (m) onTime(Number(m[1]) / 1e6);
    });
    p.on('error', (e) => { running.delete(p); reject(new Error('Không chạy được công cụ xử lý video: ' + e.message)); });
    p.on('close', (code) => {
      running.delete(p);
      if (job?.canceled) return reject(new Error('Đã hủy'));
      if (!okCodes || okCodes.includes(code)) return resolve(err);
      console.error('[ffmpeg]', err.slice(-1500));
      reject(new Error('Không xử lý được video. Có thể file bị hỏng hoặc hết dung lượng ổ đĩa.'));
    });
  });
}

async function probe(file) {
  const out = await run(['-i', file], { okCodes: null }); // không có file đầu ra nên ffmpeg luôn thoát với mã lỗi
  const d = out.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const v = out.match(/Stream #\S+.*?Video: (\w+).*?(\d{2,5})x(\d{2,5})/);
  return {
    duration: d ? d[1] * 3600 + d[2] * 60 + Number(d[3]) : 0,
    video: v ? { codec: v[1], width: Number(v[2]), height: Number(v[3]) } : null,
    audio: /Stream #\S+.*?Audio:/.test(out),
  };
}

// Dùng khi tự kiểm tra bản đóng gói: mã hóa thử nửa giây hình và tiếng
const selfTest = () => run(['-f', 'lavfi', '-i', 'testsrc=s=270x480:d=0.5', '-f', 'lavfi', '-i', 'sine=d=0.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'null', '-']);

module.exports = { run, probe, selfTest };
