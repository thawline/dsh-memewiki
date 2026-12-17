import { quote } from './request.mjs'

// Rebuild topics from the caller's history. Never share conversation state between sessions.
export const HISTORY_LIMIT = 8

const courtesy = /^(?:哈|有画面了|记好了|嗯|哦|噢|啊|好(?:的|呀|嘞)?|行|明白(?:了)?|我懂了|我明白了|懂了|了解(?:了)?|知道了|收到|原来如此|谢谢(?:你|啦)?|多谢|谢啦|稍等|等一下|我回来了|准备好了|[，,。!！~～\s])+$/u
const followStart = /^(?:那(?:么|个)?|所以|还有|再(?:说说|讲讲|问下|来)?|请问|请|能不能|能|可以|给我|帮我|说说|讲讲|上面|刚才|前面|刚刚|上一个|这个|这|它|它们|个|梗|词|句|的|具体|最早|原先|最初|记好了|一般|平时|到底|[，,\s])+/u
const followField = /^(?:出处|来历|由来|起源|来源|含义|意思|释义|指什么|用法|(?:是)?(?:什么|啥)(?:意思|梗|来头)|(?:怎么|如何)(?:接话?|用|回|理解|玩|读懂)|出自哪[里儿]?|(?:是)?从哪[里儿]?来(?:的)?|谁说的|(?:举|给|来)(?:一|两|几)?个例(?:子)?|造个句|详细(?:讲讲|说说)|展开讲讲)(?:来着|呢|啊|呀|吗|吧|一下|是啥|是什么|是什么呀|在哪[里儿]?|是哪里|是啥意思)?[？?。！!~～\s]*$/u
const cancel = /(?:不查了|不聊了|先不聊|不说这个|算了|到此为止|结束这个话题|换(?:一)?个?话题|换个事|说正事|不玩梗了|忘掉前面|取消(?:查询|查梗)?|先放一边)/u
const revise = /(?:改主意|改口|改为|改问|还是|现在|其实|这次|而是|重新|换成|改成|不(?:用|要|必|再).{0,6}(?:抄|拼音|转写|翻译)|取消.{0,5}(?:指令|要求|任务))/u
const edit = /照着?抄|抄一遍|复述|原样|复制|逐字|一字不[改差]|原封|原文|照写|复读|抄写|转写|拼音|注音|翻译|翻成|转成|倒序|反转|字数|数.{0,5}字|字符|大小写|大写|小写|提取|只(?:回|输出|返回)|格式化|校对|排版|朗读|转录|誊写|标点|空格|(?:补|加|去掉).{0,3}(?:问号|句号|叹号|逗号|冒号)/u
const next = /下(?:一|个)?[条句行段次轮个]|接下来|马上发|我(?:会|要)?发|等(?:下|会)|无论|不管|不要回答|别回答|只做/u

export function endsTopic(text) {
  return cancel.test(text)
}

// A quoted question can itself be the payload of a one-turn editing task.
export function editPending(previous, current) {
  if (!previous || previous.length > 512 || revise.test(current.replace(quote, ' '))) return false
  const clean = previous.replace(quote, ' ')
  if (!edit.test(clean) || !next.test(clean)) return false
  const request = clean.split(/[。；;！!\n]|但是|不过|而是/u).filter(s => s.trim()).at(-1) ?? ''
  if (/(?:别|不要|不用|无需|不必|不是).{0,5}(?:照抄|抄写|转写|复制|翻译|拼音|复述)/.test(request)) return false
  return !/(?:改为|改成|还是|请|帮我|想|要).{0,6}(?:解释|讲讲|查梗|接梗|接话)/.test(request)
}

export function isFollowUp(text) {
  if (!text || text.length > 80) return false
  const tail = text.trim()
    .replace(/^(?:我)?(?:回来了|好了|记完了|明白了|懂了|了解了)[，,。\s]*/u, '')
    .replace(/^(?:那|所以)?(?:弹幕|群里|评论区|大家)(?:刷|说|发|提到)/u, '')
    .replace(/^(?:我想知道|我想问|想问下|刚说的|你说的)/u, '')
    .replace(followStart, '')
    .replace(/^(?:说法|句话|话|种说法|一般|都在|都|在|最早|到底|能否|能|可以)+/u, '')
    .replace(/[。？！!?~～\s]+$/u, '')
    .replace(/(?:吗|啊|呀|呢|吧|呗)$/u, '')
  return followField.test(tail) || /^(?:咋(?:来|用|接|回)的?|举(?:俩|[一二两几]个?)?(?:用法|例子|例句)|(?:啥|什么|哪种)(?:场合|时候|语境|情况).{0,3}用)$/u.test(tail)
}

export function resolveTopic(history, identify) {
  for (let i = history.length - 1; i >= 0; --i) {
    const text = history[i]
    if (text.length > 512 || editPending(history[i - 1], text)) return null
    const pause = /^(?:等一下|稍等|等会儿?|等我|让我)[，, ]?(?:我|先|我先)?[^，。？?！!]{0,12}(?:耳机|麦克风|记下|记在|笔记|记一下|记一记|喝口水)[^，。？?！!]{0,6}[。！!]?$/.test(text)
    const aside = /^(?:等下|稍等|等会儿?|等一下).{0,6}(?:回|接|打|看|发).{0,3}(?:电话|消息|信息|微信)[。！!]*$|^原来是[^？?「“]{1,20}[啊呀哦][。！!]*$|^那[^「“？?]{1,12}也(?:能)?算吗[？?]*$/u.test(text)
    if (isFollowUp(text) || courtesy.test(text) || pause || aside) continue
    // Unknown titles, multiple candidates, and unrelated messages stop the search.
    return identify(text, history[i - 1])
  }
  return null
}
