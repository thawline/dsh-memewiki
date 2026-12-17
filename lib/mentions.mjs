// Build once per dictionary version. Avoid matching short names inside a new
// compound, e.g. a known nickname plus an unknown product suffix.
const leftEdge = /(?:^|[，。？、：！；,;:.!?\s]|看看|想聊|说起|讨论下|聊|提过|打听|安利|捋捋|唠唠|玩一下|学了句|想搞懂|接个|围绕|聊起|好几个|帮我接|带|做|求|了解下|介绍|涉及|说过|提过|聊起|聊到|讨论到|聊到了|看见了|用对了|问问|问下|聊聊|聊下|常说的|这[个句]|那个|关于|轮到|提起|提到|看到|听到|碰到|知道|听过|认识|学学|记下|整理|刚刷到|说的|叫做|叫作|叫的|说到|刷了|发了|发的|回了|丢了|说了|刷着|写着|写的|解释|科普一下|查一下|讲讲|指的|例子|[说查叫是玩学提刷回发套配用拿给把跟借补讲论])(?:[这那]?[一两]?[个句条次声])?$/u
const incidental = /^(?:清楚|表情包|梗|网上|意思|例子|一个|什么|这个|群里|笔记|游戏|时间|问问|东西|用法|聊天|朋友|角色|名字)$/
export const topicMention = hit => hit && (hit.ambiguous || !incidental.test(hit.key))

// Normalize only a candidate, not the surrounding dialogue. Keep punctuation
// and Han characters intact. Distinct entries can share a folded form.
const foldName = x => x.replace(/[Ａ-Ｚａ-ｚ０-９]/gu, c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
  .replace(/[ \t　]+/gu,' ').toLowerCase()

export function makeNameLookup(rows,titles) {
  const folded=new Map()
  const add=(text,title)=>{
    const key=foldName(text)
    if (!key)return
    folded.set(key,folded.has(key) && folded.get(key)!==title ? null : title)
  }
  for(const {title,aliases} of rows) {
    if(title.length>1 && /[a-z0-9Ａ-Ｚａ-ｚ０-９ \t　]/i.test(title))add(title,title)
    for(const value of (aliases||'').split(','))add(value.trim(),title)
  }
  function exact(form) {
    if(titles.has(form))return {key:form,r:1,mode:'exact'}
    const normalized=foldName(form)
    const key=folded.get(normalized)
    if (!key || (titles.has(normalized) && normalized!==key))return null
    const variant=foldName(key)===normalized
    return {key,form,r:variant ? .97 : .94,mode:variant?'normalized':'alias'}
  }
  exact.known=form=>titles.has(form) || folded.has(foldName(form))
  return exact
}
const rightEdge = /^(?:$|[\s，。！？、：,!?;；:…]|是?个?(?:什|啥|怎|咋|如何|哪|指|个梗)|到底|究竟|这[个种句串几条]|这梗|的(?:意思|用法|出处|含义|梗|来源|来历|起源|使用)|(?:这|那)(?:块|事)|被人|的(?:视频|表情包|事|短文|介绍)|里[面的]|有关|我(?:想|可以)|开个玩笑|来写|相关|平常|一般|拿来|用[在做]|[当玩]梗|接[一什个]|造句|给|回[一他她]|可以|在(?:网|群|评|聊)|吗|呢|呀)/u

// Sparse Aho–Corasick trie. Output links point to matched suffixes, so suffix
// lists aren't copied into every node. String offsets below are UTF-16.
function compileMatcher(titles) {
  const node = () => ({ next: null, fail: null, suffix: null, word: null })
  const root = node()
  for (const name of titles) {
    if (Array.from(name).length < 2) continue
    let p = root
    for (const c of name) {
      p.next ??= new Map()
      if (!p.next.has(c)) p.next.set(c, node())
      p = p.next.get(c)
    }
    p.word = name
  }
  const step = (p, c) => {
    while (p !== root && !p.next?.has(c)) p = p.fail
    return p.next?.get(c) || root
  }
  const queue = [root]
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i]
    if (!p.next) continue
    for (const [c, child] of p.next) {
      const fallback = p === root ? root : step(p.fail, c)
      child.fail = fallback
      child.suffix = fallback.word ? fallback : fallback.suffix
      queue.push(child)
    }
  }
  return (text, emit) => {
    let p = root, end = 0
    for (const c of text) {
      end += c.length
      p = step(p, c)
      for (let hit = p.word ? p : p.suffix; hit; hit = hit.suffix) {
        emit(end - hit.word.length, hit.word)
      }
    }
  }
}

export function makeMentions(titles) {
  let matcher
  const scan = (text, emit) => {
    matcher ??= compileMatcher(titles)
    matcher(text, emit)
  }
  // A single posting per distinct initial character in a title. No substring
  // expansion, storage of user messages, or row bodies in either index.
  const contains = new Map()
  for (const name of titles) {
    if (Array.from(name).length < 2) continue
    for (const ch of new Set(name)) {
      if (!contains.has(ch)) contains.set(ch, [])
      contains.get(ch).push(name)
    }
  }
  function find(text) {
    let best = null
    const longest = []
    scan(text, (start, key) => {
      if (!longest[start] || key.length > longest[start].length) longest[start] = key
    })
    for (let i=0; i<text.length-1; i++) {
      const key = longest[i]
      if (!key || !leftEdge.test(text.slice(0,i)) || !rightEdge.test(text.slice(i+key.length))) continue
      if (best && best.key !== key) return { ambiguous:true }
      best = { key, r:key.length>=3 ? .84 : .77, mode:'embedded', question:true }
      i+=key.length-1
    }
    return best
  }
  find.partial = function partial(text) {
    const [first] = text
    let prefix, inside
    for (const key of contains.get(first) || []) {
      if (key.startsWith(text)) {
        if (prefix) return null
        prefix=key
      } else if (!prefix && key.includes(text)) {
        inside=inside===undefined ? key : null
      }
    }
    return prefix || inside || null
  }
  find.matching = function matching(text) {
    const found=new Set()
    scan(text, (_, key) => found.add(key))
    return [...found].sort((a,b)=>Array.from(b).length-Array.from(a).length)
  }
  return find
}

// Suggestions are opt-in. A single edit cannot authorize context injection.
function near(a, b) {
  if (a.length > b.length) return near(b, a)
  if (b.length - a.length > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (i === a.length) return true
  if (a.length !== b.length) return a.slice(i).join('') === b.slice(i+1).join('')
  if (a[i] === b[i+1] && a[i+1] === b[i]) i++
  return a.slice(i+1).join('') === b.slice(i+1).join('')
}

export function suggestNames(db, query, limit = 3) {
  if (typeof query !== 'string' || query.length > 64) return []
  const needle = Array.from(foldName(query.trim()))
  if (needle.length < 3 || needle.length > 32) return []
  const matches = []
  for (const {title, aliases} of db.prepare('SELECT title,aliases FROM memes').iterate()) {
    let rank = Infinity
    for (const [index, name] of [title, ...(aliases || '').split(',')].entries()) {
      const word = Array.from(foldName(name.trim()))
      if (word.length < 3 || !near(needle, word)) continue
      const score = (word.join('') === needle.join('') ? 0 : 4) +
        (index ? 2 : 0) + Math.abs(word.length - needle.length)
      rank = Math.min(rank, score)
    }
    if (Number.isFinite(rank)) matches.push({ title, rank })
  }
  return matches.sort((a,b) => a.rank-b.rank || a.title.localeCompare(b.title,'zh-CN'))
    .slice(0, Math.min(8, Math.max(0, Math.trunc(limit)))).map(m => m.title)
}
