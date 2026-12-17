import { quote } from './request.mjs'
import { asksForExplanation, fieldFor, originCue, textOperation } from './intent.mjs'
import { isLiteralTask } from './literal.mjs'

// Rebuild topics from the caller's history. Never share conversation state between sessions.
export const HISTORY_LIMIT = 8

const courtesy = /^(?:哈|有画面了|记好了|嗯|哦|噢|啊|好(?:的|呀|嘞)?|行|明白(?:了)?|我懂了|我明白了|懂了|了解(?:了)?|知道了|收到|原来如此|谢谢(?:你|啦)?|多谢|谢啦|稍等|等一下|我回来了|准备好了|[，,。!！~～\s])+$/u
const followStart = /^(?:那(?:么|个)?|所以|还有|再(?:说说|讲讲|问下|来)?|请问|请|能不能|能|可以|给我|帮我|说说|讲讲|上面|刚才|前面|刚刚|上一个|这个|这|它|它们|个|梗|词|句|的|具体|最早|原先|最初|记好了|一般|平时|到底|[，,\s])+/u
const followField = /^(?:出处|来历|由来|起源|来源|含义|意思|释义|指什么|用法|(?:是)?(?:什么|啥)(?:意思|梗|来头)|(?:怎么|如何)(?:接话?|用|回|理解|玩|读懂)|出自哪[里儿]?|(?:是)?从哪[里儿]?来(?:的)?|谁说的|(?:举|给|来)(?:一|两|几)?个例(?:子)?|造个句|详细(?:讲讲|说说)|展开讲讲)(?:来着|呢|啊|呀|吗|吧|一下|是啥|是什么|是什么呀|在哪[里儿]?|是哪里|是啥意思)?[？?。！!~～\s]*$/u
const cancel = /(?:打住|作废|停下|先停|别查了|取消前面|别管上面|当我没说|忘掉刚才|不查了|不聊了|先不聊|不说这个|算了|到此为止|结束这个话题|换(?:一)?个?话题|换个事|说正事|不玩梗了|忘掉前面|取消(?:查询|查梗)?|先放一边)/u
const revise = /(?:改主意|改口|改为|改问|刚才说错|说错了|改一下|(?:还是|现在|其实|这次|而是|重新).{0,4}(?:想问|改问|查梗|查一下|帮我解释|不抄|不用|取消)|换成|改成|不(?:用|要|必|再).{0,6}(?:抄|拼音|转写|翻译)|取消.{0,5}(?:指令|要求|任务))/u
const edit = /只抄|只统计|多少字|检查错别字|脱敏|原样记录|只数字|识别文字|照着?抄|抄一遍|复述|原样|复制|逐字|一字不[改差]|原封|原文|照写|复读|抄写|转写|拼音|注音|翻译|翻成|转成|倒过来|反过来|反着写|删(?:去|掉)|去(?:除|掉)|倒序|反转|字数|数.{0,5}字|字符|大小写|大写|小写|提取|只(?:回|输出|返回)|格式化|校对|排版|朗读|转录|誊写|标点|空格|(?:补|加|去掉).{0,3}(?:问号|句号|叹号|逗号|冒号)/u
const next = /下(?:一|个)?[条句行段次轮个]|接下来|马上发|我(?:会|要)?发|等(?:下|会)|无论|不管|不要回答|别回答|只做/u

export function endsTopic(text) {
  return cancel.test(text)
}

