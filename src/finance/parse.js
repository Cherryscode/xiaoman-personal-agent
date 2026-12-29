export const DAY = 86400000;
export const day = t => new Date(t + 28800000).toISOString().slice(0, 10);
export const start = d => Date.parse(d + 'T00:00:00+08:00');
export const shift = (d, n) => day(start(d) + n * DAY);
export const valid = d => Number.isFinite(start(d)) && day(start(d)) === d;
export const money = n => n == null ? '未设置' : (n < 0 ? '-' : '') + Math.trunc(Math.abs(n) / 100) + (n % 100 ? '.' + String(Math.abs(n) % 100).padStart(2, '0').replace(/0$/, '') : '') + '元';
const units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
const digits = '零一二三四五六七八九';
function integer(s) {
    if (/^\d{1,9}$/.test(s))
        return Number(s);
    if (!s || !/^[零一二三四五六七八九十百千万]+$/.test(s))
        return NaN;
    if (!/[十百千万]/.test(s))
        return Number([...s].map(x => digits.indexOf(x)).join(''));
    if (/(?:百|千|万)[一二三四五六七八九]$/.test(s))
        return NaN;
    let n = 0, section = 0, k = null, last = 10000;
    for (const x of s) {
        if (digits.includes(x)) {
            if (k)
                return NaN;
            k = digits.indexOf(x);
            continue;
        }
        const u = units[x];
        if (u === 10000) {
            if (n || !section && !k)
                return NaN;
            n = (section + (k || 0)) * u;
            section = 0;
            last = 10000;
        }
        else {
            if (u >= last || !k && u !== 10)
                return NaN;
            section += (k || 1) * u;
            last = u;
        }
        k = null;
    }
    return n + section + (k || 0);
}
const N = '[0-9零〇一二两三四五六七八九十百千万]+';
export const amountRE = new RegExp('[-负]?' + N + '(?:[.点]' + N + ')?(?:[元块圆](?:钱)?(?:' + N + '(?:[毛角](?:' + N + '分?)?|分)?)?|[毛角](?:' + N + '分?)?|分)?', 'gu');
export function cents(input) {
    const s = input.normalize('NFKC').replace(/两/g, '二').replace(/〇/g, '零').replace(/[块圆]/g, '元').replace('元钱', '元').replace('毛', '角').replace('点', '.');
    const m = /^([-负]?)([^元角分.]+)(?:\.(\d{1,2}|[零一二三四五六七八九]{1,2})元?|元(?:([零一二三四五六七八九\d])角?)?(?:([零一二三四五六七八九\d])分?)?|([角分])(?:([零一二三四五六七八九\d])分?)?)?$/.exec(s);
    if (!m)
        return null;
    let value = integer(m[2]) * 100;
    if (m[3])
        value += integer(m[3]) * (m[3].length === 1 ? 10 : 1);
    if (m[6]) {
        if (m[6] === '分' && m[7] || m[6] === '角' && integer(m[2]) > 9)
            return null;
        value = integer(m[2]) * (m[6] === '分' ? 1 : 10) + (m[7] ? integer(m[7]) : 0);
    }
    else if (m[4] || m[5]) {
        if (m[4] && !m[5] && s.endsWith('分'))
            value += integer(m[4]);
        else
            value += (m[4] ? integer(m[4]) * 10 : 0) + (m[5] ? integer(m[5]) : 0);
        if (m[5] && !s.includes('角') && !s.endsWith('分'))
            return null;
    }
    return Number.isSafeInteger(value) && value <= 99999999999 ? (m[1] ? -value : value) : null;
}
export const labels = { open: '初始余额', adjust: '余额校正', expense: '支出', income: '收入', refund: '退款', borrow: '借入', lend: '借出', repay: '还款', collect: '收款', transfer: '自有转账' };
export const rules = [
    ['社交聚餐', /聚餐|请客|社交|聚会|请朋友/], ['零食饮料', /饮料|零食|奶茶|咖啡|可乐|蜜雪冰城|冰淇淋|矿泉水|小吃/],
    ['餐饮', /餐饮|早餐|午餐|晚餐|早饭|午饭|晚饭|吃饭|吃面|饭钱|外卖|食堂|夜宵|餐费|吃了/],
    ['水果', /水果|苹果(?!手机|电脑)|香蕉|橘子|西瓜/], ['住房水电', /住房|房租|水电|电费|水费|租金|物业/],
    ['医疗', /医疗|看病|挂号|医院|买药|药费|医药/], ['日用品', /日用|纸巾|牙刷|洗衣液|洗发水|超市/], ['服装', /衣服|服装|裤子|鞋子|外套|衣裤/],
    ['交通', /交通|打车|地铁|车票|公交|高铁|滴滴|出租车|骑车/], ['AI服务及服务器', /DeepSeek|AI服务|AI中转|中转站|服务器|算力|云主机|OpenAI|ChatGPT|token充值/i],
    ['会员订阅', /会员|订阅|月卡|续费/], ['娱乐游戏', /娱乐|游戏|电影|皮肤|氪金|点券|网吧/],
    ['数码设备', /数码|键盘|耳机|鼠标|手机|电脑|显示器|硬盘/], ['学习资料', /学习|书费|教材|课程|资料|买书|考试|报名费/], ['其他消费', /其他消费|其它消费|其他/]
];
export const category = (s, aliases = []) => aliases.find(a => s.toLowerCase().includes(a.name.toLowerCase()))?.category ?? rules.find(([, r]) => r.test(s))?.[0];
export const normalize = s => String(s ?? '').normalize('NFKC').replace(/[\s￥¥]/gu, '').replace(/[。!！]+$/u, '').replace(/^(?:小满)?(?:请)?(?:帮我)?(?:记账|记一笔|财务记账)?[:：]?/, '');
export const sensitive = s => /密码|验证码|卡号|账号|密钥|口令|(?:\d[ -]?){12}|https?:|[<>@]|bearer|sk-|api.?key|access.?token/i.test(s);
export const financeLike = s => /财务|余额|账单|转来的|转来|汇了|花掉|还剩.*钱|扣款|分类统计|各类消费|查看欠款|最近十笔|忘记商户|上一笔(?:是一次性|为一次性|改|应该是|算|分类)|撤销上笔$|撤销上次记账|还我|还给我|借了|借出|转到|转至|我还给|买个|买一个|用掉|付钱|花太多|花了多少|账目|零消费|漏记|记错了|商户规则|改为备注|算饮料|算学习|费用|我有多少钱|我还有多少钱|花了多少|还可以花|用了多少钱|收到.*钱|转入|消费占比|还能花|本周支出|本月开支|修改上笔|收入|收回欠款|开销|已对账|剩余资金|存钱|撤销修改|确认记账|取消记账|预算|余额|账单|记账|入账|补记.{0,8}[元块]|消费|预算|应急金|应急资金|生活费|零花钱|钱包|收支|支出|收入|付款|支付|转账|退款|借款|还款|借入|借出|收款|报销|理财|存款|工资|薪水|薪资|汇款|借钱|银行卡|花钱|花费|花了|充了|充值|花销|到账|买完|买了|花多少|花得|能撑|撑多久|撑几天|剩多少钱|还有多少钱|剩下.{0,15}[元块]|改分类|撤销上一笔$|修改上一笔|那笔|确认财|取消财|对账|账目|明细|记一笔|付了|开销|钱记|存了|消费分类|大额|还了.{0,8}钱|校正一下|[零〇一二两三四五六七八九十百千万\d][元块毛角圆]|[款钱]包|修改上笔|已补齐账目|转至|自有账户|跨账户|下次到账|预留资金|对账|记.{0,3}钱|以后.+都算|算社交|借给|转给|给我转|[Ff]#\d+|[账帐]本|餐费|日均|财商|钱不够|没钱|手头紧|开支|还剩多少|收了钱|零花|款项|付出|欠款|存了钱|维持几天|维持多少天|每日可用|一天能花|收到了?\d+(?:\.\d+)?$|支出了|[¥￥]/.test(s);
export function looks(raw) {
    const s = normalize(raw);
    return financeLike(s) || /^(?:记账|财务记账|记一笔)/.test(String(raw).trim()) ||
        !!category(s) && (/[\d.]/.test(s) && !/分钟|小时|[点时]钟|道题|天|刷题|统计|学习了|学习目标|学习跟进|收藏|提醒|计划|手机.*多久|手机.*同步/.test(s) || /买|消费|花了|喝了|算饮料|算学习/.test(s)) ||
        /(?:买|花|付|收了|借|转了|还我|给了|实际只剩|一共有).{0,15}[\d零一二两三四五六七八九十百千万]/.test(s);
}
export function datePrefix(s, d) {
    const m = /^(今天|昨天|前天|明天|后天|(?:\d{4}[-/年])?\d{1,2}[-/月]\d{1,2}日?)/.exec(s);
    if (!m)
        return [d, s];
    const key = m[1];
    let date = ({ 今天: d, 昨天: shift(d, -1), 前天: shift(d, -2) })[key];
    if (!date && /^\d/.test(key)) {
        const parts = key.match(/\d+/g);
        if (parts.length === 2)
            parts.unshift(d.slice(0, 4));
        date = parts.map(x => x.padStart(2, '0')).join('-');
    }
    return [date && valid(date) && date <= d ? date : null, s.slice(key.length)];
}
export function amountOf(s) {
    const matches = [...s.matchAll(amountRE)].filter(m => !(/^[一两]$/.test(m[0]) && /^[杯个件本份顿次双瓶张笔台]/.test(s.slice(m.index + m[0].length))) && !(/^(一|十)$/.test(m[0]) && /^(?:共|下|起|样|会|点儿|些|笔|次)/.test(s.slice(m.index + 1))));
    if (matches.length !== 1)
        return null;
    const m = matches[0];
    if (/[.,]\d/.test(s.slice(m.index + m[0].length)) || /[.\d]$/.test(s.slice(0, m.index)))
        return null;
    const n = cents(m[0]);
    return n == null ? null : { n, unit: /[元块角毛分圆]/.test(m[0]), suffix: s.slice(m.index + m[0].length), rest: s.slice(0, m.index) + s.slice(m.index + m[0].length) };
}
export function parsePart(raw, d, aliases = []) {
    let s = raw.replace(/^(?:补记|补录|我刚才|刚才|刚刚|我今天|今天上午)/, x => x.startsWith('我今天') ? '今天' : '');
    const [date, value] = datePrefix(s, d);
    if (!date)
        return { error: '日期无效或还没到，未入账。' };
    s = value.replace(/^(?:中午|上午|下午|晚上|早上|刚才|刚刚)/, '');
    const ref = s.match(/(?:原单|关联|对应)?[Ff]#(\d+)/);
    if (ref)
        s = s.replace(ref[0], '');
    const once = /一次性|偶发大额/.test(s);
    s = s.replace(/一次性|偶发大额/g, '');
    if (/套餐价|预订|仅售|要价|预售|标价|售价|比上|少了|涨到|这款|这台|这件|那款|那件|这种|划不划算|要不要|值吗|值么|得花|贵吗|没付|没扣|优惠价|现价|价格|限时|买不起|买不了|未付|无效|未成功|分钟|小时|秒钟|分秒|分钟数|分之|学分|得分|评分|分数|秒$|折扣|涨价|降价|便宜了|贵了|优惠|售价|标价|报价|价格|价钱|[多少]花了|贵不贵|值不值|合不合适|划算|真贵|太贵|只要|只需|需要|要价|想不想|怎么还|多少钱/.test(s))
        return { error: '看起来是时长、价格或比较，未入账。请写用途和实际金额。' };
    let kind = /初始余额|现在一共有|现在共有|一共有|设置余额|初始可支配余额/.test(s) ? 'open' :
        /校正|实际只剩|实际剩|实际余额/.test(s) ? 'adjust' :
            /退款|退回|退了/.test(s) ? 'refund' :
                /自有转账|自有账户|自己账户|自己的.{0,8}转|(?:微信|支付宝|银行卡|现金)(?:向|转到|转入|转给|转至)(?:微信|支付宝|银行卡|现金)/.test(s) ? 'transfer' :
                    /借给|借出/.test(s) ? 'lend' : /借入|借了.{0,8}给我|向.+借了|找.+借了/.test(s) ? 'borrow' :
                        /我还给|还款|归还给|我还了/.test(s) ? 'repay' : /收回借款|还我|还给我|收回欠款/.test(s) || ref && /收款/.test(s) ? 'collect' :
                            /收入|收到生活费|生活费到账|工资到账|工资发了|给我转了|给了我|收到工资|奖金到账|收到零花钱|生活费收到了/.test(s) ? 'income' : null;
    const a = amountOf(s), rest = a?.rest ?? s;
    let note = rest.replace(/^(?:我又|又|我)?(?:刚才)?(?:买了|买|吃了|喝了)?(?:[一个杯件本份顿双瓶张台]+)?/, '').replace(/(?:花了|付了|支出|消费了?|买了|扣了|充了|支付成功|支付了?|扣款成功|付款成功|付款|用了|总共|共计|一共|花|实付)/g, '').replace(/[，,。;：:]/g, '').trim();
    const cat = category(rest, aliases);
    if (/^(?:我)?(?:刚刚)?(?:退了|退回)/.test(s) && !/到账|退款|退回了?钱/.test(s))
        return { error: '请确认已经收到退款，再用“退款＋金额＋对应编号”。' };
    if (kind === 'open' && (!/余额|元|块|钱/.test(s) || /收入|支出|消费|买了|花了|付了|借款|到账/.test(s)))
        return { error: '请明确写“初始余额＋金额”。' };
    if (kind === 'income' && /(?:花了|支出|消费|还款|退款|买了)/.test(s))
        return { error: '请把实际收入与消费分开写。' };
    if (!kind && /付给|借|归还|还给|转账|转给|收款|到账|转了|收到/.test(s))
        return { direction: true, n: a?.n, date };
    if (!kind && (cat || /支付成功|扣款成功|付款成功|付了|扣了|花了|买了|支出|消费|实付|支付了|充了/.test(s)))
        kind = 'expense';
    if (!kind)
        return { error: '请说明是收入、支出、借贷还是自己账户之间转账，并写明用途和金额。' };
    if (!a) {
        if (!/\d|元|块|角|毛|分/.test(s) && kind === 'expense' && cat)
            return { missing: true, kind, date, note: note.slice(0, 36), category: cat };
        return { error: '金额不明确。请每笔只写一个金额，最多两位小数。' };
    }
    if ((a.n <= 0 && !['open', 'adjust'].includes(kind)) || note.length > 48)
        return { error: '请核对金额和简短用途，未入账。' };
    if (!a.unit && (/^(?:分钟|小时|[个份张台本件次天杯道节瓶人套斤箱公里年月日度点]|gb|ml|pro|plus)/i.test(a.suffix) || /型号|版本|几次|第\d|代$/.test(s)))
        return { error: '请补充实际金额，带上“元”或“块”。' };
    if (kind === 'expense' && (!note || /^(?:东西|一个东西|个东西|这笔|刚刚|花掉|用了|钱|付款|消费|买东西|买了东西|扣款)$/.test(note)))
        return { purpose: true, n: a.n, date };
    if (['borrow', 'lend', 'repay', 'collect'].includes(kind) && !ref && !note.replace(/我|借入|借出|借给|还款|收回借款|收回欠款|了|给/g, ''))
        return { error: '请补充往来对象的简称，或指定原借款 F#编号。' };
    if (kind === 'expense' && /(?:这个东西要|卖价|标价|价格|售价|多少钱|要价|要[零一二三四五六七八九十百千万0-9])/.test(s))
        return { error: '像是在问价格，未入账。' };
    return { kind, date, n: a.n, category: kind === 'expense' ? cat || '其他消费' : kind === 'income' ? '收入' : kind === 'refund' ? '退款' : kind === 'transfer' ? '自有转账' : kind === 'open' || kind === 'adjust' ? '余额调整' : '借贷往来',
        uncertain: kind === 'expense' && (!a.unit && /手机|电脑|耳机|键盘|iPhone|iPad/i.test(s) || !a.unit && !/买了|付了|花了|实付|支付了|扣了|支出|充值|充了/.test(s) && !/(?:早饭|午饭|晚饭|早餐|午餐|晚餐|奶茶|打车|吃饭|餐饮|地铁|公交|咖啡)/.test(s)),
        note: ['open', 'adjust'].includes(kind) ? labels[kind] : note || labels[kind], ref: ref ? Number(ref[1]) : null, once };
}
