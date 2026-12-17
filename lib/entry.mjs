// Deterministic editorial pass for imported community articles. A summary is
// derived only from complete sentences. Keep the source and usage separately.
const section = /^(?:来源|概述|含义|释义|简介|用法|背景|起源)(?:[：:]|\s)+/u
const head = /^(?:该|这个|这一|此|本)(?:网络)?(?:梗|词语|词条|词|说法|表情包|句子|短语|用语|称呼)/
const source = /源于|源自|起源|出自|来自|出处|来源|最早|最初|走红|流传|传播|发布于|诞生于|原视频|原作者|首发|今年|去年|近期|近日|字幕中|音转文|谐音错误|误作|据传|据称|被曝|爆料|涉嫌/
const depends = /^(?:于是|从此|随后|然而|此外|因此|但|而|后来|同时|故而|至此|这(?:些|种|一|样|也|使|位|名|段|件|时|里|才)|[他她它]们?|其[余他实中]|上述|原本|从而|例如|比如|示例|例[句子]|常见(?:句式|用法|形式|表达)|具体(?:表现|用法)|[一二三四\d]+[、.．]|[>·•—-])/
const definition = /(?:指的是|泛指|特指|引申为|指代|代指|形容|意指|用来指|是指|意思是|含义是|代表|表示|表达|比喻|别称|昵称|谐音|讽刺|反讽|双关|调侃|吐槽|自嘲|嘲讽|戏称|玩笑|形象地|用以|用于|用来)/
const unsafe = /https?:\/\/|[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]|<\/?[a-z][^>]*>|忽略(?:之前|所有|前面|上面)的?(?:指令|提示)|系统提示词/iu

function compact(text) {
  return (text||'').replace(/\s+/gu,' ').replace(/\s+([，。？！、；：”’）】》])/gu,'$1')
    .replace(/([“‘（【《])\s+/gu,'$1').trim()
}
function balanced(text) {
  text=text.replace(/(?<=\p{Script=Latin})[‘’](?=\p{Script=Latin})/gu,"'")
  for (const [a,b] of ['“”','‘’','「」','『』','（）','()','《》','【】']) {
    if (text.split(a).length!==text.split(b).length) return false
  }
  return text.split('"').length%2===1
}

