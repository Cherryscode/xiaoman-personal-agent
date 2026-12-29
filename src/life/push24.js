import { day, minute, shift, group, clock, start } from './time.js';
import { totals, breaks, muted, agenda } from './rules.js';
import { planText, score, weekly24, safeTitle, unit } from './growth24.js';
import { weatherLine } from './brief.js';
import { news, headlines, near, fingerprint } from './news24.js';
const M = 60000;
export const enabled24 = life => life.setting('pa24_live') === '1';
export function avoid(life, t) {
    const at = Number(life.setting('pa24_quiet', '-1')), dist = Math.abs(minute(t) - at);
    return at >= 0 && Math.min(dist, 1440 - dist) <= 15;
}
export function due24(life, t) {
    if (!enabled24(life))
        return [];
    return life.rows(t).filter(x => x.pa24 && x.kind === 'plan' && x.d === day(t) && ['待办', '进行中'].includes(x.state) && x.due > 0 && Math.ceil(x.due / M) === Math.floor(t / M) && x.available < x.due);
}
export function coach24(life, t, person, except = '') {
    const items = due24(life, t);
    if (!items.length || minute(t) < 460 || minute(t) >= 1260)
        return;
    const db = life.db;
    if (db.prepare("SELECT 1 FROM xm14_jobs WHERE id<>? AND person=? AND ((state IN ('pending','sending') AND pool='task') OR abs(attempt-?)<900000)").get(except, person, t))
        return;
    const names = items.map(r => safePlan(r) ? r.title : '计划').join('、').slice(0, 70);
    const first = items[0];
    const suggestion = first.state === '进行中' ? (first.small ? '五分钟到啦，想接着做还是歇一会儿？' : '要不要说说进度，还是继续专心做？') :
        ['初聊', '投递'].includes(first.key) ? '先挑一个合适的岗位，怎么样？' : first.key === '运动分钟' ? '先热身两分钟，怎么样？' : first.key === '学习' ? '先打开资料，只看五分钟怎么样？' : '先做最小的一步怎么样？';
    return { text: '「' + names + '」' + suggestion, small: items.every(r => r.small), last: Math.max(...items.map(r => r.available)), key: 'pa24:' + items.map(x => x.version).join('-') };
}
export function allowed24(life, person, t, input, r) {
    if (!enabled24(life))
        return false;
    const rows = life.rows(t), d = day(t), n = minute(t);
    if (person !== life.owner || !input || input.ownPrivate !== true || input.person !== person || !Number.isSafeInteger(input.recent) || input.recent > t ||
        input.refused !== false || input.sleep === 'resting' || input.playerProtected === true || muted(rows, t) || avoid(life, t) ||
        Number(life.setting('leisure15_focusUntil', 0)) > t || breaks(rows, d).some(b => b.from <= n && n < b.end + 15) ||
        rows.some(x => x.kind === 'temp' && x.d === d && x.key === 'busy' && x.from <= n && n < x.at))
        return false;
    const c = r.kind === 'coach' ? coach24(life, t, person, r.id) : null;
    if (r.kind === 'coach' && (!c || r.operation !== 'xm-life14:' + c.key || input.soft && !c.small || input.playerProtected !== false))
        return false;
    if ((r.pool === 'care' || r.kind === 'check_in' || r.kind === 'coach') && (input.activity?.length || input.work === true || rows.some(x => x.kind === 'plan' && x.d === d && x.state === '进行中' && (!x.pa24 || !c || !due24(life, t).some(y => y.id === x.id)))))
        return false;
    if (t - input.recent < 15 * M && !(c?.small && input.recent <= c.last))
        return false;
    if (life.db.prepare('SELECT 1 FROM pa24_review WHERE person=? AND until>?').get(person, t))
        return false;
    if (r.pool === 'care' && (input.playerProtected !== false || !careContext(life, t)))
        return false;
    if (r.kind !== 'coach' && life.db.prepare("SELECT 1 FROM xm14_jobs WHERE id<>? AND attempt>? AND state NOT IN ('skipped','cancelled')").get(r.id, t - 15 * M))
        return false;
    return true;
}
function careContext(life, t) {
    const rows = life.rows(t), today = rows.filter(x => x.d === day(t));
    const plan = today.find(r => r.kind === 'plan' && r.state === '待办');
    const recent = today.findLast(r => r.kind === 'fact' && r.n > 0);
    if (!plan && !recent)
        return;
    const key = plan?.key ?? recent?.key;
    return { task: ['初聊', '投递', '学习', '运动分钟', '运动', '算法'].includes(key) ? key : '当天安排', pending: !!plan,
        favorite: !!plan && !!life.db.prepare("SELECT 1 FROM favorites WHERE state='on' AND coalesce(later,0)<=? AND (purpose LIKE ? OR tags LIKE ?)").get(t, '%' + key + '%', '%' + key + '%') };
}
function safePlan(r) { return safeTitle(r.title) && !/(?:密码|卡号|收入|支付|余额|面试官|手机号|地址|验证码|记账)/.test(r.title); }
export function morning24(life, t, base, soft, list = [], weather = null) {
    const rows = life.rows(t), d = day(t), y = shift(d, -1), s = score(rows, y);
    const today = rows.filter(x => x.kind === 'plan' && x.state === '待办' && x.d === d && safePlan(x)).sort((a, b) => (a.at ?? 1500) - (b.at ?? 1500));
    const old = rows.find(r => r.kind === 'plan' && r.d === y && ['待办', '进行中'].includes(r.state) && safePlan(r) && !today.some(x => x.title === r.title));
    const facts = Object.entries(totals(rows, y).values).filter(([k, v]) => v > 0 && k !== '事项').slice(0, 2);
    const lines = ['☀️ ' + ['早呀', '早上好', '新的一天，早安'][Math.floor(start(d) / 86400000) % 3] + '，' + d.slice(5) + ' 星期' + '日一二三四五六'[new Date(t + 28800000).getUTCDay()] + '。' + weatherLine(weather, t)];
    if (soft)
        lines.push('今天慢慢来，身体和心情都比进度重要。');
    if (today.length)
        lines.push('📋 今天先看这几件事\n' + today.slice(0, 4).map(r => '· ' + planText(r)).join('\n'));
    if (old && !soft)
        lines.push('昨天的「' + old.title + '」还没标完成，仍有需要再接着做。');
    if (s.value != null)
        lines.push('昨天计划完成度 ' + s.line + '。');
    if (facts.length)
        lines.push('昨天' + facts.map(([k, v]) => k + v + unit(k)).join('、') + '，这一点值得夸。');
    if (!soft && s.weak)
        lines.push('今天可以把「' + s.weak.k + '」拆小一点，先做一轮。');
    const issue = base.match(/(?:活动同步|刚才有一项任务|手机活动记录)[^。]+。/g);
    if (issue)
        lines.push(...issue);
    const first = today.find(r => r.at == null || r.at >= minute(t)) || today[0];
    const action = first ? ['投递', '初聊'].includes(first.key) ? '先挑一家最想去的公司，看看岗位要求。' : first.key === '运动分钟' ? '先热身两分钟，怎么样？' : first.key === '学习' ? '打开学习资料，先看一个小节。' : '先给「' + first.title + '」留五分钟准备。' : '挑一件今天最想完成的事，给它留五分钟。';
    if (list.length)
        lines.push(headlines(list));
    lines.push(soft ? '要不要把安排再减一点？' : '💡 ' + action + (today.length ? '想从这一步开始吗？' : '要我陪你排一下今天吗？'));
    return lines.join('\n');
}
export async function prepare24(life, item, now, b, ctx, check, io = {}) {
    if (!enabled24(life))
        return item.text;
    const db = life.db, prev = db.prepare('SELECT * FROM pa24_out WHERE at>?').all(now - 4 * 86400000);
    const soft = b.soft && now - b.recent < 10800000 || Number(life.setting('pa24_soft', 0)) > now;
    if (item.kind === 'morning') {
        let list = [];
        try {
            list = await (io.news || news)(now, prev.flatMap(r => JSON.parse(r.news)));
        }
        catch { }
        item.news = list.map(x => x.sig);
        return morning24(life, now, item.text, soft, list, io.weather);
    }
    if (item.kind === 'job') {
        if (soft)
            return '今天辛苦啦。求职的事量力而行，想先歇一下也好。';
        const rows = life.rows(now), goals = rows.filter(r => r.pa24 && r.d === day(now) && r.kind === 'plan' && ['投递', '初聊'].includes(r.key));
        if (goals.length && goals.every(r => ['取消', '完成'].includes(r.state) || r.due > now || r.target && totals(rows, r.d).values[r.key] >= r.target))
            return null;
        const v = totals(rows, day(now)).values;
        const seed = Math.floor(start(day(now)) / 86400000) % 4;
        const last = item.text.match(/(?:活动同步|刚才有一项任务)[^。]+。/g) || [];
        return (v.投递 > 0 ? '今天已记录投递 ' + v.投递 + ' 份。' : '') + ['挑一家最想去的公司，先读一条要求，怎么样？', '哟，今天要不要拿一份岗位说明，试着对照项目经历？', '只做一小步也算进展。先找一条合适的实习信息？', '改简历和找机会，今天更想先做哪件事？'][seed] + last.join('');
    }
    if (item.kind === 'review') {
        const rows = life.rows(now), s = score(rows, day(now));
        const summary = s.value == null ? '' : '\n计划完成度 ' + s.line + '。';
        return item.text + summary + (group(day(now)) === '周日' ? '\n' + weekly24(rows, day(now)) : '');
    }
    if (item.kind === 'bed')
        return ['今晚先收工吧。手机放远一点，给眼睛放个假。', '快到休息时间了，给明天留点精神呀。', '今天就到这里也挺好。要不要准备洗漱？'][Math.floor(start(day(now)) / 86400000) % 3] + (item.text.match(/(?:活动同步|刚才有一项任务)[^。]+。/g) || []).join('');
    if (item.kind !== 'care')
        return item.text;
    const context = careContext(life, now);
    if (!context)
        return null;
    let line = soft ? '辛苦啦。今天可以轻一点，想聊聊吗？' : context.favorite ? '有一条相关收藏，要一起翻翻吗？' : context.pending ? '要一起把今天的安排拆成更小的一步吗？' : '今天有进展啦，哪一步最让你满意？';
    if (io.model && !soft && life.voice(b.person) === '俏皮') {
        try {
            const q = await io.model('care', context, check);
            if (safeTitle(q.line) && !/[0-9]|昨天|上次|刚才|必须|废|懒|蠢|笨|杂鱼|辜负|只有我|我看|你又|你已经|你刚|别让我|不许|惩罚|愧疚|威胁/.test(q.line) && (q.line.match(/[?？]/g) || []).length <= 1)
                line = q.line;
        }
        catch { }
    }
    const sig = fingerprint(line);
    if (prev.some(r => r.kind === 'care' && near(sig, JSON.parse(r.signature))))
        return null;
    item.signature = sig;
    return line;
}
export function note24(life, item, at) {
    if (!enabled24(life) || !['morning', 'care'].includes(item.kind))
        return;
    life.db.prepare('INSERT OR IGNORE INTO pa24_out VALUES(?,?,?,?,?)').run(item.id, at, item.kind, JSON.stringify(item.signature || []), JSON.stringify(item.news || []));
    life.db.prepare('DELETE FROM pa24_out WHERE at<?').run(at - 7 * 86400000);
}
