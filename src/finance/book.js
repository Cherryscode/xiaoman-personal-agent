import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';
import { DAY, day, shift, valid, labels, money, category, sensitive, normalize, amountOf, parsePart, datePrefix, cents, looks } from './parse.js';
import { report, balance, line, sum } from './stats.js';
export const hash = s => createHash('sha256').update(s).digest('hex');
const linked = { refund: 'expense', repay: 'borrow', collect: 'lend' };
const code = () => randomBytes(4).toString('hex').toUpperCase();
const safeLimit = 99999999999;
const query = [
    [/^(?:财务状态|财务概览|我的财务|收支情况|财务总结|记账状态)$/, 'status'],
    [/^(?:查看|查一下|查询)?(?:我|我的)?(?:现在|当前)?(?:可支配)?余额(?:多少|还有多少|是多少)?$|^(?:我)?(?:现在|目前)?(?:还剩|还有|剩下|有)多少钱$/, 'balance'],
    [/^(?:我)?(?:今天|今日)(?:我)?(?:消费|支出|开销|花了|花费|一共花了)(?:多少|多少钱|了多少)?$/, 'today'],
    [/^(?:我)?(?:本周|这周|这个星期)(?:我)?(?:一共|总共)?(?:消费|账单|支出|花了多少|花了多少钱|消费了多少|支出多少)$/, 'week'],
    [/^(?:我)?(?:本月|这个月|当月)(?:我)?(?:一共|总共)?(?:消费|账单|支出|花了多少|花了多少钱|收支|消费了多少|支出多少)$/, 'month'],
    [/^(?:消费分类|分类统计|消费占比|各类消费|分类消费)$/, 'category'],
    [/^(?:最近|查看最近)(?:十|10)笔(?:消费|支出)$/, 'recent'],
    [/^(?:查看|本月|我的|查询)?收入(?:明细|有多少)?$/, 'income'],
    [/^(?:查看|查询|最近|本月|我的)退款(?:明细)?$/, 'refund'],
    [/^(?:查看|查询|我的)?(?:借款|借贷|借贷往来|欠款|借款记录)$/, 'loan'],
    [/^(?:查看账单|最近十笔|账目明细|查看账目|最近账单)$/, 'ledger'],
    [/^(?:本月|这个月|这月)(?:还剩|还能花|剩余|还可以花)多少(?:钱)?$/, 'remaining'],
    [/每天还能花多少|一天能花多少|每日可用|距离.*生活费.*几天|距离.*生活费.*多少天/, 'average'],
    [/还能撑|能撑几天|撑多久|维持几天|维持多少天|花钱太|花太多|消费预测|日均消费|平均消费|支出预测|撑到|财务复盘/, 'forecast']
];
const clean = s => s.replace(/[?？。！!]+$/, '');
const help = '可以说“初始余额＋实际金额”“午餐＋金额”“本月账单”“最近十笔消费”。修改用“修改上一笔为金额”，退款用“退款金额 对应 F#编号”。';
const settingHelp = '可设置每月生活费、下次生活费到账日期、应急资金、每日预算、每月预算或分类月预算。请写出项目和金额，到账日用年-月-日。';
export class Book {
    constructor(owner = 'demo') {
        const file = ':memory:', init = true;
        const db = this.db = new DatabaseSync(file, { timeout: 5000, allowExtension: false });
        this.owner = owner;
        try {
            db.exec('PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON;PRAGMA temp_store=MEMORY;PRAGMA secure_delete=ON;PRAGMA synchronous=FULL;');
            if (init) {
                db.exec('BEGIN IMMEDIATE');
                db.exec('CREATE TABLE meta(owner TEXT PRIMARY KEY,version INTEGER,rev INTEGER);' +
                    'CREATE TABLE entries(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL,date TEXT NOT NULL,n INTEGER NOT NULL CHECK(typeof(n)=\'integer\' AND abs(n)<=99999999999),category TEXT NOT NULL,note TEXT NOT NULL,ref INTEGER REFERENCES entries(id),once_flag INTEGER NOT NULL,account TEXT NOT NULL DEFAULT \'综合\',target TEXT,photo TEXT,created INTEGER NOT NULL);' +
                    'CREATE INDEX dates ON entries(date,kind);CREATE INDEX refs ON entries(ref);' +
                    'CREATE TABLE actions(seq INTEGER PRIMARY KEY AUTOINCREMENT,before_json TEXT NOT NULL,ids TEXT NOT NULL,at INTEGER NOT NULL);' +
                    'CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);CREATE TABLE aliases(name TEXT PRIMARY KEY,category TEXT NOT NULL);' +
                    'CREATE TABLE seen(key TEXT PRIMARY KEY,at INTEGER NOT NULL);CREATE TABLE pending(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT,until INTEGER,rev INTEGER,token TEXT);');
                db.exec('ALTER TABLE entries ADD COLUMN time TEXT');
                db.prepare('INSERT INTO meta VALUES(?,2,0)').run(owner);
                db.exec('COMMIT');
            }
            const meta = db.prepare('SELECT * FROM meta').get();
            if (meta?.version !== 2 || meta.owner !== owner)
                throw Error('owner mismatch');
        }
        catch (e) {
            db.close();
            throw e;
        }
    }
    close() { this.db.close(); }
    rows() { return this.db.prepare('SELECT *,once_flag AS once FROM entries ORDER BY id').all(); }
    settings() { return Object.fromEntries(this.db.prepare('SELECT * FROM settings').all().map(r => [r.key, JSON.parse(r.value)])); }
    set(k, v) { this.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(k, JSON.stringify(v)); }
    pending(now) { const p = this.db.prepare('SELECT * FROM pending WHERE until>?').get(now); return p ? { ...p, a: JSON.parse(p.body) } : null; }
    ask(a, msg, confirm = true) {
        const token = confirm ? code() : '';
        this.db.prepare('INSERT OR REPLACE INTO pending VALUES(1,?,?,(SELECT rev FROM meta),?)').run(JSON.stringify(a), this.now + 600000, token);
        return msg + (confirm ? '\n尚未写入。10 分钟内回复“确认财务 ' + token + '”，或“取消财务”。' : '');
    }
    clear() { this.db.exec('DELETE FROM pending'); }
    handle(raw, { key, now = Date.now(), sent = now, photo = null, soft = false } = {}) {
        if (!key || !Number.isSafeInteger(sent) || sent > now + 300000 || sent <= 0)
            throw Error('invalid envelope');
        const db = this.db;
        db.exec('BEGIN IMMEDIATE');
        try {
            this.now = now;
            this.sent = sent;
            this.d = day(sent);
            this.today = day(now);
            this.soft = soft;
            const digest = hash(this.owner + '|' + key);
            if (!db.prepare('INSERT OR IGNORE INTO seen VALUES(?,?)').run(digest, now).changes) {
                db.exec('ROLLBACK');
                return { duplicate: true };
            }
            db.prepare('DELETE FROM pending WHERE until<=?').run(now);
            const text = this.process(raw, photo);
            if (text == null) {
                db.exec('ROLLBACK');
                return null;
            }
            db.exec('COMMIT');
            return { text };
        }
        catch (e) {
            db.exec('ROLLBACK');
            throw e;
        }
    }
    process(raw, photo) {
        const s = normalize(raw), q = clean(s), rows = this.rows(), opts = this.settings(), d = this.today;
        const aliases = this.db.prepare('SELECT * FROM aliases ORDER BY length(name) DESC').all();
        const p = this.pending(this.now);
        if (photo) {
            this.clear();
            if (photo.error)
                return photo.error;
            if (photo.item.note && photo.item.kind === 'expense')
                photo.item.category = category(photo.item.note, aliases) || '其他消费';
            return this.propose([photo.item], { photo: true });
        }
        if (sensitive(raw.normalize('NFKC')) || raw.length > 300 || /[\n\r]/.test(raw))
            return '请只发简短用途和金额，不要发卡号、密码、验证码或链接。没有入账。';
        if (/^财务查询/.test(q)) {
            const key = q.replace(/^财务查询:?/, '');
            for (const [re, type] of query)
                if (re.test(key))
                    return report(rows, opts, d, type);
            return '未识别查询项目。可查“财务状态”“我的余额”“本月账单”。没有更改账目。';
        }
        if (/[?？]/.test(s) && /^(?:确认财务|取消财务|修改|撤销|删除|清除|设置|关闭|恢复|开启|忘记|标记|退出|进入|今天已对账|昨天已对账|今天零消费|昨天零消费)/.test(q))
            return '没有进行更改，请用明确指令操作。';
        if (/^(?:进入财务模式|财务模式|开启财务模式|退出财务模式|关闭财务模式)$/.test(q)) {
            const on = !/退出|关闭/.test(q);
            this.set('localMode', on);
            this.clear();
            return on ? '财务模式已开启。示例仅处理模拟输入，发“退出财务模式”恢复普通对话。' : '已退出财务模式。明确的记账指令仍在本地处理。';
        }
        if (/^(?:设置|修改)?预算$/.test(q))
            return settingHelp;
        if (/^(?:设置生活费|设置每月生活费|设置应急资金|设置每日预算|设置每月预算|设置月预算|设置初始余额|初始余额|校正余额|修改上一笔|修改上笔)$/.test(q)) {
            const last = rows.at(-1);
            if (q.startsWith('修改') && !last)
                return '还没有可修改的账目。';
            const prefix = q.startsWith('修改') ? '修改上一笔为' : q === '设置生活费' ? '设置每月生活费' : q.replace('设置初始', '初始');
            return this.ask({ op: 'setvalue', prefix }, (q.startsWith('修改') ? line(last) + '。' : '') + '请直接回复' + prefix.replace(/^设置/, '') + '的金额，或发“取消财务”。', false);
        }
        if (p && !p.token && p.a.op === 'setvalue' && cents(s) != null) {
            this.clear();
            return this.process(p.a.prefix + s, null);
        }
        if (!q || /^(?:帮助|财务帮助|记账帮助|怎么记账)$/.test(q))
            return help;
        if (/^(?:取消财务|取消记账|取消确认|算了|不记了)$/.test(q)) {
            this.clear();
            return '取消啦，没有新增账目。';
        }
        if (/^确认财务/i.test(q)) {
            if (!p?.token || q.toUpperCase() !== '确认财务' + p.token || p.rev !== this.db.prepare('SELECT rev FROM meta').get().rev)
                return '确认编号不匹配或已过期，请重新提交。';
            this.clear();
            const a = p.a;
            if (a.op === 'alias') {
                this.db.prepare('INSERT OR REPLACE INTO aliases VALUES(?,?)').run(a.name, a.cat);
                return '记住啦，以后这个商户归到' + a.cat + '。';
            }
            if (a.op === 'delete')
                return this.erase(a.id);
            if (a.op === 'undo')
                return this.undo();
            if (a.op === 'write')
                return this.commit(a.items, a.edit);
            return '请重新提交。';
        }
        if (/^(?:关闭|恢复|开启)财务(?:调侃|提醒|建议|主动建议)$/.test(q)) {
            const tease = q.endsWith('调侃'), v = !q.startsWith('关闭');
            this.set(tease ? 'tease' : 'advice', v);
            return tease ? '财务调侃已' + (v ? '恢复' : '关闭') + '。' : v ? '已保存建议偏好。本轮财务主动发送仍关闭。' : '财务建议已关闭。';
        }
        if (/^(?:导出账单|备份账本|备份账单|恢复账本|删除全部账目|清空账本)$/.test(q))
            return '演示账本仅在本次进程内有效，不提供文件管理。';
        if (/^(?:设置生活费|设置预算|设置应急资金|设置到账日|预算设置|设置余额|设置月预算|设置每日预算)$/.test(q))
            return settingHelp;
        let m = /^(?:设置|修改)?(?:下次|下一次)(?:生活费)?(?:到账日(?:期)?|到账时间|到账)(?:为|是|改为)?(\d{4})[-年/.](\d{1,2})[-月/.](\d{1,2})日?$/.exec(q);
        if (m) {
            const date = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
            if (!valid(date) || date < d || /[?？]/.test(s))
                return '请给出有效的未来日期。';
            this.set('arrival', date);
            return '下次生活费预计 ' + date + ' 到账，收到后再记收入。';
        }
        if (/^(?:取消|清除).+预算$/.test(q) && category(q)) {
            this.db.prepare('DELETE FROM settings WHERE key=?').run('budget:' + category(q));
            return '已清除此分类预算。';
        }
        if (/^(?:查看预算|预算状态|我的预算)$/.test(q))
            return Object.entries(opts).filter(([k]) => /^(?:daily|monthly|budget:)/.test(k)).map(([k, v]) => (k === 'daily' ? '每日' : k === 'monthly' ? '每月' : k.slice(7)) + ' ' + money(v)).join('\n') || '未设置预算。';
        if (/^(?:清除|取消)(?:每月生活费|下次生活费到账日期|应急资金|每日预算|每月预算)$/.test(q)) {
            const k = ({ '每月生活费': 'allowance', '下次生活费到账日期': 'arrival', '应急资金': 'reserve', '每日预算': 'daily', '每月预算': 'monthly' })[q.slice(2)];
            this.db.prepare('DELETE FROM settings WHERE key=?').run(k);
            return '已清除此项设置。';
        }
        if (/^(?:标记有漏记|存在漏记|有漏记|已补齐账目|漏记已补齐|今天零消费|今天已对账|昨天已对账|昨天零消费)$/.test(q)) {
            if (/对账|零消费/.test(q)) {
                const date = q.startsWith('昨天') ? shift(d, -1) : d;
                if (q.includes('零消费') && rows.some(r => r.kind === 'expense' && r.date === date))
                    return '这天已有支出，请先核对。';
                this.set('closed:' + date, true);
                return date + ' 已标记为本人核对过。';
            }
            this.set('gaps', !q.includes('补齐'));
            return '已更新漏记状态。';
        }
        m = /^(?:设置|修改|设定|我的)?(每月生活费|月生活费|生活费|每月预算|月预算|本月预算|每日预算|每天预算|日预算|应急资金|应急金|预留资金|.{1,12}预算)(?:为|是|设置为|改为|设为)?(.+)$/.exec(q);
        if (m && !/[?？]|到账|收到|花了|想|如果|能|剩|转了|给我/.test(s) && !(m[1] === '生活费' && !/^设置|^修改|^设定/.test(q))) {
            const k = m[1], n = cents(m[2]), cat = category(k);
            const key = /生活费/.test(k) ? 'allowance' : /应急|预留/.test(k) ? 'reserve' : /^(每天|每日|日)预算$/.test(k) ? 'daily' : /^(每月|本月|月)预算$/.test(k) ? 'monthly' : cat ? 'budget:' + cat : null;
            if (!key || n == null || n < 0)
                return settingHelp;
            this.set(key, n);
            return '已设置' + k + ' ' + money(n) + '，不会自动记收支。';
        }
        if (/^(?:以后)?[^,]{1,30}(?:都算|归到|归为|算作|算).{1,16}$/.test(q) && !/[?？]/.test(s)) {
            const pair = q.replace(/^以后/, '').split(/都算|归到|归为|算作|算/);
            const cat = category(pair[1] ?? '');
            if (cat && pair[0] && !q.startsWith('这次') && !q.includes(',') && !/\d/.test(q)) {
                return this.ask({ op: 'alias', name: pair[0], cat }, '以后把“' + pair[0] + '”归入' + cat + '吗？');
            }
        }
        if (/^(?:忘记商户|删除商户规则).+/.test(q)) {
            this.db.prepare('DELETE FROM aliases WHERE name=?').run(q.replace(/^(?:忘记商户|删除商户规则)/, ''));
            return '已移除相应规则。';
        }
        if (/^(?:刚才|昨天|上次|今天).*那笔.*(?:记了吗|记过吗|入账了吗)/.test(q)) {
            const date = q.startsWith('昨天') ? shift(d, -1) : d;
            const last = rows.findLast(r => r.date === date);
            return last ? '当天最近记录是 ' + line(last) + '。请核对是否指这笔。' : '当天还没找到记录。';
        }
        if (/如果|假如|想买|计划买|打算|准备买|要买|能买|可以买|这个东西要|买完|假设|预算够|买得起/.test(q)) {
            const a = amountOf(q.replace('一个', '个'));
            if (a && a.n > 0) {
                this.ask({ op: 'price', n: a.n }, '', false);
                return report(rows, opts, d, 'buy', a.n);
            }
            if (p?.a.op === 'price' && q.includes('买完'))
                return report(rows, opts, d, 'buy', p.a.n);
            return '这是计划，不入账。告诉我预计金额，可以先试算。';
        }
        for (const [re, type] of query)
            if (!(p?.a.op === 'direction' && /^(收入|支出|收款|退款|借款)$/.test(q)) && re.test(q))
                return report(rows, opts, d, type);
        if (/[?？]|没发生|未完成|没到账|没收到|没给|取消了|付款失败|交易失败|待收款|未支付|付款失败|支付失败|待支付|未付款|已取消|想|可能|明天|后天|下周|下个月|假如|是否|如果|不要记|不记账|不入账|还没|没买|没花|没付|准备|计划|打算|预计|预估|差不多|大概|听说|要花|将要|打算|报价|标价|原价|值不值|能不能|多少钱|该不该|值多少|会不会|等会|待付款|退款中|退款申请|申请退款|还没到账/.test(s))
            return '这笔没有入账。确定发生后，请告诉我用途和实际金额。';
        if (p && !p.token && p.a.op !== 'price') {
            const a = p.a;
            if (a.op === 'amount') {
                const n = cents(q.replace(/^(?:金额|是|花了|改为)/, ''));
                if (n > 0)
                    return this.propose([{ ...a.item, n, missing: false }], { photo: !!a.item.photo });
            }
            if (a.op === 'link') {
                const r = /^(?:对应|原单|关联)?[Ff]#(\d+)$/.exec(q);
                if (r)
                    return this.propose([{ ...a.item, ref: +r[1] }], { photo: !!a.item.photo, confirm: true });
            }
            if (a.op === 'purpose' && q.length <= 30 && !/\d|[元块]|撤销|修改|删除|余额/.test(q)) {
                const cat = category(q, aliases);
                if (cat || /^(?:用途|备注|买了|其他)/.test(q))
                    return this.propose([{ ...a.item, note: q, category: cat || '其他消费', purpose: false }], { confirm: true, photo: !!a.item.photo });
                return '请用“用途＋简短说明”补充这一笔，或发“取消财务”。';
            }
            if (a.op === 'direction' && /^(?:收入|支出|自有转账|借入|借出|还款|收款|退款)(?:[^\d]{0,20})$/.test(q)) {
                const r = /^(收入|支出|自有转账|借入|借出|还款|收款|退款)(.*)$/.exec(q);
                const kind = Object.keys(labels).find(k => labels[k] === r[1]);
                if (!a.item.n)
                    return '请把方向、对象和金额写在同一条消息里。';
                const note = r[2] || a.item.note || '';
                if (['borrow', 'lend'].includes(kind) && !note)
                    return '请补充往来对象简称和金额。';
                return this.propose([{ ...a.item, direction: false, kind, note, category: kind === 'expense' ? category(note, aliases) || '其他消费' : kind === 'income' ? '收入' : kind === 'refund' ? '退款' : kind === 'transfer' ? '自有转账' : '借贷往来', purpose: kind === 'expense' && !note }], { confirm: true, photo: !!a.item.photo });
            }
        }
        if (q === '撤销修改') {
            const action = this.db.prepare('SELECT before_json FROM actions ORDER BY seq DESC LIMIT 1').get();
            if (!action || !JSON.parse(action.before_json).length)
                return '上次不是修改，未撤销账目。';
        }
        if (/^(?:撤销上一笔|撤销上笔|撤销记账|撤销上次记账|撤销修改|撤销上一次记账)$/.test(q))
            return this.undo();
        m = /^(?:删除账目|删除账单|删除交易|删除)[Ff]#(\d+)$/.exec(q);
        if (m) {
            const r = rows.find(x => x.id === +m[1]);
            return r ? this.ask({ op: 'delete', id: r.id }, '确定永久删除 ' + line(r) + ' 吗？该操作会清除撤销历史。') : '没有这笔。';
        }
        m = /^(?:刚才那笔记错了,?应该是|修改上一笔(?:金额)?(?:为|成|改为)?|上一笔(?:改成|改为|应该是)|修改[Ff]#(\d+)(?:金额)?(?:为|改为|改成))(.+)$/.exec(q);
        if (m) {
            const r = m[1] ? rows.find(x => x.id === +m[1]) : rows.at(-1);
            if (!r)
                return '找不到要改的那笔。';
            const n = cents(m[2]);
            if (n != null)
                return this.propose([{ ...r, n }], { edit: r.id });
            if (m[2].startsWith('备注') && m[2].length <= 38)
                return this.propose([{ ...r, note: m[2].slice(2) }], { edit: r.id });
            return '请给出正确的金额，或使用“修改上一笔为备注＋说明”。';
        }
        m = /^(?:这次.*?算|上一笔(?:改分类为|分类改为|算)|[Ff]#(\d+)改分类为)([^,]+)(?:,不算.+)?$/.exec(q);
        if (m) {
            const cat = category(m[2], aliases), r = m[1] ? rows.find(x => x.id === +m[1]) : rows.findLast(x => x.kind === 'expense');
            if (!cat || r?.kind !== 'expense')
                return '请明确要更正的支出编号和分类。';
            return this.propose([{ ...r, category: cat }], { edit: r.id, confirm: true });
        }
        if (/^(?:标记上一笔为一次性|上一笔是一次性大额)$/.test(q)) {
            const r = rows.at(-1);
            return r?.kind === 'expense' ? this.propose([{ ...r, once: true }], { edit: r.id }) : '请检查上一笔支出。';
        }
        if (/^(?:这个|那个|昨天他|今天他|昨天她|今天她|他|她|同学|室友|朋友|小王|家人|爸妈|别人)|(?:吗|么|呢|吧)$|^今天要|要付|要充|提醒我|提醒一下|帮我买|考虑买|预计|成本价|大约|大致|待确认|想要|正在|未付|暂未|还未|可能|已撤销|消费失败|不小心说|例子/.test(q) && !/还我|还给我|给了我|给我转了/.test(q))
            return '没有入账，请确认是你已完成的交易。';
        if (/^(?:帮我记住|记忆|收藏|分享|转发|删除记忆|请记住|记住)|(?:听说|他说|她说|例如|举例|示范|测试|报价|售价|没消费|没有花|没有买|我不|不要|别人|朋友买|他买|她买|朋友花|他花|她花|可能要|需要花|准备花)/.test(q))
            return '没有记账，也没有写入长期记忆。';
        if (/^(?:设置|取消|修改|校正|清除|预留|下次|下个月|每个月|每月|每日|每天)/.test(q) && !/校正|实际余额|设置(?:初始|初始可支配)?余额/.test(q))
            return '请明确要设置的项目或要修改的编号，没有入账。';
        const parts = q.replace(/,备注[:：]?([^,]{1,24})$/, '备注$1').replace(/,帮我校正一下$/, '校正').replace(/,帮我校正$/, '校正').replace(/,帮我校正一下/, '校正').split(/[,;、。]/).filter(Boolean);
        if (parts.length > 12 || !parts.length || /\d,\d/.test(q))
            return '请分开写清每笔用途，金额不要用千位逗号。';
        let date = this.d;
        const items = parts.map((part, i) => {
            const x = parsePart(part, date, aliases);
            if (i === 0 && x.date)
                date = x.date;
            return x;
        });
        if (items.some(r => r.error))
            return items.find(r => r.error).error;
        return this.propose(items);
    }
    propose(items, { edit = null, confirm = false, photo = false } = {}) {
        const rows = this.rows(), r = items[0];
        if (items.length > 1 && items.some(x => x.direction || x.purpose || x.missing || ['adjust', 'open', 'refund', 'repay', 'collect'].includes(x.kind)))
            return '有一笔需要核对。整句尚未入账，请分开发送。';
        if (r.direction)
            return this.ask({ op: 'direction', item: r }, '这笔' + (r.n ? money(r.n) : '') + '是收入、支出、自有转账还是借贷？请补充方向和用途。', false);
        if (r.missing)
            return this.ask({ op: 'amount', item: r }, '这次多少钱呀？' + (this.settings().tease === false || this.soft ? '' : '😏'), false);
        if (r.purpose)
            return this.ask({ op: 'purpose', item: { ...r, kind: 'expense' } }, '这笔' + money(r.n) + '是买什么的呀？', false);
        if (r.kind === 'open' && !edit && rows.some(x => ['open', 'adjust'].includes(x.kind)))
            return '已有余额基准。如果要校正，请发“校正余额＋实际金额”。';
        if (r.kind === 'adjust' && balance(rows) == null)
            return '还没有余额基准，请先设置初始余额。';
        if (linked[r.kind] && !r.ref) {
            const choices = rows.filter(x => x.kind === linked[r.kind] && x.date <= r.date && x.n - sum(rows.filter(y => y.ref === x.id)) >= r.n).slice(-4);
            if (!choices.length)
                return '找不到可关联的原交易，请先补记原支出或借贷，没有入账。';
            return this.ask({ op: 'link', item: r }, '请回复原交易编号，例如 F#' + choices.at(-1).id + '。还没入账。\n' + choices.map(line).join('\n'), false);
        }
        const issue = this.validate(items, edit);
        if (issue)
            return issue;
        const dup = !edit && items.some((x, i) => [...rows, ...items.slice(0, i)].some(y => x.photo && x.photo === y.photo || x.kind === y.kind && x.n === y.n && (x.date === y.date || (photo || y.photo) && Math.abs(startDay(x.date) - startDay(y.date)) <= DAY)));
        if (dup || confirm || photo || items.some(x => x.uncertain) || r.kind === 'adjust' || linked[r.kind] && !edit || items.some(x => x.category === '其他消费') || edit && r.kind === 'open') {
            return this.ask({ op: 'write', items, edit }, (r.assumedDate ? '时间不清，暂按发送日，请核对。' : '') + (dup ? '可能重复，请核对是否另记一笔。' : photo ? '截图识别，请核对。' : '请核对。') + '\n' + items.map(x => [x.date, x.time || '', labels[x.kind], x.note, x.category, money(x.n), x.ref ? '对应 F#' + x.ref : ''].filter(Boolean).join(' ')).join('\n'));
        }
        return this.commit(items, edit);
    }
    validate(items, edit) {
        const old = this.rows(), all = old.filter(x => x.id !== edit);
        if (edit && !old.some(x => x.id === edit))
            return '原交易已变化。';
        for (const x of items) {
            if (!Object.hasOwn(labels, x.kind) || !Number.isSafeInteger(x.n) || Math.abs(x.n) > safeLimit || (!['open', 'adjust'].includes(x.kind) && x.n <= 0) ||
                !valid(x.date) || x.date > this.today || typeof x.note !== 'string' || x.note.length > 48 || sensitive(x.note))
                return '请核对日期、金额及简短用途，没有写入。';
            if (x.ref && !linked[x.kind])
                return '只有退款或借贷结清需要关联原单。';
            all.push({ ...x, id: edit ?? undefined });
        }
        for (const x of all.filter(x => linked[x.kind])) {
            const base = all.find(y => y.id && y.id === x.ref);
            if (!base || base.kind !== linked[x.kind] || base.date > x.date || sum(all.filter(r => r.ref === base.id)) > base.n)
                return '原交易不匹配或累计金额超过原交易，未写入。';
        }
        return null;
    }
    save(x, id = null) {
        const args = [x.kind, x.date, x.n, x.category, x.note, x.ref ?? null, +!!x.once, x.photo ?? null, x.created ?? this.now, x.time ?? null];
        if (id) {
            this.db.prepare('UPDATE entries SET kind=?,date=?,n=?,category=?,note=?,ref=?,once_flag=?,photo=?,created=?,time=? WHERE id=?').run(...args, id);
            return id;
        }
        return this.db.prepare('INSERT INTO entries(kind,date,n,category,note,ref,once_flag,photo,created,time) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...args).lastInsertRowid;
    }
    commit(items, edit) {
        const issue = this.validate(items, edit);
        if (issue)
            return issue;
        const rows = this.rows(), before = edit ? rows.filter(r => r.id === edit) : [];
        const ids = items.map(x => this.save(x, edit));
        this.db.prepare('INSERT INTO actions(before_json,ids,at) VALUES(?,?,?)').run(JSON.stringify(before), JSON.stringify(ids), this.now);
        this.db.exec('UPDATE meta SET rev=rev+1');
        this.clear();
        const next = this.rows(), bal = balance(next), r = items[0], settings = this.settings();
        const covered = items.filter((v, i) => next.some(x => ['open', 'adjust'].includes(x.kind) && (x.date > v.date || x.date === v.date && x.id > ids[i]))).length;
        const light = !this.soft && settings.tease !== false && !(bal != null && bal < (settings.reserve ?? 0));
        const head = edit ? '改好啦，' : items.length > 1 ? '已记 ' + items.length + ' 笔，' : r.kind === 'income' && light ? '哟，小金库回血啦！' : light && r.kind === 'expense' && /奶茶/.test(r.note) && next.filter(x => x.kind === 'expense' && x.date === r.date && /奶茶/.test(x.note)).length > 1 ? '又来一杯呀，记好啦，' : '记好啦，';
        const detail = items.length === 1 ? (r.kind === 'expense' ? r.note : labels[r.kind]) + money(r.n) : items.map(x => labels[x.kind] + money(x.n)).join('、');
        return head + detail + '（F#' + ids.join('、F#') + '）。' + (bal == null ? '余额还没设置。' : '当前余额 ' + money(bal) + '。') + (covered ? covered + ' 笔早于余额基准，只更新历史统计。' : '') + (bal != null && bal < 0 ? '先照顾好必要开支，我们慢慢核对。' : '');
    }
    undo() {
        const a = this.db.prepare('SELECT * FROM actions ORDER BY seq DESC LIMIT 1').get();
        if (!a)
            return '还没有可撤销的账目。';
        const ids = JSON.parse(a.ids), before = JSON.parse(a.before_json);
        if (before.length)
            this.save(before[0], before[0].id);
        else {
            const id = ids.pop();
            this.db.prepare('DELETE FROM entries WHERE id=?').run(id);
        }
        if (!before.length && ids.length)
            this.db.prepare('UPDATE actions SET ids=? WHERE seq=?').run(JSON.stringify(ids), a.seq);
        else
            this.db.prepare('DELETE FROM actions WHERE seq=?').run(a.seq);
        this.db.exec('UPDATE meta SET rev=rev+1');
        this.clear();
        return '已撤销' + (before.length ? '修改' : '上一笔') + '，余额 ' + money(balance(this.rows())) + '。';
    }
    erase(id) {
        if (this.db.prepare('SELECT 1 FROM entries WHERE ref=?').get(id))
            return '有退款或借贷结算关联，请先核对关联项。';
        this.db.prepare('DELETE FROM entries WHERE id=?').run(id);
        this.db.exec('DELETE FROM actions;UPDATE meta SET rev=rev+1');
        this.clear();
        return '本地账目已删除。';
    }
}
const startDay = d => Date.parse(d + 'T00:00:00+08:00');
