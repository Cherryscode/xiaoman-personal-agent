'use strict';
// Pure candidate generator. No clock, I/O, account, storage or delivery authority.
const MIN = 60000;
const day = t => Math.floor((t + 8 * 60 * MIN) / (1440 * MIN));
const kinds = ['animation', 'fiction', 'fun', 'phone-break'];
const study = /教程|课程|公开课|网课|课堂|面试|求职|简历|实习|考研|备考|备课|讲解|教学|教你|教我|学习|编程|算法|论文|科研|代码|开发|数学|英语|单词|知识点|科普|制作|剪辑|建模|原理|实践|培训|如何|怎么做|分析|研究|python|java|rag\b|agent|llm|深度学习|机器学习|大模型|全栈|前端|后端|设计模式/iu;
function classify(e) {
    // e.site must already be verified by the trusted reader, never from a title.
    if (e.site !== 'bilibili' || e.foreground !== true || e.active !== true ||
        e.excluded !== false || e.learning === true || e.playing === false)
        return null;
    const title = typeof e.title === 'string' ? e.title.normalize('NFKC').trim() : '';
    if (title.length > 512 || study.test(title))
        return null;
    if (e.device === 'phone') {
        // A foreground app does not establish what is being watched.
        return 'phone-break';
    }
    if (e.device !== 'pc' || e.videoPage !== true || e.playing !== true)
        return null;
    if (/沙雕动画|沙雕动漫/u.test(title))
        return 'animation';
    if (/小说推文|小说解说|漫画解说|有声小说|漫剧|爽文合集/u.test(title))
        return 'fiction';
    if (/搞笑合集|搞笑集锦|整活合集|爆笑集锦/u.test(title))
        return 'fun';
    return null;
}
// One trusted device, ordered intervals [start, end) in epoch milliseconds.
// Null kind means an explicit break (background, AFK, study, unknown, etc.).
const thresholds = Object.freeze({ phone: 20, pc: 30 });
function session(rows, now, device) {
    if (!['phone', 'pc'].includes(device) || !Array.isArray(rows) ||
        !Number.isSafeInteger(now) || now <= 0)
        return null;
    let first, last, kind;
    let previous = 0;
    for (const row of rows) {
        if (!row || row.device !== device)
            return null;
        const { start, end } = row;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
            start < previous || end <= start || end > now)
            return null;
        previous = end;
        if (day(start) !== day(now) || !kinds.includes(row.kind) ||
            (device === 'phone') !== (row.kind === 'phone-break')) {
            first = last = kind = undefined;
            continue;
        }
        if (last !== start)
            first = start;
        last = end;
        kind = row.kind;
    }
    if (last === undefined || now - last > 6 * MIN)
        return null;
    const minutes = Math.floor((last - first) / MIN);
    if (minutes < thresholds[device])
        return null;
    return { device, kind, minutes, observedAt: last };
}
function candidate(rows, now, device, gate = {}, mode = 'strict') {
    // Always require explicit results from the existing scheduler, even in preview.
    if (!gate || gate.trialActive !== true || gate.careAllowed !== true ||
        gate.quiet !== false || gate.conflict !== false || gate.sourceHealthy !== true ||
        gate.careUsed !== 0 || !Number.isInteger(gate.totalUsed) ||
        gate.totalUsed < 0 || gate.totalUsed >= 7)
        return null;
    const s = session(rows, now, device);
    if (!s)
        return null;
    let text = 'B 站看了好一会儿啦，要不要歇歇眼睛？';
    if (device === 'pc' && mode === 'inference') {
        const row = rows.at(-1);
        if (!row || !Number.isSafeInteger(row.afkMinutes) || row.afkMinutes < 0 ||
            !Number.isSafeInteger(row.activeMinutes) || row.activeMinutes < 1 ||
            row.activeMinutes + row.afkMinutes < Math.floor((row.end - row.start) / MIN) - 1 ||
            row.afkMinutes + row.activeMinutes > Math.ceil((row.end - row.start) / MIN) + 1)
            return null;
        text = row.afkMinutes > 0
            ? 'B 站那边响了好一会儿啦。还在看吗？歇歇眼睛呀。'
            : 'B 站那边一直有声音，还在看吗？要不要歇歇眼睛？';
        if (gate.goals === 'pending' && gate.playful)
            text = 'B 站那边还有声音，休息够了吗？要不要回来学十分钟呀 😏';
        if (gate.goals === 'done')
            text = '今天目标完成啦。要是还在看，记得歇歇眼睛哦。';
        return { ...s, slot: 'care', text, inference: true, afkMinutes: row.afkMinutes, activeMinutes: row.activeMinutes };
    }
    if (device === 'phone')
        text = gate.goals === 'done'
            ? '今天的目标都完成啦，安心放松吧。眼睛也要休息一下哦。'
            : gate.playful === true ? '哟，手机上 B 站开了好一会儿啦，歇歇眼睛，看看远处？👀' : '手机上 B 站开了好一会儿啦，歇歇眼睛？';
    else if (gate.playful === true && gate.goals === 'pending') {
        text = ({
            animation: '沙雕动画先看到这儿？换你上场，学十分钟嘛。😏',
            fiction: '主角都升级啦，你也来学十分钟？😼',
            fun: '笑够了没呀？换换脑子，学十分钟嘛。'
        })[s.kind];
    }
    else if (gate.goals === 'done')
        text = '今天的目标都完成啦，放松一会儿也好，记得歇歇眼睛。';
    else if (gate.goals === 'pending')
        text = '这条看完，咱们先学十分钟？';
    // Slot is shared with random care. Host must use its own atomic ledger and
    // re-evaluate before sending. Never queue this candidate for future delivery.
    return { ...s, slot: 'care', text };
}
module.exports = { classify, session, candidate, thresholds };
