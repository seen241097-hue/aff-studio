// Dựng video dọc hoặc ngang: ghép clip/ảnh, chèn chữ, trộn tiếng gốc + nhạc + giọng đọc
const fs = require('fs');
const path = require('path');
const ff = require('./ffmpeg');

const X264 = (crf) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'];

function frame(fit, W, H) {
  const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
  return fit === 'blur'
    ? `split[a][b];[a]${cover},boxblur=${Math.round(Math.min(W, H) / 36)}:2[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`
    : cover;
}

// spec: { width, height, fps, items:[{file, image, hasAudio, start, seconds}], fit, clipVolume, music, musicVolume, voice, voiceSeconds, overlays:[{file,y,from,to}] }
async function render(spec, out, tmp, job) {
  const { width: W, height: H, fps: FPS } = spec, up = Math.min(W, H) > 1080 ? 1.5 : 2; // phóng ảnh to trước khi zoom cho đỡ rung
  const cut = spec.items.reduce((s, x) => s + x.seconds, 0);
  const total = Math.max(cut, spec.voice ? spec.voiceSeconds + 0.4 : 0);
  let done = 0;
  const work = cut + total;
  const names = [];
  for (const [i, it] of spec.items.entries()) {
    const name = `s${i}.mkv`, t = it.seconds.toFixed(3);
    // Ảnh được phóng to rất chậm cho đỡ tĩnh
    const zoom = it.image ? `,scale=${W * up}:${H * up},zoompan=z='min(1+${(0.021 / FPS).toFixed(6)}*on,1.15)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=${W}x${H}:fps=${FPS}` : `,fps=${FPS}`;
    await ff.run([
      ...(it.image ? ['-loop', '1', '-framerate', String(FPS), '-t', t] : ['-ss', it.start.toFixed(3), '-t', t]), '-i', it.file,
      '-f', 'lavfi', '-t', t, '-i', 'anullsrc=r=48000:cl=stereo',
      '-filter_complex', `[0:v]${frame(spec.fit, W, H)}${zoom},setsar=1,tpad=stop_mode=clone:stop_duration=1,format=yuv420p[v];${it.hasAudio ? '[0:a:0]aresample=48000,aformat=channel_layouts=stereo,apad[a]' : '[1:a]anull[a]'}`,
      '-map', '[v]', '-map', '[a]', '-t', t, ...X264(16), '-c:a', 'pcm_s16le', name,
    ], { cwd: tmp, job, onTime: (s) => { job.progress = Math.min(0.99, (done + s) / work); } });
    done += it.seconds;
    names.push(name);
  }
  fs.writeFileSync(path.join(tmp, 'list.txt'), names.map((n) => `file '${n}'`).join('\n'));

  const inputs = ['-f', 'concat', '-safe', '0', '-i', 'list.txt'];
  let n = 1;
  const mix = [`[0:a]volume=${spec.clipVolume},apad[a0]`], labels = ['[a0]'];
  if (spec.music) { inputs.push('-stream_loop', '-1', '-i', spec.music); mix.push(`[${n}:a:0]aresample=48000,aformat=channel_layouts=stereo,volume=${spec.musicVolume},afade=t=out:st=${Math.max(0, total - 1.5).toFixed(2)}:d=1.5[a${n}]`); labels.push(`[a${n}]`); n++; }
  if (spec.voice) { inputs.push('-i', spec.voice); mix.push(`[${n}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad[a${n}]`); labels.push(`[a${n}]`); n++; }
  const vf = [`[0:v]tpad=stop_mode=clone:stop_duration=${(total - cut + 0.2).toFixed(3)}[v0]`];
  let last = 'v0';
  for (const [i, o] of spec.overlays.entries()) {
    inputs.push('-i', o.file);
    vf.push(`[${last}][${n}:v]overlay=(W-w)/2:${o.y}:enable='between(t,${o.from.toFixed(3)},${o.to.toFixed(3)})'[o${i}]`);
    last = `o${i}`; n++;
  }
  await ff.run([...inputs, '-filter_complex', [...vf, ...mix, `${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0,alimiter=limit=0.95[a]`].join(';'),
    '-map', `[${last}]`, '-map', '[a]', '-t', total.toFixed(3), ...X264(20), '-r', String(FPS), '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', out,
  ], { cwd: tmp, job, onTime: (s) => { job.progress = Math.min(0.99, (done + s) / work); } });
  return total;
}

module.exports = { render };