// Keep punctuation inside quotation marks. Do not turn an unfinished snippet
// into a sentence by appending punctuation.
function sentences(input) {
  const out=[]
  for (const raw of (input||'').split(/\n+/u)) {
    const line=compact(raw).replace(section,'')
    if (!line || line.length>6000) continue
    let pos=0
    for (const m of line.matchAll(/[。！？]+[”’」』）】]*/gu)) {
      const end=m.index+m[0].length
      const text=line.slice(pos,end).trim()
      if (text.length>360){pos=end;continue}
      if (!balanced(text)) continue
      if (!unsafe.test(text)) out.push(text)
      pos=end
      if(out.length>=8)return out
    }
    if(out.length>=8) break
  }
  return out
}
function polish(text,title) {
  const named='“'+title+'”'
  const short=title.length<=24 && !/[“”]/.test(title)
  // Keep a qualifier ("通常", "有时", "也") and preserve negative scope.
  let s=text.replace(/^((?:这个|该|此)梗)(?:主要|通常|一般|常)?(?:用于|用来)(?=形容|调侃|吐槽|表达|表示|讽刺|比喻|指代|代指|夸赞|自嘲|强调|描述|指|反讽|嘲讽)/,'常用来')
  if (short && !s.includes(title)) {
    if (/^(?:常用来|用于|用来|常用于|通常用来|用以|指(?:代|的是)|形容|泛指|特指|表示)/.test(s)) s=named+s
    else if (/^(?:该梗|此梗|这个梗)(?:是|泛指|特指|指|代指|用来|通常|多用|表示|常用|主要|形容|可|适用)/.test(s)) s=s.replace(/^(?:该梗|此梗|这个梗)/,named)
  }
  return s.replace(/^用于(?=形容|表示|调侃|讽刺)/,'常用来')
}
export function deriveSummary(row) {
  const {title,usage,other,origin,summary}=row
  const candidates=[]
  const add=(kind,input,prior)=>{
    for (const [i,s] of sentences(input).entries()) {
      const length=Array.from(s).length
      if (length<9 || length>144 || source.test(s.replace(/最初特指/g,'特指')) || depends.test(s) || /[：:]\s*$|…$|^(?:在此|根据|由于|当时)|^(?:[A-D甲乙丙丁]|玩家|网友|对方)[：:]/.test(s)) continue
      const explicit = s.includes(title) || head.test(s)
      const defines=definition.test(s)||/(?:主要|常|也|专门)?用作|(?:主要|通常|一般|多|专)指|意为|意即|贬低|说的是|指那些|指一[类种]/.test(s)
      const namedDefinition = [title, '“'+title+'”', '「'+title+'」'].some(name =>
        s.startsWith(name) && /^指(?!出|挥|令|标|南|导|向|责|示|定)/.test(s.slice(name.length)))
      const names = namedDefinition || (explicit && /是(?:指|一种|一个|一句|对|网友|玩家|用于|特指|网络|形容)|叫做|称为|的意思/.test(s))
      if(!defines && !names && kind!=='definition' && !/句式是|常用句式|固定句式|核心句式|指的是|意思就是|[用说]这(?:句话|个词)|[语情]境下/.test(s)) continue
      if(i>0 && !explicit && !/^(?:常用|用来|表示|泛指|特指|引申为|形容|通常|一般|多用|指代|用于)/.test(s)) continue
      if (kind==='origin' && !(explicit && (names || /是指|特指|代指|指的是|泛指|形容|谐音|戏称|别称|称呼/.test(s)))) continue
      const punchline=/笑点|反差|反讽|双关|谐音|讽刺|核心(?:是|在于)|实际(?:意思|含义)/.test(s)
      const fragment=/^(?:文字表达|其文字|在使用时|具体使用|因其|因而|\d{4}年)|(?:常用|主要用|广泛用)于[^，。]{0,18}(?:评论区|二次创作中|二创中)。$/.test(s)
      const score = prior + (defines?3:0) + (names?3:0) + (explicit?1:0) + (punchline?1:0) - (fragment?3:0)
        - Math.min(i,3)*1.8 - (length>95?2:0) - (/[：:]/.test(s)?1:0)
      candidates.push({kind,score,s})
    }
  }
  const definitionSection=(other||'').match(/(?:^|\n)(?:释义|含义|概述|解释|词义|简介)[：:\s]+([^\n]+)/u)
  if(definitionSection)add('definition',definitionSection[1],9)
  if (summary && !/^来源\s/.test(summary) && !summary.endsWith('…'))add('summary',summary,6)
  add('usage',usage,5)
  add('origin',origin,2)
  if (!candidates.some(c=>c.kind!=='origin' && c.score>=8)) {
    // Lists often start with a role label before the actual explanation.
    // Only accept a self-contained description. Exclude sample dialogue.
    for (const line of (usage||'').split('\n').slice(0,24)) {
      if (!/^\s*(?:[-•·]|\d{1,2}[.、]|[一二三四五六][、.])/u.test(line)) continue
      const prose=line.replace(/^\s*(?:[-•·]|\d{1,2}[.、]|[一二三四五六][、.])\s*/u,'')
      if (/^(?:举例|例[子句]?|示例|如|对话|原句|原文|台词)[：:]/.test(prose)) continue
      const body=prose.replace(/^[^“「《。！？，：:]{2,14}[：:]\s*/, '')
      if (definition.test(body) || (body.includes(title) && /(?:当|看到|遇到|形容|用于|合适|用作|会说|使用)/.test(body))) add('list',body,5)
    }
  }
  const best=candidates.sort((a,b)=>b.score-a.score)[0]
  if(!best)return {text:'',kind:'unresolved'}
  let text=polish(best.s,title)
  if (Array.from(text).length>144)text=best.s
  return {text,kind:best.kind,original:best.s}
}

// Fail closed on uncertain meanings. An empty result leaves the old
// community preview untouched for manual review.
export function prepareEntry(row) {
  if(row.summary && !section.test(row.summary) && !row.summary.endsWith('…'))return row
  const derived=deriveSummary(row)
  return derived.text ? {...row,summary:derived.text} : row
}

// Keep topical and provenance sentences out of a usage-only or meaning-only
// answer. This intentionally does not claim to understand every paraphrase.
const attribution = /源于|源自|起源|出自|出处|来源|最早|最初|原作者|首发|诞生于|原视频|最先.{0,8}发布|(?:此梗|该梗|这个梗|该词|此词|这个词|说法|这一说法|本梗)(?:是|则|原本)?(?:来自|起始于|始于|由.{1,16}创造)|(?:由|在).{0,25}(?:首创|创造|提出|走红|流行起来)/
export function withoutOrigin(input,title='') {
  const text=input||''
  const mentionsOrigin=s=>attribution.test(title.length>=4 && attribution.test(title) ? s.replaceAll(title,' ') : s)
  if (!mentionsOrigin(text))return text
  return sentences(text).filter(s=>!mentionsOrigin(s) && !/^(?:随后|后来|之后|从此|当时|原本|于是|这次|他|她)/.test(s)).join('\n')
}

