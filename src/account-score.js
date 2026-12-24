// Chi tiết và chấm điểm một tài khoản TikTok. Đây là thang điểm riêng của AFF Studio, không phải điểm của TikTok.
const db = require('./db');

const clamp = (x) => Math.max(0, Math.min(1, x));
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const vn = (n, d = 0) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: d }).format(n);

function score(a) {
  const now = Math.floor(Date.now() / 1000);
  const videos = db.prepare('SELECT * FROM videos WHERE account_id=? ORDER BY create_time DESC').all(a.id);
  // Video đăng chưa đủ 1 ngày thì lượt xem chưa ổn định, không đưa vào điểm lượt xem
  const settled = videos.filter((v) => v.create_time < now - 86400);
  const recent = settled.slice(0, 15);
  const posts28 = videos.filter((v) => v.create_time > now - 28 * 86400).length;
  const med = median(recent.map((v) => v.view_count));
  const views = recent.reduce((s, v) => s + v.view_count, 0);
  const er = views ? recent.reduce((s, v) => s + v.like_count + v.comment_count + v.share_count, 0) / views : null;
  const half = Math.min(7, settled.length >> 1);
  const newer = half >= 3 ? median(settled.slice(0, half).map((v) => v.view_count)) : null;
  const older = half >= 3 ? median(settled.slice(half, half * 2).map((v) => v.view_count)) : null;
  const trend = older ? newer / older : null;
  const hasOrders = !!db.prepare('SELECT 1 FROM tt_orders WHERE account_id=? LIMIT 1').get(a.id);
  const orders = db.prepare(`SELECT COUNT(DISTINCT order_id) orders, COALESCE(SUM(amount),0) gmv, COALESCE(SUM(commission),0) commission FROM tt_orders
    WHERE account_id=? AND purchase_time>? AND COALESCE(order_status,'') NOT IN ('CANCELLED','INVALID','UNPAID')`).get(a.id, now - 30 * 86400);

  const part = (label, weight, ratio, value, target, tip) => ({
    label, weight, value, target, points: ratio == null ? null : Math.round(clamp(ratio) * weight), tip: ratio != null && ratio < 0.6 ? tip : null,
  });
  const parts = [
    part('Lượt xem', 25, med == null ? null : (Math.log10(med + 1) - 2) / 2, med == null ? 'chưa có' : `${vn(med)} view trung vị (tối đa 15 video gần nhất)`, 'từ 10.000 view',
      'Lượt xem còn thấp. Tập trung 3 giây đầu, quay cận sản phẩm đang dùng và thử vài kiểu mở đầu khác nhau cho cùng một sản phẩm.'),
    part('Đều đặn đăng bài', 20, posts28 / 20, `${posts28} video trong 28 ngày`, 'từ 20 video',
      'Đăng chưa đều. Đặt lịch khoảng 5 video mỗi tuần, có thể dùng Hàng chờ & lịch đăng.'),
    part('Tương tác', 20, er == null ? null : (er - 0.01) / 0.07, er == null ? 'chưa có' : `${vn(er * 100, 1)}% (thích, bình luận, chia sẻ / view)`, 'từ 8%',
      'Tương tác thấp. Đặt câu hỏi trong video, ghim bình luận về giá hoặc cách dùng và trả lời bình luận sớm.'),
    part('Đà tăng', 15, trend == null ? null : trend < 1 ? (trend - 0.5) * 1.2 : 0.6 + (trend - 1) * 0.8, trend == null ? 'chưa đủ video' : `${half} video mới ${trend >= 1 ? '+' : ''}${vn((trend - 1) * 100)}% view so với ${half} video trước`, 'từ +50%',
      'Lượt xem đang chững hoặc giảm. Xem lại các video tốt nhất bên dưới và làm thêm theo cùng cách quay, cùng nhóm sản phẩm.'),
    part('Người theo dõi', 10, (Math.log10((a.follower_count || 0) + 1) - 2) / 2, `${vn(a.follower_count || 0)} người`, 'từ 10.000 người',
      'Kênh còn ít người theo dõi. Giữ một chủ đề rõ ràng để người xem có lý do theo dõi.'),
    part('Bán hàng', 10, hasOrders ? Math.log10(orders.orders + 1) / 2 : null, hasOrders ? `${vn(orders.orders)} đơn trong 30 ngày` : 'chưa nhập báo cáo đơn', 'từ 100 đơn',
      'Đơn affiliate còn ít. Chọn sản phẩm ở Top sản phẩm và nói rõ giá, ưu đãi, giỏ hàng trong video.'),
  ];
  const on = parts.filter((p) => p.points != null);
  const total = settled.length >= 3 ? Math.round(on.reduce((s, p) => s + p.points, 0) / on.reduce((s, p) => s + p.weight, 0) * 100) : null;
  const grade = total == null ? 'Chưa đủ dữ liệu' : total >= 80 ? 'Rất tốt' : total >= 60 ? 'Tốt' : total >= 40 ? 'Trung bình' : 'Cần cải thiện';
  return { total, grade, parts, videos, orders: hasOrders ? orders : null, median_views: med, engagement: er, settled: settled.length };
}

function detail(a) {
  const s = score(a);
  const stats = db.prepare('SELECT day, follower_count, total_views FROM daily_stats WHERE account_id=? ORDER BY day DESC LIMIT 31').all(a.id).reverse();
  const change = (days) => {
    if (stats.length < 2) return null;
    const last = stats[stats.length - 1], min = new Date(Date.parse(last.day) - days * 864e5).toISOString().slice(0, 10);
    const first = stats.find((x) => x.day >= min);
    return first === last ? null : { followers: last.follower_count - first.follower_count, days: Math.round((Date.parse(last.day) - Date.parse(first.day)) / 864e5) };
  };
  const posts = db.prepare(`SELECT SUM(status='published') published, SUM(status='needs_cart') draft, SUM(status='failed') failed,
    SUM(status IN ('pending_approval','scheduled','uploading','processing')) waiting FROM posts WHERE account_id=?`).get(a.id);
  const { videos, ...rest } = s;
  return {
    score: rest, change7: change(7), change30: change(30), posts,
    recent: videos.slice(0, 15), top: [...videos].sort((x, y) => y.view_count - x.view_count).slice(0, 10), stored: videos.length,
  };
}

module.exports = { score, detail };