// A quoted question can itself be the payload of a one-turn editing task.
export function editPending(previous, current) {
  if (!previous || previous.length > 512 || revise.test(current.replace(quote, ' '))) return false
  const clean = previous.replace(quote, ' ')
  if (asksForExplanation(clean)) return false
  if (!edit.test(clean) || !next.test(clean)) return false
  const request = clean.split(/[。；;！!\n]|但是|不过|而是/u).filter(s => s.trim()).at(-1) ?? ''
  if (/(?:别|不要|不用|无需|不必|不是).{0,5}(?:照抄|抄写|转写|复制|翻译|拼音|复述)/.test(request)) return false
  const allowed = request.replace(/(?:别|不要|不用|无须|无需|不想|不必|不需要|不是要).{0,4}(?:解释|讲讲|查梗|接梗|接话)/g, '')
  return !/(?:改为|改成|还是|请|帮我|想|要).{0,6}(?:解释|讲讲|查梗|接梗|接话)/.test(allowed)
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

// A longer follow-up needs an actual field request *and* a backward reference.
// A named subject, new task or real-world query should be resolved on its own.
const backward = /它|这句|这(?:几个|两个)字|这(?:种|个)标题|梗的|这一玩法|这(?:个|种|一|些|句|几|俩|串|段|条|批)?(?:梗|词|叫法|称呼|话|外号|名字|称号|说法|句式|句子|段子|台词|写法|表达|版本|几个字)|那(?:个|句|条)(?:梗|词|话)|上(?:面|一条)(?:的)?(?:词|梗|那|这)|刚(?:刚|才)(?:的|说的|提到的)?(?:那|这|说的|问的|提的|聊的)|前面(?:的|那|说的)|原梗|当(?:作)?梗|作为(?:网|网络)?梗|玩[的得]这个|这个版本/
// Remove conversational scaffolding in a single forward pass. Keep the field
// test separate to avoid backtracking across repeated particles ("讲讲讲…").
const preface = /^(?:帮我|填一下|交代|我想|能否|可以|能不能|麻烦|我好奇|我关心|讲讲|说说|说下|讲下|告诉我|具体|到底|究竟|查查|查一下|追一下|原本|当时|原先|起先|当年|[要能讲那就再先请想问好嗯对行呀呗了吧哈啊呢哦嘛的是，,。！!？?\s])+/u
const originLead = /^(?:出处|由来|起源|来源|词源|来历|源头|打哪|最[早先初]|从哪|哪[儿里]|怎么(?:会|来|火)|谁(?:先|在|最)|出自|原始|怎么传|追溯|当初|一开始)/
const presentation = /越短|越精简|越简单|口语|人名|通用版|译法|稿件|措辞|不绕弯|小段|别太|压缩|语言|中文|英文|普通话|方言|剧透|段落|说明|标题|读法|重点|说法|年份|手写|学术|作答|(?:说|讲|解释)清|别.{0,5}长|篇幅|字数|一两句|[一两三四五六七八九十0-9几多]+[个来]?(?:字|行|句|段|秒|页|条)|简(?:单|洁|短|练|明)|精简|通俗|浅显|大白话|[听读]得懂|短[一点句]|说[得慢]|长篇|口吻|语气|语速|表格|格式|版面|排版|字幕|文稿|原样|写法|读音|说人话|字母|短些|太长|啰嗦/
const material = /争议|编出来|编造|无根据|交稿|写作|纸条|图文|例句|虚构|朋友圈|发言|配.{0,5}图|补.{0,4}内容|资料|背景|提纲|记事|贴图|发图|小测|笔记|稿子|写稿|小本|课件|卡片|词条|分享|课堂|录[音屏]|剪辑|播客|截图|链接|找图|配图|例子|举例|讲法|答复|回答|答案|证据|凭据|不确定|确定的|不清楚|没把握|别编|瞎编|猜测|记(?:得|下|在|住)|抄(?:下|到|在)|文字|注释|表情包|转发|缩写|黑话|聊天记录|题库|字.{0,3}抄|打的字|版本|说错|确认|解释|(?:做|发|读|找|录|看|摘|听).{0,5}(?:音频|视频|图片|表情|对话|原图|原文)/
const sideNote = /(?:先|等我|让我)?记一(?:下|记|笔)|梳理思路|理理思路|聊天群|指(?:的)?是|回了个|(?:这|那个|原|这个|网络)梗|只聊|别.{0,4}展开|科普|弄完|不确定|没法确认|先等等|稍等|等(?:我|一下|下|会儿)|我回来了|我(?:只是|主要|刚才|想|有点).{0,8}(?:好奇|路过|卡住|关注|弄懂|搞懂|弄明白)|给.{0,7}(?:看|听|念|讲|写|的)|听.{0,4}说的|有点赶|时间有点|[讲说聊问谈当]这?(?:个)?梗|梗本身|这(?:句|个说法|种说法|个称呼)|(?:就|只|还|主要|作为|讨论|关注).{0,5}(?:网络|网上|原梗|圈内|群聊|评论区|弹幕|称呼)|(?:答|写|聊|讲).{0,5}(?:就行|就好|大概|一段)|这部分|自己发|朋友.{0,4}群|^(?:嗯|不|对|好|行|没|是的|不用)[，。！？]|不要编|不详|底细|一会儿/
const boundary = /(?:说错|记错|看错|认错|先别继续|到这里|转[为成]|别(?:聊|说|提|谈|管|查)梗了|翻译(?:成|下|这|一|后|前)|周报|报表|邮件|算.{0,4}预算|新手机|今日新闻|新项目|放弃|不做了|当我没说|别的(?:问题|事|梗|东西)|换主[题意]|上个话题|写(?:封|信|邮件)|求职|通知书|[物化数]学题|作业题|新问题|改主意|新游戏|别回答|不要回答|原文记录|写一份|帮我翻译|转拼音|(?:校对|检查)拼写|只检查|标点|抄一遍|结束|停[下止]|打住|作废|撤销|取消|不问了|不想聊了|不管了|不讨论|不继续|不讲了|不要再|不说了|先放下|翻篇|跳过这|忽略(?:前|上|刚)|忘(?:了|掉)|换[个一]?题|换(?:成|个(?!通俗|说法|方式|角度|口吻)|一(?!种(?:方式|语气|说法))|到|下|别)|转而|转到|改聊|改[成问]|另外|另一个|新的话题|聊点别的|新(?:梗|词|任务)|说回|说点别的|别再提|别管(?:刚|上|这|那)|算啦|说到别的|再问个|下[一个](?:条|话题|词)|查[下查](?!它|这[个句]|那)|帮我(?:搜|算|查(?!它|这[个句]|那)|翻译|写一封)|明天.{0,4}(?:天气|几度)|邮编|气温|天气|地铁(?!上)|公交(?!上)|快递|发票|汇率|高铁|航班|报修|订票|股票|菜谱|代码|算式|数学|多少钱|怎么算|怎么做|怎么走|[0-9][+*/-][0-9])/

// An intervening request or a newly introduced noun can bind 它 locally.
// Do not let presentation hints (such as "用中文") override that boundary.
export function introducesSubject(text) {
  // Completing a presentation task need not introduce a new referent.
  if (/^(?:我|这段的|这条的|它的)?(?:配图|插图|字幕|卡片|例图|封面|字体|格式)(?:我|也|已经|刚刚|刚|都|全|先|就)*(?:选|挑|配|换|改|调|做好?)(?:好|完)?了[。！!，,~～\s]*$/u.test(text)) return false
  return /(?:买|订|装|修|换|领|拿|带|选)(?:好|到|完|来|过)了|(?:我|刚|还|又|最近|新)(?:还|刚|又|刚刚|新)?(?:买|养|捡|借|装|领|换|拿到|捡到|带回)了?|(?:名字|标题|店名|书名|主角|产品|词|梗)叫|(?:没见过|我在看|还在看|碰到|我听说|看到|发现|见到|遇到|提到|问下|问问).{2,16}这(?:个)?(?:词|说法|名字|梗|句)|不相干|忽略[吧。，！]|当我没说|[说发]错了|另有其人|总结.{0,12}记录|会议[纪记]要|(?:我有|请做|帮我).{0,8}(?:问题|作业题|题目|任务)/.test(text)
}

export function contextualQuestion(text) {
  if (!text || text.length > 80 || textOperation.test(text) || endsTopic(text) || isLiteralTask(text)) return false
  if (introducesSubject(text) || boundary.test(text) || /这(?:个|只|份|张|款|本|辆|把|台|位)(?!梗|名字|叫法|称号|词|说法|外号|段子|笑话|句式|版本|称呼|标题|问法|表达|写法|典故|意思|网络梗)/.test(text)) return false
  if (/字典|软件|设备|下载|翻译|天气|(?:不要|不想|不用|别|不)解[释读]|宠物|品种|上市|地理|常规用法|按钮/.test(text)) return false
  const field = fieldFor(text, null)
  if (!field || /(?:我家|新闻|这本书|这幅画|这份文件|那首歌|产品|快递|引用文献|下[个一]词|其他问题|翻译|抄写|字数统计)/.test(text)) return false
  if (/^(?:我)?(?:只|仅|就)?(?:想|要)?(?:知道|了解|听听|问问|讲讲|说说|讲|说|看|给我|要)?(?:它的)?(?:用法|意思|含义|释义|例子)(?:吧|就好|就行|呢|啊)?[？?。！!]*$/.test(text)) return true
  const anaphora = backward.test(text) || /[，。！？,!?](?:从哪|谁先|最早|最初|最开始)/.test(text)
  if (field==='usage' && /^(?:如果|假如|要是|我|那|再|只|想|问|就|想知道|说说|讲讲|可以|能不能|麻烦|请|能|给我|给个|举|[，, ])*(?:在.{0,6}(?:弹幕|聊天|评论区|群里|群聊)|怎么用|怎么接|用法|举例|例句)/.test(text)) return true
  if (field === 'origin' && originCue.test(text) && (anaphora || originLead.test(text.replace(preface,'')))) return true
  return anaphora && /[？?]|怎么|怎样|如何|能不能|请|帮我|示范|举.{0,2}例|给我|具体|讲讲|说说|来个/.test(text)
}

export function stopsPending(text) {
  return text.length>512 || /署名|签名档|做.{0,4}题|解题|当我没说|别的问题|不回答|脱敏/.test(text) || /^(?:先|不|直接|等等|算了|算啦|还是|都|请|暂时|这件事|这个|上一条|刚才|前面|那就|[，,。！!？? ])*(?:撤销|算了|停[止下]|打住|作废|不[用需要]了|别管了|不(?:查|说|玩|聊|问|提)了|跳过|结束|取消|翻篇|不必了|先放一边|换话题)/.test(text)
}

export function isBridge(text) {
  if (introducesSubject(text) || text.length>90 || /[「“『《‘"]/.test(text) || endsTopic(text) || boundary.test(text) ||
    /(?:新|(?<!别用)其他|别的|另外|还有|另[一有]).{0,8}(?:梗|游戏|词|术语|话题|名字)|(?:梗|名字|词语|词)叫|(?:是个|是啥|是什么)梗|.{2,}什么意思|来历是什么/.test(text) ||
    textOperation.test(text) || isLiteralTask(text)) return false
  if (presentation.test(text) || material.test(text) || sideNote.test(text) || contextualQuestion(text)) return true
  // Very short reactions and pauses can continue the conversation, but a
  // content word alone must never count as a bridge to the previous subject.
  if (text.length>32 || /[?？「」]|怎么|什么|谁|哪[儿里]|新的|要求/.test(text))return false
  const reaction = /(?:哈哈+|嘿嘿+|笑死|好[耶呀]|有趣|有意思|懂了|原来如此|嗯嗯|有点意思)/
  const pause = /喝[口点]水|想想|捋捋|想一想|记一记|等[等会]|信号|声音|音量|听得?到|(?:你|请)继续[吧啦呀哦。！\s]*$|本子|记事本|打开.{0,4}录音/
  return reaction.test(text) || (pause.test(text) && /稍|先|刚|等|我|你|听|记/.test(text))
}

export function resolveTopic(history, identify, hasName = () => false) {
  for (let i = history.length - 1; i >= 0; --i) {
    const text = history[i]
    if (text.length > 512 || editPending(history[i - 1], text)) return null
    const pause = /^(?:等一下|稍等|等会儿?|等我|让我)[，, ]?(?:我|先|我先)?[^，。？?！!]{0,12}(?:耳机|麦克风|记下|记在|笔记|记一下|记一记|喝口水)[^，。？?！!]{0,6}[。！!]?$/.test(text)
    const aside = /^(?:等下|稍等|等会儿?|等一下).{0,6}(?:回|接|打|看|发).{0,3}(?:电话|消息|信息|微信)[。！!]*$|^原来是[^？?「“]{1,20}[啊呀哦][。！!]*$|^那[^「“？?]{1,12}也(?:能)?算吗[？?]*$/u.test(text)
    if (isFollowUp(text) || courtesy.test(text) || pause || aside) continue
    // Never walk past a different title just because its surface form sounds
    // like an aside. Limit the scan to the existing window of user messages.
    const named=hasName(text)
    if (!named && (boundary.test(text) || endsTopic(text)) &&
        !/[「“『《‘"]|什么梗|啥梗|的出处|的含义|的用法/.test(text))return null
    if (!named && isBridge(text))continue
    // Unknown titles, multiple candidates, and unrelated messages stop the search.
    return identify(text, history[i - 1], i)
  }
  return null
}
