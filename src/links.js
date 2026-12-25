// Nhận và kiểm tra link sản phẩm TikTok Shop / Shopee
const bad = (m) => Object.assign(new Error(m), { httpStatus: 400 });

const LINKS = [['tiktok', /^https:\/\/([a-z0-9-]+\.)*(tiktok|tiktokshop)\.com\//i], ['shopee', /^https:\/\/([a-z0-9-]+\.)*(shopee\.(vn|sg|co\.th|com\.my|ph|co\.id|tw|com\.br)|shp\.ee)\//i]];
const platformOf = (link) => LINKS.find(([, re]) => re.test(link))?.[0] || null;
// Tin nhắn chia sẻ thường kèm chữ, chỉ lấy phần link
function cleanLink(v) {
  const link = String(v || '').match(/https:\/\/[^\s"'<>]+/)?.[0]?.slice(0, 1500) || '';
  if (String(v || '').trim() && !platformOf(link)) throw bad('Hãy dán link sản phẩm của TikTok Shop hoặc Shopee');
  return link || null;
}

module.exports = { platformOf, cleanLink };
