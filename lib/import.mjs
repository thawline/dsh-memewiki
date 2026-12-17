import { prepareEntry } from './entry.mjs'

// ---------- HTML → 纯文本 ----------

function 解实体(s) {
  const 字符 = n => n>0 && n<=0x10ffff && !(n>=0xd800 && n<=0xdfff) ? String.fromCodePoint(n) : ''
  return String(s)
    .replace(/&#(\d+);/g, (_, d) => 字符(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => 字符(parseInt(h, 16)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** 行内文本：去标签、`<br>` 转换行、解码实体 */
function 行内(html) {
  return 解实体(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

/** 块级内容：p 段落、ul/ol 列表、blockquote 引用 */
function 转块(html) {
  const 输出 = []
  const 正则 = /<(p|ul|ol|blockquote|pre)[^>]*>([\s\S]*?)<\/\1>/gi
  let m
  while ((m = 正则.exec(html))) {
    const 标签 = m[1].toLowerCase()
    if (标签 === 'ul' || 标签 === 'ol') {
      const 项 = [...m[2].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
        .map((x) => 行内(x[1]).replace(/\s*\n\s*/g, ' ').trim())
        .filter(Boolean)
      if (项.length) 输出.push(项.map((t) => '- ' + t).join('\n\n'))
    } else if (标签 === 'blockquote') {
      const 内 = 转块(m[2]) || 行内(m[2])
      if (内) 输出.push(内)
    } else {
      const 文本 = 行内(m[2])
      if (文本) 输出.push(文本)
    }
  }
  return 输出.join('\n\n')
}

/** Old articles can use h3 instead of h2. Keep subheadings within their parent. */
function 拆节(html) {
  const 节 = []
  const 正则 = /<h2\b/i.test(html)
    ? /<h2\b[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2\b|$)/gi
    : /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3\b|$)/gi
  for (const m of String(html || '').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'').matchAll(正则)) {
    const 标题 = 行内(m[1]).trim()
    const 内容 = (转块(m[2]) || 行内(m[2])).trim()
    if (标题) 节.push({ 标题, 内容 })
  }
  return 节
}

const usage = /^(?:用法|常见用法|使用方法|含义与用法|用法与典型文本|使用场景|使用特点|接法|怎么用|例句|示例|使用示例|用法示例|例子|使用方式与辨义|写法与例子|使用语境与后续玩梗|使用场景与边界|形式与使用|用法与(?:边界|区分|区别|语气|范围|辨析|相关表达)|(?:常见表现|形式|句式)与用法|怎么使用)$/
const origin = /^(?:来源|出处|由来|起源|来源说明|来源与语境|含义与来源|出处与语境|来源与流传|出处来历|出处与含义)$/
const record = /^(?:来源与传播|传播记录|使用记录|早期记录|可核验的传播记录|流行与传播|记录与传播|用法记录|使用记录与语义扩展)$/

// Some entries only document when people used a word. Do not turn an
// attestation into an assertion about the author or first use.
function fieldText(sections) {
  const pick = pattern => [...new Set(sections.filter(s=>pattern.test(s.标题.replace(/[：:]$/u,''))).map(s=>s.内容).filter(Boolean))].join('\n\n')
  const documented=pick(record)
  return {usage:pick(usage),origin:pick(origin)||(documented?'用例记录（不能据此认定首创）：'+documented:'')}
}

// Read archived subsections as a fallback when importing an older database.
// Retain the entire other field, including its notes and references.
export function recoverSections(row) {
  if (!row.other || (row.origin && row.usage))return row
  const sections=[]
  let active
  for (const paragraph of row.other.split(/\n\s*\n/u)) {
    const match=paragraph.match(/^([\p{Script=Han}]{2,14})[：:]?(?:\n|$)/u)
    if (match) {
      active={标题:match[1],内容:paragraph.slice(match[0].length).trim()}
      sections.push(active)
    } else if (active)active.内容=[active.内容,paragraph].filter(Boolean).join('\n\n')
  }
  const fill=fieldText(sections)
  return {...row,origin:row.origin||fill.origin||row.origin,usage:row.usage||fill.usage||row.usage}
}

// Some older entries put a stand-alone 用法 heading inside the 来源 section.
// Split only a full heading and keep the rest of the article, including notes.
export function splitEmbeddedUsage(row) {
  const parts=(row.origin||'').split(/\r?\n[ \t]*用法[：:]?[ \t]*\r?\n/u)
  if(parts.length!==2 || !parts[0].trim() || !parts[1].trim())return row
  const tail=parts[1].split(/\r?\n\s*\r?\n(?=(?:演变|演化|衍生|演化过程)\r?\n)/u)
  const usage=tail.shift().trim()
  const combine=(old,added)=>!added || old?.includes(added)?old:[old,added].filter(Boolean).join('\n\n')
  return {...row,origin:parts[0].trim(),usage:combine(row.usage,usage),other:combine(row.other,tail.join('\n\n').trim())}
}

export function extractEntry(item) {
  const html = String(item.content_html||'').replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
  const sections = 拆节(html)
  // Some entries have a definition before the first heading or no headings.
  const preface = html.split(/<h2\b/i.test(html)?/<h2\b/i:/<h3\b/i,1)[0]
  const lead = 转块(preface) || 行内(preface)
  if (lead && lead!==item.title)sections.unshift({标题:'概述',内容:lead})
  const text = x => typeof x==='string' ? x.trim() : ''
  const join = (x,separator) => Array.isArray(x) ? [...new Set(x.map(text).filter(Boolean))].join(separator) : text(x)
  const title = text(item.title)
  return {
    title,slug:text(item.slug)||title,
    tags:join(item.tags,'、'),
    ...fieldText(sections),
    other:sections.filter(s=>s.标题!=='来源'&&s.标题!=='用法').map(s=>[s.标题,s.内容].filter(Boolean).join('\n')).join('\n\n'),
    summary:text(item.summary),aliases:join(item.aliases,',')
  }
}
export function importEntry(item) {
  const row=prepareEntry(splitEmbeddedUsage(extractEntry(item)))
  // A feed preview is not evidence. Keep the full article and leave a
  // missing definition empty rather than storing an unfinished sentence.
  if (/^来源\s/.test(row.summary) && row.summary.endsWith('…'))row.summary=''
  return row
}
