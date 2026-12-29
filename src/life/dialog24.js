import { randomBytes, createHash } from 'node:crypto';
import { day, minute, clock, shift, start, units } from './time.js';
import { score, weekly24, habitReport, explain24, safeTitle, planText, unit, label } from './growth24.js';
import { totals } from './rules.js';
const M = 60000, hash = s => createHash('sha256').update(s).digest('hex');
export function schema24(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS pa24_turn (id TEXT PRIMARY KEY,at INTEGER,op TEXT);
 CREATE TABLE IF NOT EXISTS pa24_usage (at INTEGER,kind TEXT,ok INTEGER,ms INTEGER,input INTEGER,output INTEGER,hit INTEGER,creation INTEGER);
 CREATE TABLE IF NOT EXISTS pa24_out (id TEXT PRIMARY KEY,at INTEGER,kind TEXT,signature TEXT,news TEXT);
 CREATE TABLE IF NOT EXISTS pa24_review (person TEXT PRIMARY KEY,seq INTEGER,until INTEGER,stamp INTEGER,digest TEXT);`);
}
const secret = /https?:|密码|密钥|卡号|支付|余额|转账|财务|记账|验证码|消费|账单|收藏|记忆|(?:\d[ -]?){10}|[a-zA-Z0-9_-]{32}/i;
export function route24(text, a, share, plan, leisure) {
    if (!text?.trim() || text.length > 460 || secret.test(text) || share || leisure || plan && !['invalid', 'finish', 'create', 'task'].includes(plan.op))
        return false;
    if (['finish', 'create', 'task'].includes(plan?.op) || !a || a.op === 'hint' || a.op === 'suggest')
        return true;
    return a.op === 'save' && ['fact', 'plan'].includes(a.kind);
}
const stamp = r => ({ ref: r.ref, type: r.kind, title: label(r), key: r.key, n: r.n ?? r.target, d: r.d, at: r.at == null ? undefined : clock(r.at), state: r.state });
const changes = (db) => db.prepare('SELECT coalesce(max(seq),0) v FROM changes').get().v;
export function context24(life, now) {
    const d = day(now), rows = life.rows(now);
    const refs = rows.filter(r => r.pa24 && r.d >= shift(d, -1) && r.d <= shift(d, 7) && ['plan', 'fact'].includes(r.kind) && r.state !== '取消' && safeTitle(label(r)) && !secret.test(label(r))).slice(-16).map((r, i) => ({ ...r, ref: i + 1 }));
    const yesterday = score(rows, shift(d, -1));
    return { refs, rows, seq: changes(life.db), data: { time: d + ' ' + clock(minute(now)), yesterday: yesterday.value, saved: refs.map(stamp),
            commitments: rows.filter(r => !r.pa24 && r.kind === 'plan' && r.state === '待办' && r.d === d).map(r => r.at == null ? '未定时任务' : clock(r.at)).slice(0, 6) } };
}
const verbs = { plan: '计划', fact: '成果', start: '开始，约半小时后回访', done: '完成', edit: '调整', drop: '取消', correct: '纠正成果', small: '试五分钟后回访', quiet: '每天避开前后15分钟', allow: '取消时段避让', forget: '清除习惯观察，保留原始记录' };
function require24(ok) { if (!ok)
    throw Error('review'); }
function normalize(q, ctx, now) {
    require24(Array.isArray(q.items) && q.items.length && q.items.length <= 8);
    const d = day(now), refs = new Set(), items = [];
    for (const x of q.items) {
        const type = x.type;
        require24(Object.hasOwn(verbs, type));
        const change = ['edit', 'start', 'done', 'drop', 'correct'].includes(type);
        const old = change ? ctx.refs.find(r => r.ref === x.ref) : null;
        if (change) {
            require24(old && old.kind === (type === 'correct' ? 'fact' : 'plan') && !refs.has(old.id) && old.state !== '完成');
            refs.add(old.id);
        }
        const offset = x.offset ?? null;
        require24(offset == null || Number.isInteger(offset) && offset >= -1 && offset <= 7);
        const date = offset == null ? old?.d ?? d : shift(d, offset);
        let at = type === 'edit' ? old.at : null;
        if (x.at != null && x.at !== '') {
            require24(/^([01]\d|2[0-3]):[0-5]\d$/.test(x.at));
            at = Number(x.at.slice(0, 2)) * 60 + Number(x.at.slice(3));
        }
        if (type === 'quiet')
            require24(at != null);
        if (['quiet', 'forget', 'allow'].includes(type)) {
            items.push({ type, at });
            continue;
        }
        const key = old?.key ?? x.key ?? '事项', title = old && type !== 'edit' ? label(old) : x.title || old?.title || key;
        require24((Object.hasOwn(units, key) || key === '事项') && safeTitle(title) && !secret.test(title));
        let n = x.n ?? (type === 'edit' ? old.target : null);
        if (type === 'fact' && key === '事项' && n == null)
            n = 1;
        if (['small', 'start', 'done', 'drop'].includes(type))
            n = null;
        if (['small', 'start', 'done', 'drop'].includes(type))
            at = null;
        require24(n == null || Number.isSafeInteger(n) && n >= 0 && n <= (['学习', '运动分钟'].includes(key) ? 1440 : 10000));
        if (type === 'fact' || type === 'correct')
            require24(n != null && date <= d && (!at || date < d || at <= minute(now)));
        if (type === 'plan' || type === 'edit')
            require24(date >= d && (n == null || n > 0) && (at == null || start(date) + at * M > now));
        if (type === 'small' || type === 'start')
            require24(date === d && (!old || old.d === d));
        if (type === 'done')
            require24(old.d <= d);
        if (type === 'correct')
            require24(old.d === date);
        if (['done', 'start', 'drop'].includes(type))
            require24(old.d === date);
        const mode = x.mode === 'set' ? 'set' : 'add';
        const conflict = type === 'plan' && [...ctx.rows, ...items].some(r => (r.kind === 'plan' || r.type === 'plan') && r.state !== '取消' && r.d === date && r.at === at && r.title === title) || type === 'fact' && [...ctx.rows, ...items].some(r => (r.kind === 'fact' || r.type === 'fact') && r.key === key && r.d === date && (r.n === n || mode === 'set' || r.mode === 'set'));
        items.push({ type, key, title, n, d: date, at: at ?? null, mode, conflict, id: old?.id, ref: old?.ref });
    }
    require24(items.filter(x => ['plan', 'small'].includes(x.type)).length <= 4);
    return items;
}
function display(x) {
    const date = x.d ? x.d.slice(5) + ' ' : '';
    return verbs[x.type] + ' ' + date + (x.at == null ? '' : clock(x.at) + ' ') + (x.title || '') + (x.n != null ? ' · ' + (x.type === 'fact' ? (x.mode === 'set' ? '全天累计' : '新增') : '') + (x.key === '运动分钟' ? '运动' : x.key) + x.n + unit(x.key) : '') + (x.conflict ? '（可能重复或覆盖累计）' : '');
}
function commit(life, items, ctx, now) {
    const db = life.db, rows = ctx.rows.slice();
    for (const x of items) {
        if (x.type === 'quiet' || x.type === 'allow') {
            life.setSetting('pa24_quiet', x.type === 'allow' ? '-1' : x.at, now);
            continue;
        }
        if (x.type === 'forget') {
            life.setSetting('pa24_forget', now, now);
            continue;
        }
        const old = rows.find(r => r.id === x.id), fact = ['fact', 'correct'].includes(x.type);
        const id = x.id || (fact ? 'C-' : 'P-') + randomBytes(4).toString('hex').toUpperCase();
        require24(old || !db.prepare('SELECT 1 FROM changes WHERE id=?').get(id));
        const { d, occurred, available, received, order, version, ref, id: omit, ...base } = old || {};
        let date = d ?? x.d, when = occurred ?? now;
        let body = { ...base, pa24: true, source: 'owner_confirmed', kind: fact ? 'fact' : 'plan', key: x.key };
        if (fact) {
            if (!old)
                when = x.at != null ? start(x.d) + x.at * M : start(x.d) + minute(now) * M;
            Object.assign(body, { topic: x.title, n: x.n, mode: old?.mode ?? x.mode, actualAt: old?.actualAt ?? x.at });
        }
        else if (['plan', 'small', 'edit'].includes(x.type)) {
            if (old) {
                const started = old.started || old.d < day(now) || old.at != null && start(old.d) + old.at * M <= now || totals(rows, old.d).values[old.key] != null;
                require24(!started || x.d === old.d || x.d > old.d && old.state !== '完成');
                body.adjusted = true;
                body.locked = !!started;
                if (started && x.d > old.d) {
                    const preserved = { ...base, adjusted: true, locked: true, state: '取消', due: null, postponed: true };
                    db.prepare('INSERT INTO changes(id,business,received,available,occurred,body) VALUES(?,?,?,?,?,?)').run('P-' + randomBytes(4).toString('hex').toUpperCase(), old.d, now, now, old.occurred, JSON.stringify(preserved));
                }
                body.postponed = x.d > old.d || x.at != null && old.at != null && x.at > old.at;
                if (started && old.d === x.d) {
                    body.floor = Math.max(old.floor || 0, old.target || 0);
                    require24(!body.floor || x.n > 0);
                }
            }
            date = x.d;
            const small = x.type === 'small';
            Object.assign(body, { title: x.title, target: x.n, at: small ? null : x.at, state: small ? '进行中' : '待办', due: small ? now + 5 * M : x.at == null ? null : start(date) + x.at * M, small });
            if (small)
                body.started = now;
            if (body.due != null)
                require24(body.due > now && day(body.due) === date);
        }
        else if (x.type === 'start') {
            body.started = now;
            body.state = '进行中';
            body.due = now + 30 * M;
            require24(day(body.due) === date);
        }
        else if (x.type === 'drop') {
            body.state = '取消';
            body.due = null;
            body.adjusted = true;
            body.locked = !!(old.started || old.d < day(now) || old.at != null && start(old.d) + old.at * M <= now || totals(rows, old.d).values[old.key] != null);
        }
        else if (x.type === 'done') {
            body.state = '完成';
            body.doneAt = now;
            body.due = null;
        }
        db.prepare('INSERT INTO changes(id,business,received,available,occurred,body) VALUES(?,?,?,?,?,?)').run(id, date, now, now, when, JSON.stringify(body));
        if (old)
            rows.splice(rows.indexOf(old), 1);
        rows.push({ ...body, id, d: date, occurred: when, order: old?.order ?? changes(db) });
        if (fact && ['学习', '运动分钟'].includes(x.key))
            require24(totals(rows, date).values[x.key] <= 1440);
    }
}
export function dialogue(override, clockNow = Date.now) {
    const sessions = new Map();
    let queue = Promise.resolve();
    async function turn(life, person, m, check) {
        const now = clockNow(), db = life.db;
        if (person !== life.owner || typeof check !== 'function' || check() !== true || typeof m?.text !== 'string' || !route24(m.text) || !m.key || !Number.isSafeInteger(m.time) || now - m.time > 120000 || m.time > now + 5000)
            return null;
        const id = hash(JSON.stringify([person, m.key]));
        if (db.prepare('SELECT 1 FROM pa24_turn WHERE id=?').get(id) || db.prepare('SELECT 1 FROM inbox WHERE hash=?').get(id))
            return false;
        const ctx = context24(life, now), state = sessions.get(person), prior = state?.expires > now && state.seq === ctx.seq ? state : null;
        if (typeof override !== 'function')
            throw Error('Inject a model adapter');
        const model = override;
        const input = { ...ctx.data, text: m.text, previous: prior?.previous, draft: prior?.items?.map(({ id, at, d, ...x }) => ({ ...x, offset: d ? Math.round((start(d) - start(day(now))) / 86400000) : 0, at: at == null ? undefined : clock(at) })), question: prior?.question };
        let q;
        try {
            q = await model('understand', input, check);
        }
        catch {
            return prior ? '这一轮没核实，先保留草稿，不会提交。' : null;
        }
        if (!q || check() !== true)
            return false;
        if (!prior && ['confirm', 'cancel'].includes(q.op) && db.prepare('SELECT 1 FROM pa24_review WHERE person=?').get(person))
            return '没有可直接确认的生活草稿。请重新核对内容。';
        if (prior && q.op !== 'confirm' && q.op !== 'draft')
            prior.interrupted = true;
        if (['start', 'done', 'drop', 'edit', 'correct'].includes(q.op) && q.items?.length && q.items.every(x => x.type === q.op))
            q.op = 'draft';
        if (prior?.items?.length === 1 && ['small', 'start', 'done'].includes(prior.items[0].type) && q.op === 'draft' && q.items?.length === 1 && q.items[0]?.type === prior.items[0].type && q.items[0]?.ref === prior.items[0].ref && q.items[0]?.title === prior.items[0].title) {
            q = { op: 'confirm', items: [] };
        }
        let op = q.op;
        if (prior && op === 'chat' && prior.items?.length === 1 && ['small', 'start', 'done'].includes(prior.items[0].type))
            prior.interrupted = true;
        if (op === 'hold' && prior?.items) {
            // Do not extend expiry or let a bare affirmation commit after a pause.
            prior.interrupted = true;
            return '先不提交，草稿留到 ' + clock(minute(prior.expires)) + '。要继续时再一起核对。';
        }
        if (!['today', 'score', 'week', 'habit', 'why', 'draft', 'ask', 'cancel', 'confirm'].includes(op) || (['confirm', 'cancel'].includes(op) && !prior)) {
            if (prior)
                prior.interrupted = true;
            return null;
        }
        let items, approval = false;
        if (op === 'draft') {
            if (prior)
                prior.interrupted = true;
            if (!q.items?.length)
                return null;
            if (!Array.isArray(q.items) || q.items.length > 8 || q.items.some(x => !x || typeof x !== 'object'))
                return '这次没提取准，没有提交。';
            // A time-only edit cannot silently discard unrelated achievement candidates.
            const facts = input.draft?.filter(x => x.type === 'fact') || [];
            if (facts.length && q.removeFacts !== true && q.items.every(x => x.type === 'plan') && input.draft.some(x => x.type === 'plan'))
                q.items.unshift(...facts);
            if (prior?.previous?.length && !prior.items || q.items.some(x => x.type === 'fact' || x.type === 'correct') || prior?.items && op === 'draft' && !prior.items.every(x => x.type === 'start' && q.items.some(y => y.ref === x.ref && y.type === 'done'))) {
                const audit = async () => await model('audit', { ...input, proposal: q.items }, check);
                try {
                    const verdict = await audit();
                    if (verdict.valid !== true) {
                        if (!prior?.items && q.items.every(x => x.type === 'fact')) {
                            op = 'ask';
                            q = { op, question: '这些是你本人已经完成的成果吗？先不记录。' };
                        }
                        else {
                            q = await model('repair', { ...input, proposal: q.items, reason: verdict.reason }, check);
                            if (q.op !== 'draft' || !q.items?.length || (await audit()).valid !== true) {
                                op = 'ask';
                                q = { op, question: '有些信息没核对上，先不保存。能再说说成果和安排吗？' };
                            }
                        }
                    }
                }
                catch {
                    return '还没核对完，先不提交。';
                }
            }
            if (op === 'draft')
                try {
                    items = normalize(q, ctx, now);
                }
                catch {
                    op = 'ask';
                    q = { op, question: '对象、数量或时间还没对齐，能再说具体一点吗？没有保存。' };
                }
        }
        if (op === 'confirm') {
            if (!prior.items || !prior.delivered || prior.interrupted || prior.stamp > m.time || prior.d !== day(now) || q.items?.length || /[?？]|不|别|取消|暂缓|等等|先停|改|如果|假如|算了/.test(m.text)) {
                if (prior.items) {
                    prior.envelope = m.key;
                    prior.delivered = false;
                    prior.interrupted = /[?？]|不|别|取消|暂缓|等等|先停|改|如果|假如|算了/.test(m.text);
                    return '我再核一下这份生活草稿：\n' + prior.items.map(display).join('\n') + '\n确定全部保存吗？';
                }
                return '信息还没补全，先不记。';
            }
            try {
                approval = (await model('verify', { question: prior.question, proposal: prior.items.map(display), text: m.text }, check)).approve === true;
            }
            catch { }
            if (!approval) {
                prior.interrupted = true;
                return '这次没提交。要保存的是这份吗？\n' + prior.items.map(display).join('\n');
            }
        }
        const at = clockNow(), d = day(at);
        if (check() !== true || at - m.time > 120000 || day(now) !== d)
            return false;
        db.exec('BEGIN IMMEDIATE');
        try {
            require24(changes(db) === ctx.seq);
            if (!db.prepare('INSERT OR IGNORE INTO pa24_turn VALUES(?,?,?)').run(id, at, op).changes) {
                db.exec('ROLLBACK');
                return false;
            }
            let reply, next = prior;
            if (q.soft === true)
                life.setSetting('pa24_soft', at + 3 * 3600000, at);
            if (op === 'draft' || op === 'ask') {
                const question = items ? '就按这份生活草稿全部保存吗？' : safeTitle(q.question) && !secret.test(q.question) ? q.question : '你想安排哪件事呀？';
                next = { envelope: m.key, delivered: false, items: items ?? prior?.items, previous: [...(prior?.previous || []), m.text].slice(-2), question, d, stamp: at, seq: ctx.seq, expires: at + 600000, interrupted: !items };
                const fingerprint = hash(JSON.stringify(next.items || []));
                db.prepare('INSERT OR REPLACE INTO pa24_review VALUES(?,?,?,?,?)').run(person, ctx.seq, next.expires, at, fingerprint);
                reply = (q.soft ? '今天先照顾好自己，咱们少排点。\n' : '') + (items ? '先核一下，尚未保存。\n' + items.map((x, i) => (i + 1) + '. ' + display(x)).join('\n') + '\n' + (items.some(x => x.type === 'plan' && x.at == null) ? '没定时间的先不提醒。需要提醒的话，可以告诉我几点。' : '') : '') + question;
            }
            else if (op === 'confirm' || op === 'cancel') {
                if (approval) {
                    require24(at < prior.expires && db.prepare('DELETE FROM pa24_review WHERE person=? AND seq=? AND stamp=? AND until>? AND digest=?').run(person, ctx.seq, prior.stamp, at, hash(JSON.stringify(prior.items))).changes === 1);
                    commit(life, prior.items, ctx, at);
                }
                else
                    db.prepare('DELETE FROM pa24_review WHERE person=?').run(person);
                next = null;
                reply = approval ? '好啦，核对过的 ' + prior.items.length + ' 项已保存。' + (prior.items.some(x => x.type === 'small') ? '先试五分钟，忙着就不打扰啦。' : '') : '好，这份草稿放下啦。';
            }
            else {
                if (prior)
                    prior.interrupted = true;
                if (op === 'today')
                    reply = ctx.rows.filter(x => x.kind === 'plan' && x.d === d && x.state !== '取消').map(x => x.state + ' ' + planText(x)).join('\n') || '今天还没确认安排。要一起排一下吗？';
                if (op === 'score') {
                    const date = q.offset === -1 ? shift(d, -1) : d, s = score(ctx.rows, date);
                    reply = date + ' ' + s.line + ' ' + s.basis + '。按有效项等权，每项最高100%，未报不计。';
                }
                if (op === 'week')
                    reply = weekly24(ctx.rows, d);
                if (op === 'habit')
                    reply = habitReport(life, at);
                if (op === 'why')
                    reply = explain24(life, at);
            }
            db.exec('COMMIT');
            if (next) {
                sessions.set(person, next);
                const timer = setTimeout(() => { if (sessions.get(person) === next)
                    sessions.delete(person); }, Math.max(1, next.expires - at));
                timer.unref?.();
            }
            else
                sessions.delete(person);
            return reply;
        }
        catch {
            db.exec('ROLLBACK');
            sessions.delete(person);
            return '记录或时间有变化，这次没有提交。请重新核对。';
        }
    }
    const run = (...args) => { const work = queue.then(() => turn(...args)); queue = work.catch(() => { }); return work; };
    run.delivered = (person, key, status) => {
        const task = sessions.get(person);
        if (task && task.envelope === key && status === 'confirmed')
            task.delivered = true;
    };
    return run;
}
