import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
export const categories = ['个人资料与偏好', '人物及关系', '生活事件', '物品和文件位置', '待办及承诺', '实习求职', '学习进度', '收藏'];
export const digest = value => createHash('sha256').update(String(value)).digest('hex');
const clean = value => value.normalize('NFKC').trim().replace(/^[\s，,：:。]+|[\s。！!？?]+$/gu, '');
const comparable = value => value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const secret = /(?:api[\s_-]*(?:key|密钥)|密[码钥]|口令|验证码|访问令牌|access[\s_-]*token|client[\s_-]*secret|bearer\s+|-----BEGIN|\b(?:sk|sk-proj)-[A-Za-z0-9_-]{8,}|[A-Za-z0-9+/=_-]{40,})/iu;
const idPattern = /\bM-[A-F0-9]{12}\b/iu;
const extractId = text => text.match(idPattern)?.[0].toUpperCase();
const trimQuotes = s => s.trim().replace(/^[「“"『]|[」”"』]$/gu, '');
// Only narrow read-only questions. Mutation targets always keep their full text.
function questionText(text) {
    const parts = text.split(/[\r\n。！？!?；;]+/u).map(s => s.replace(/^[\s①②③④⑤⑥⑦⑧⑨⑩\d.、)）]+/u, '').trim()).filter(Boolean);
    const questions = parts.filter(s => /^(?:请问[，,\s]*)?(?:我的|我把|我叫|我喜欢|你还记得|你记得)/u.test(s) && /(?:在哪里|在哪儿|在哪|放哪|位置|叫什么|名字|偏好|进度|收藏|待办)/u.test(s));
    return questions.length === 1 ? questions[0] : text;
}
function queryTerms(text) {
    return comparable(text.replace(/请|小满|帮我|帮忙|查一下|查询|查找|搜索|查看|关于|有关|你还|是否|能不能|告诉我|记得|记住|记忆|记录|所有|全部|最近|我的|我把|有什么|哪里|在哪儿|在哪里|在哪|放哪儿|放哪|放在|位置|是什么|是谁|谁是|什么时候|时候|怎么样|如何|叫什么名字|什么名字|叫什么|名字|什么|吗|呢|呀|啊|了|的|有哪[些个]|哪些/gu, '').replace(/^[你我]+/u, ''));
}
function inferCategory(content) {
    if (/放在|位于|位置|抽屉|柜子|文件路径/u.test(content))
        return categories[3];
    if (/实习|求职|简历|招聘|面试|投递|offer|BOSS/iu.test(content))
        return categories[5];
    if (/学到|学完|学习|课程|第.*[章节课]|项目进度/u.test(content))
        return categories[6];
    if (/歌单|歌曲|音乐|动漫|番剧|收藏|视频|电影/u.test(content))
        return categories[7];
    if (/承诺|答应|待办|要做|记得做|截止|提醒/u.test(content))
        return categories[4];
    if (/师兄|师姐|同学|朋友|同事|室友|认识|关系/u.test(content))
        return categories[1];
    if (/喜欢|偏好|不喜欢|我叫|生日|习惯/u.test(content))
        return categories[0];
    return categories[2];
}
export function parse(text) {
    const raw = text.trim();
    const t = clean(raw.replace(/^小满[，,\s]*/u, '').replace(/^请[，,\s]*/u, ''));
    if (/^(?:记忆帮助|长期记忆帮助|怎么使用记忆)$/u.test(t))
        return { action: 'help' };
    if (/^(?:记忆状态|长期记忆状态)$/u.test(t))
        return { action: 'status' };
    const add = t.match(/^(?:请)?帮我记住(?:[，,：:\s]+|$)([\s\S]*)$/u)
        ?? t.match(/^(?:请)?帮我记住([\s\S]+)$/u);
    if (add) {
        let content = clean(add[1]);
        let category;
        const label = content.match(/^[【\[]([^】\]]+)[】\]]\s*([\s\S]*)$/u);
        if (label) {
            if (!categories.includes(label[1]))
                return { action: 'invalid', message: `分类请选择\n${categories.join('、')}` };
            category = label[1];
            content = clean(label[2]);
        }
        return { action: 'create', content, category: category ?? inferCategory(content) };
    }
    const update = t.match(/^(?:请)?(?:帮我)?(?:修改|更新|更正)(?:一下)?(?:记忆|记录)?\s*([\s\S]+?)\s*(?:改为|改成|更新为|更正为|[：:])\s*([\s\S]+)$/u)
        ?? t.match(/^(?:请)?把(?:记忆|记录)?\s*([\s\S]+?)\s*(?:改为|改成|更新为|更正为)\s*([\s\S]+)$/u);
    if (update)
        return { action: 'update', query: clean(trimQuotes(update[1])), content: clean(trimQuotes(update[2])) };
    const del = t.match(/^(?:请)?(?:帮我)?(?:删除|删掉|忘掉|忘记|移除)(?:一下)?(?:关于)?\s*([\s\S]+)$/u);
    if (del) {
        let q = clean(del[1]).replace(/^(?:记忆|记录)\s*/u, '').replace(/(?:这条|那条|相关|的)?(?:记忆|记录)$/u, '');
        return { action: 'delete', query: clean(trimQuotes(q)) };
    }
    if (/^(?:请)?(?:帮我)?(?:修改|更新|更正|删除|删掉|忘掉|忘记)(?:记忆|记录)/u.test(t))
        return { action: 'invalid', message: '请明确目标，例如“修改记忆 M-编号 改为 新描述”或“删除记忆 M-编号”。' };
    if (/^(?:列出|查看|查询|显示)?(?:我的)?(?:全部|所有|最近)?(?:长期)?记忆(?:列表)?$/u.test(t)
        || /^(?:你)?(?:还)?记住(?:了)?(?:我)?(?:哪[些个]|什么)$/u.test(t))
        return { action: 'list' };
    if (/^(?:帮我)?(?:查看|查询|搜索|查找|查一下)(?:一下)?(?:记忆|记录|收藏|待办|学习进度|求职记录)/u.test(t)
        || /^(?:查看|查询)\s*M-/iu.test(t)
        || /(?:在哪里|在哪儿|在哪|放哪|放到哪里|是谁|谁是|你还记得|你记得|我的.*(?:位置|偏好|进度|收藏|待办)|我叫什么|我喜欢什么|我的名字)/u.test(t)) {
        return { action: 'search', query: t };
    }
    return { action: 'chat' };
}
export const HELP = `只在你明确说“帮我记住”时新增。普通聊天不会写入个人记忆库。\n\n新增：帮我记住，我把蓝色笔记本放在书桌左侧。\n查询：我的蓝色笔记本在哪里？\n列表：查看全部记忆\n查看原文：查看记忆 M-编号\n修改：修改记忆 M-编号 改为 我把蓝色笔记本放在书包内袋。\n删除：删除记忆 M-编号\n状态：记忆状态\n\n可选分类用【分类名】，例如“帮我记住【学习进度】学完了 Agent 第八阶段”。\n待办只记录，不会自动设提醒。`;
export class Memory {
    constructor() {
        this.db = new DatabaseSync(':memory:');
        const version = this.db.prepare('PRAGMA user_version').get().user_version;
        if (![0, 1].includes(version)) {
            this.close();
            throw new Error('Unsupported memory schema');
        }
        this.db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY, category TEXT NOT NULL, content TEXT NOT NULL,
        original TEXT NOT NULL, created_at TEXT NOT NULL, source_time TEXT NOT NULL,
        source TEXT NOT NULL, updated_at TEXT NOT NULL,
        last_edit_original TEXT, last_edit_source TEXT, last_edit_source_time TEXT
      );
      CREATE TABLE IF NOT EXISTS operations (event_hash TEXT PRIMARY KEY, action TEXT NOT NULL, record_id TEXT NOT NULL);
      PRAGMA user_version=1;`);
    }
    close() { this.db?.close(); this.db = undefined; }
    records() { return this.db.prepare('SELECT * FROM memories ORDER BY created_at DESC,id').all(); }
    search(query) {
        const id = extractId(query);
        if (id)
            return this.db.prepare('SELECT * FROM memories WHERE id=?').all(id);
        if (/(?:我叫什么|我的名字|我的姓名)/u.test(query))
            return this.records().filter(row => /我叫|名字|姓名|名叫/u.test(row.content));
        const terms = queryTerms(query);
        if (terms.length < 2)
            return [];
        // Literal Chinese bigrams provide explainable local retrieval without an embedding provider.
        const units = [...new Set(Array.from({ length: terms.length - 1 }, (_, i) => terms.slice(i, i + 2)))];
        return this.records().map(row => {
            const content = comparable(row.content);
            const haystack = content + comparable(row.category);
            const exact = content.includes(terms);
            const score = units.filter(u => haystack.includes(u)).length / units.length;
            return { row, score: exact ? 2 : score };
        }).filter(r => r.score >= 0.65).sort((a, b) => b.score - a.score).map(r => r.row);
    }
    render(row, full = false) {
        const time = new Date(row.created_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
        const content = full || row.content.length <= 800 ? row.content : row.content.slice(0, 800) + '…（用编号查看完整记录）';
        return `${row.id} · ${row.category}\n${content}\n记录于 ${time}（北京时间），来源为本地示例。`
            + (row.updated_at !== row.created_at ? `\n已于 ${new Date(row.updated_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} 修改。` : '')
            + (full ? `\n首次原文\n${row.original}` + (row.last_edit_original ? `\n最近修改原文\n${row.last_edit_original}` : '') : '');
    }
    handle(message) {
        if (!message || typeof message.text !== 'string' || !message.source || !message.event || !Number.isFinite(message.time))
            throw new Error('Invalid input');
        const intent = parse(message.text);
        if (intent.action === 'chat')
            return null;
        if (intent.action === 'help')
            return HELP;
        if (intent.action === 'invalid')
            return intent.message;
        if (intent.action === 'status')
            return `长期记忆库在线，共 ${this.db.prepare('SELECT COUNT(*) AS n FROM memories').get().n} 条。\n本示例使用内存库。不会自动记录闲聊或设置提醒。`;
        if (intent.action === 'list') {
            const all = this.records();
            return all.length ? `共 ${all.length} 条，以下显示最近 20 条，可按关键词查询。\n\n${all.slice(0, 20).map(r => this.render(r)).join('\n\n')}` : '长期记忆库中还没有记录。';
        }
        if (intent.action === 'search') {
            const results = this.search(questionText(intent.query));
            return results.length ? `找到 ${results.length} 条可能相关的记录，以下是原记录内容。\n\n${results.slice(0, 10).map(r => this.render(r, !!extractId(intent.query))).join('\n\n')}` : '没有找到匹配的长期记忆，我不知道。可换一个原文关键词，例如“查询记忆 蓝色笔记本”。';
        }
        if (message.text.length > 6000 || intent.content?.length > 4000)
            return '这条内容太长，未写入。请把每条记忆控制在 4000 字以内。';
        if (secret.test(message.text))
            return '这条请求可能包含密钥、密码、验证码或令牌，未写入个人记忆库。请勿在聊天里发送凭据。';
        if (intent.action === 'create' && !intent.content)
            return '请在“帮我记住”后面写明需要保存的内容。';
        if (intent.action === 'update' && !intent.content)
            return '没有提供新的描述，未修改。';
        const hash = digest(message.event);
        const previous = this.db.prepare('SELECT * FROM operations WHERE event_hash=?').get(hash);
        if (previous)
            return previous.action === 'delete' ? `已处理过该删除请求（${previous.record_id}），没有再次执行。` : `该请求已处理过（${previous.record_id}），没有重复写入。`;
        let target;
        if (intent.action !== 'create') {
            const terms = queryTerms(intent.query);
            if (!extractId(intent.query) && (terms.length < 2 || /^(?:这条|那条|上一条|刚才|全部|所有|记忆|记录)$/u.test(terms)))
                return '请提供记录编号或明确关键词。为避免误删误改，不接受“这条”“上一条”或批量目标。';
            const found = this.search(intent.query);
            if (found.length !== 1)
                return found.length ? `匹配到多条，尚未修改或删除。请用记录编号指定一条。\n\n${found.slice(0, 10).map(r => this.render(r)).join('\n\n')}` : '没有找到匹配的长期记忆，未修改或删除。';
            target = found[0];
        }
        const now = new Date().toISOString();
        const when = new Date(message.time).toISOString();
        // Source has pseudonymous fingerprints only. Never store bot credentials or chat transcripts here.
        const source = JSON.stringify({ platform: 'demo', channel: 'local', event: hash, sender: digest(message.source.sender), chat: digest(message.source.chat) });
        const id = target?.id ?? `M-${randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
        this.db.exec('BEGIN IMMEDIATE');
        try {
            if (intent.action === 'create')
                this.db.prepare('INSERT INTO memories(id,category,content,original,created_at,source_time,source,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(id, intent.category, intent.content, message.text, now, when, source, now);
            if (intent.action === 'update')
                this.db.prepare('UPDATE memories SET content=?,updated_at=?,last_edit_original=?,last_edit_source=?,last_edit_source_time=? WHERE id=?').run(intent.content, now, message.text, source, when, id);
            if (intent.action === 'delete')
                this.db.prepare('DELETE FROM memories WHERE id=?').run(id);
            this.db.prepare('INSERT INTO operations VALUES (?,?,?)').run(hash, intent.action, id);
            this.db.exec('COMMIT');
        }
        catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
        if (intent.action === 'delete') {
            return `已从个人长期记忆库删除 ${id} 及其原文。\n`;
        }
        const row = this.db.prepare('SELECT * FROM memories WHERE id=?').get(id);
        return `${intent.action === 'create' ? '已记住' : '已修改'}\n${this.render(row)}` + (row.category === categories[4] ? '\n这只是记录，尚未设置提醒。' : '');
    }
}
