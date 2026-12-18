import { originCue, usageCue, meaningCue } from './intent.mjs'
// 只解析本轮用户请求；词条是否存在、是否注入由选择器判断。
export const quote = /「[^」\n]{1,100}」|『[^』\n]{1,100}』|“[^”\n]{1,100}”|《[^》\n]{1,100}》|‘[^’\n]{1,100}’|"[^"\n]{1,100}"/gu
const fields = {
  origin: new RegExp(originCue.source + '|历史|背景|来龙去脉|原作|原梗来自'),
  usage: new RegExp(usageCue.source + '|玩梗|调侃(?!具体)'),
  meaning: /释义|意思|含义|怎么理解|指什么|想表达|什么梗|啥梗/,
  detail: /详细|完整介绍|展开|全部信息|全面介绍|完整词条|长篇/,
}
const deny = /(?<![特区识分告])别(?!人|的|称|只)|(?:不要|不用|无需|无须|不必|不需要|不想|禁止|不许|勿|不再)(?!只)|没(?:有)?让(?:你|大家)|不求|不追溯|不做溯源|不带出处|略去|不提起源|先放一边|不关心|没兴趣|不感兴趣|无关紧要|用不着|没必要|可以省|不[问看讲聊说查提谈]|跳过|略过|忽略|省略|并非|(?<!是)不是(?!不|很懂|太懂|只)/
const restrict = /(?<!不|别|不要|不是|不用)(?:只|仅)(?:说|讲|要|看|问|查|想|需|解释|告诉|给|介绍|谈)/
const query = /解释|问|查|讲|说说|告诉|介绍|什么梗|啥梗|怎么|如何|意思|用法|含义|出处|来历|来源|原始?视频|原片|分别|对比/
const report = /(?:别人|朋友|同事|他|她|对方)(?:之前|刚才)?(?:说|问|要求|让我)/

// 先遮住引语，保留 UTF-16 偏移，避免把标题中的标点或“别说”作为指令。
function clauses(text, quotes) {
  const masked = text.replace(quote, s => ' '.repeat(s.length))
  let start = 0, i = 0
  const parts = masked.split(/(?<=[，,。；;！!？?\n])|(?=而是|但是|不过)|(?<=[处义思法接用源历])(?=只|仅|(?:别|不[用要]).{0,4}(?:出处|来源|起源|用法|例子|意思|含义))|(?<=出处|来历|来源|起源)(?=直接|给我|帮我|教我)/u)
  return parts.map(part => {
    const end = start + part.length
    const raw = text.slice(start, end)
    start = end
    const names = []
    while (quotes[i]?.index < end) names.push(quotes[i++][0].slice(1, -1).trim())
    const cues = Object.keys(fields).filter(key => fields[key].test(part))
    if (!cues.length && (meaningCue.test(part) || /解读|科普/.test(part))) cues.push('meaning')
    const familiar = /(?:听过|了解过|听说过|知道|清楚|讲过|说过|看过|学过|懂)了[。，,！!；;]?$/.test(part)
    const known = familiar || /(?:我|已经|早就|都)(?:都|早就|已经)?(?:知道|了解|懂|清楚)[。，,！!；;]?$/.test(part)
    const modifier = /(?:让|提醒).{0,5}别|别用.{1,6}(?:做|当|举)例|不需要.{0,6}知识|别用其他梗/.test(part)
    const negative = !modifier && (deny.test(part) || known || /甭|没(?:说要|想问|打算|问)|不讨论|不上.{0,4}课|没必要|不举|免(?:了|谈|讲|去|说)|省(?:了|下|掉|去)|撇开|我自己查|先不聊|不展开|不想听/.test(part)) && !/不是.+(?:吗|么)[？?]?$/u.test(part)
    if (negative && /字面(?:意思|含义)/.test(part)) cues.splice(0,cues.length)
    return { raw, part, names, cues, negative, only: !negative && restrict.test(part) }
  })
}

// 序号只能指向唯一的词，不把“第一个字”“第二个人”或偶数列表的“中间”当作目标。
export function resolveReference(text, names) {
  if (names.length < 2) return null
  const part = text.replace(quote, ' ')
  const hits = new Set()
  for (const m of part.matchAll(/第([一二三四五六七八九1-9])(?:个(?!字|人)|句|条|项|种)/gu)) {
    const index = Number(m[1]) || '一二三四五六七八九'.indexOf(m[1]) + 1
    hits.add(names[index - 1])
  }
  if (/前(?:面|边)?(?:那|一)(?:个(?!字|人)|句|条)|首个/.test(part) || (names.length === 2 && /前者/.test(part))) hits.add(names[0])
  if (/(?:最)?后(?:面|边)?(?:那|一)(?:个(?!字|人)|句|条)/.test(part) || (names.length === 2 && /后者/.test(part))) hits.add(names.at(-1))
  if (/中间(?:的|那)?(?:个|句|条|项)/.test(part) && names.length % 2) hits.add(names[(names.length - 1) / 2])
  return hits.size === 1 ? [...hits][0] ?? null : null
}

const source = /标题|评论|署名|正文|弹幕|昵称|落款|配文/
function selectFocus(parts, names) {
  if (names.length < 2) return { focus: null, ambiguous: false }
  const blocked = new Set(), asked = new Set(), selected = new Set()
  for (const p of parts) {
    if (report.test(p.part)) continue
    const indexed = []
    const position = resolveReference(p.part, names)
    if (!p.negative && !p.only && !query.test(p.part) && !/没懂|不懂/.test(p.part) && !(position && !p.names.length && p.part.trim().length <= 6)) continue
    if (position) indexed.push(position)
    const role = p.part.match(source)?.[0]
    if (role && !p.names.length && !position) {
      for (const label of parts) {
        if (label.part.includes(role) && label.names.length === 1) indexed.push(label.names[0])
      }
    }
    if (indexed.length) p.names = indexed
    const group = p.negative ? blocked : indexed.length || p.only ? selected : asked
    for (const name of p.names) group.add(name)
  }
  const candidates = selected.size ? selected : asked.size ? asked : names
  const available = [...candidates].filter(name => !blocked.has(name))
  const focus = available.length === 1 ? available[0] : null
  return { focus, ambiguous: !focus && (blocked.size > 0 || selected.size > 0 ||
    asked.size > 0 || parts.some(p => /分别|各自|谁更|这两个|这俩/.test(p.part) ||
      (p.names.length && /^[\s、和及或跟与，,。！？?!]*$/u.test(p.part)))) }
}

export function parseRequest(text) {
  const quotes = [...text.matchAll(quote)]
  const names = [...new Set(quotes.map(m => m[0].slice(1, -1).trim()))]
  const parts = clauses(text, quotes)
  const target = selectFocus(parts, names)
  const excluded = new Set()
  let positive = '', only = false
  for (const p of parts) {
    // 对另一个词的排除，不应影响目标词的同一字段。
    if (target.focus && p.names.length && !p.names.includes(target.focus)) continue
    if (p.negative && excluded.size && /这俩|这两[个项]|这些/.test(p.part) && !p.cues.length) continue
    if (p.negative && (p.cues.length || (p.names.length && names.length > 1))) {
      for (const key of p.cues) excluded.add(key)
      continue
    }
    if (p.only && p.cues.length) {
      only = true
      positive = ''
    }
    for (const key of p.cues) excluded.delete(key)
    positive += p.raw
  }
  if (positive !== text) positive = positive.trim().replace(/[，,；;]$/u, '')
  return { positive, excluded: [...excluded], ...target, only }
}