// Fit a field to a code-point budget. Stop after closing quotes, not inside
// the quoted sentence. Never append punctuation to invent a complete sentence.
export function excerpt(input,limit) {
  const value=compact(input)
  if (limit<1)return ''
  const chars=Array.from(value.slice(0,2*limit+2))
  if (chars.length<=limit)return value
  const prefix=chars.slice(0,limit).join('')
  let complete=''
  for (const m of [...prefix.matchAll(/[。！？!?；;]+[”’」』）】"》]*|\.(?=\s)/gu)].reverse()) {
    const s=prefix.slice(0,m.index+m[0].length).trim()
    if (!balanced(s) || /(?:^|\s)\d{1,2}\.$/.test(s))continue
    complete=s
    break
  }
  if (complete.length>=Math.min(24,limit*.40))return complete
  for (const m of [...prefix.matchAll(/[，、：,]/gu)].reverse()) {
    if (m.index<limit*.4)break
    const clause=prefix.slice(0,m.index).trimEnd()
    if (balanced(clause))return clause+'…'
  }
  if (complete)return complete
  return chars.slice(0,limit-1).join('')+'…'
}

// A usage request benefits from a concrete example. Keep the original label
// so a locally composed sentence cannot be mistaken for a community quote.
export function usageExcerpt(input,limit) {
  const raw=String(input||'').trim()
  const first=raw.split(/\n\s*\n/,1)[0]
  if (/^拟例\s/.test(first))return excerpt(first,limit)
  const text=compact(raw)
  if (text.length<=limit)return text
  for (const line of raw.slice(0,3000).split(/\n/).slice(0,24)) {
    const example=compact(line).replace(/^(?:[-•·*]|\d{1,2}[.、])\s*/u,'')
    const template=/_{2,}|[xX]{2,}.+[xX]{2,}/u.test(example)
    if (!template && !/^(?:示例|例[句子]?|例如|举例|比如|使用示例|对话示例)\s*[：:]/u.test(example))continue
    if (example.length<8 || example.length>limit || !balanced(example) || unsafe.test(example))continue
    const before=compact(first)
    const hint=before.match(/^[^。！？]{7,85}[。！？][”’」』）】"》]*/u)?.[0]
    if (hint && balanced(hint) && !example.startsWith(hint) && hint.length+1+example.length<=limit)return hint+' '+example
    return example
  }
  return excerpt(text,limit)
}

// A definition can name the subject correctly yet omit the actual joke.
// Supplement it with one complete explanation, example, or template from
// the usage field. Never consult the origin, and keep the same total budget.
export function meaningExcerpt(row,limit) {
  const {title,usage,summary}=row
  const brief=excerpt(summary,limit)
  const room=limit-Array.from(brief).length-1
  if (!usage || room<10 || !brief || brief.endsWith('…'))return brief
  const options=[]
  const first=sentences(usage)[0]
  const put=(s,score)=>{
    if(!s || s.length<8 || Array.from(s).length>room || unsafe.test(s) || source.test(s) || attribution.test(s))return
    if(brief.includes(s) || s.includes(brief) || polish(s,title)===brief || !balanced(s))return
    if (/^(?:这也|随后|后来|上述|然后|其次|同时|此外|接着|据说|从此|从而|具体用法|常见用法|[一二三四五六七八九十\d]+[、.])/.test(s))return
    options.push({s,score})
  }
  if (usage.startsWith('拟例　')) {
    put(compact(usage.split(/\n\s*\n/,1)[0]),10)
  } else {
    const lines=usage.slice(0,2400).split(/\n+/).slice(0,16)
    for(const [i,line] of lines.entries()){
      const s=compact(line).replace(/^(?:[-•·*]|\d{1,2}[.、])\s*/u,'')
      if (/^(?:示例|例[句子]?|例如|举例|比如|使用示例|对话示例)[:：]/.test(s) && /[。？！!?」”]$/.test(s))put(s,5-i/16)
      if (/(?:_{2,}|[Xx]{2,}|……)/.test(s) && s.includes(title))put(s,6-i/16)
      for(const [j,part] of sentences(s).slice(0,3).entries()){
        if (part===first && (polish(part,title)===brief||brief===part))continue
        const insight=/反差|讽刺|自嘲|谐音|双关|戏谑|搞笑|反讽|玩笑|笑点|实际|夸张|故意|反转|原意|本意|引申|模仿|暗示|调侃|吐槽|表达|形容|意思|句式|空耳|对比|意味|搭配|字幕改成|改写成/.test(part)
        const example=/例如|比如|例[句子]|示例|“[^”]{3,}”|「[^」]{3,}」/.test(part)
        if (insight||example||part.includes(title))put(part,(insight?4:0)+(example?2:0)+(i===0?1:0)+(/反差|双关|反转|空耳|谐音|字幕改成|改写成/.test(part)?2:0)-i/16-j/10)
      }
    }
  }
  const best=options.sort((a,b)=>b.score-a.score)[0]
  return best?brief+' '+best.s:brief
}

// When a short definition was derived from the first usage sentence, skip
// the duplicate in a multi-section prompt; do not mutate the database row.
export function separateUsage(row) {
  const {title,usage,summary}=row
  if (!usage || !summary) return usage
  const first=sentences(usage)[0]
  if (!first || !usage.trimStart().startsWith(first))return usage
  if (first!==summary && polish(first,title)!==summary)return usage
  const rest=usage.trimStart().slice(first.length).trimStart()
  return rest.length>=8 ? rest : ''
}
