export const DAY = 86400000;
export const day = t => new Date(t + 28800000).toISOString().slice(0, 10);
export const start = d => Date.parse(d + 'T00:00:00+08:00');
export const shift = (d, n) => day(start(d) + n * DAY);
export const minute = t => Math.floor((t - start(day(t))) / 60000);
export const group = d => ['周日', '工作日', '工作日', '工作日', '工作日', '工作日', '周六'][new Date(start(d) + 28800000).getUTCDay()];
export const clock = n => n === 1440 ? '24:00' : String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
export const groups = ['工作日', '周六', '周日'];
export const labels = { morning: '早安', job: '求职', review: '复盘', bed: '睡前' };
export const jobs = [870, 990, 1170];
export const times = { 工作日: 510, 周六: 555, 周日: 570 };
export function num(s) {
    if (/^\d{1,5}$/.test(s))
        return +s;
    s = s.replace(/两/g, '二');
    const a = '零一二三四五六七八九';
    if (s.length === 1 && a.includes(s))
        return a.indexOf(s);
    if (/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(s)) {
        const [x, y] = s.split('十');
        return 10 * (x ? a.indexOf(x) : 1) + (y ? a.indexOf(y) : 0);
    }
    return NaN;
}
export function time(s, period = '') {
    const m = /^(上午|早上|中午|下午|晚上)?([\d一二两三四五六七八九十零]+)(?::(\d\d)|[点时](半|[\d一二三四五六七八九十零]+)?分?)$/.exec(s);
    if (!m)
        return NaN;
    let h = num(m[2]), mm = m[4] === '半' ? 30 : num(m[3] || m[4] || '0');
    const p = m[1] || period;
    if (['下午', '晚上', '中午'].includes(p) && h < 12)
        h += 12;
    if (h > 23 || mm > 59)
        return NaN;
    return h * 60 + mm;
}
export const dateOf = (s, d) => !s || s === '今天' ? d : s === '明天' ? shift(d, 1) : s === '昨天' ? shift(d, -1) : s === '前天' ? shift(d, -2) : Number.isFinite(start(s)) && day(start(s)) === s ? s : null;
export const units = { 事项: '次', 投递: '份', 初聊: '个', 回复: '个', 面试邀请: '个', 学习: '分钟', 算法: '道', 运动: '次', 运动分钟: '分钟' };
