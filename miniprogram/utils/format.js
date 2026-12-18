const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

/** 分 -> 千分位整数，如 387500 -> "3,875" */
function priceNumber(cents) {
  const yuan = Math.round((Number(cents) || 0) / 100);
  return String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 分 -> "¥3,875" */
function money(cents) {
  return '¥' + priceNumber(cents);
}

/** "2026-11-21 10:30" -> Date（本地时区） */
function parseAppoint(text) {
  if (!text || typeof text !== 'string') return null;
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
}

/** "2026-11-21 10:30" -> "11月21日 周五 10:30"（跨年补年份） */
function dateTime(text) {
  const d = parseAppoint(text);
  if (!d) return text || '';
  const now = new Date();
  const yearPrefix = d.getFullYear() !== now.getFullYear() ? d.getFullYear() + '年' : '';
  return `${yearPrefix}${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function dateShort(text) {
  const d = parseAppoint(text);
  if (!d) return text || '';
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`;
}

function timeShort(text) {
  const d = parseAppoint(text);
  if (!d) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** ISO -> "刚刚/3分钟前/今天 14:20/11月20日" */
function fromNow(iso) {
  if (!iso) return '';
  let then;
  if (typeof iso === 'number') then = new Date(iso);
  else if (/^\d+$/.test(iso)) then = new Date(Number(iso));
  else then = new Date(iso);
  if (isNaN(then.getTime())) return '';
  const now = new Date();
  const diff = now.getTime() - then.getTime();
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + '分钟前';
  const sameDay = then.getFullYear() === now.getFullYear() && then.getMonth() === now.getMonth() && then.getDate() === now.getDate();
  if (sameDay) return `今天 ${pad2(then.getHours())}:${pad2(then.getMinutes())}`;
  const yearPrefix = then.getFullYear() !== now.getFullYear() ? then.getFullYear() + '年' : '';
  return `${yearPrefix}${then.getMonth() + 1}月${then.getDate()}日`;
}

function maskPhone(phone) {
  if (!phone) return '';
  const s = String(phone).replace(/\s/g, '');
  if (s.length !== 11) return s;
  return `${s.slice(0, 3)} **** ${s.slice(7)}`;
}

/** 称呼 + 称谓，避免「王先生先生」 */
function fullName(name, salutation) {
  const n = String(name || '').trim();
  const s = String(salutation || '').trim();
  if (!s) return n;
  if (n.endsWith(s)) return n;
  return n + s;
}

/** 品牌名展示：纯拉丁字母品牌统一大写（xiaomi -> XIAOMI） */
function displayBrand(name) {
  if (!name) return '';
  const s = String(name).trim();
  if (/^[A-Za-z][A-Za-z0-9 .&-]*$/.test(s)) return s.toUpperCase();
  return s;
}

function todayText() {
  const d = new Date();
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`;
}

/** "YYYY-MM-DD" 今天 */
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 手机号输入校验 */
function isValidPhone(v) {
  return /^1[3-9]\d{9}$/.test(String(v || '').trim());
}

module.exports = {
  priceNumber,
  money,
  parseAppoint,
  dateTime,
  dateShort,
  timeShort,
  fromNow,
  maskPhone,
  displayBrand,
  fullName,
  todayText,
  todayISO,
  isValidPhone,
  pad2
};
