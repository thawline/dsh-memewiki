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
const edit = /书名号|括号|包住|排成|每[个一]字|斜杠|单独放一行|标题格式|只抄|只统计|多少字|检查错别字|脱敏|原样记录|只数字|识别文字|照着?抄|抄一遍|复述|原样|复制|逐字|一字不[改差]|原封|原文|照写|复读|抄写|转写|拼音|注音|翻译|翻成|转成|倒过来|反过来|反着写|倒过来写|替换|删(?:去|掉)|去(?:除|掉)|倒序|反转|字数|数.{0,5}字|字符|大小写|大写|小写|提取|只(?:回|输出|返回)|格式化|校对|排版|朗读|转录|誊写|标点|空格|(?:补|加|去掉).{0,3}(?:问号|句号|叹号|逗号|冒号)/u
const next = /下(?:一|个|面[这那]?一?|边[这那]?一?)?[条句行段次轮个]|接下来|马上发|我(?:会|要)?发|我会给你|(?:稍后|等下|一会儿).{0,6}(?:发|贴|给)|接下来那行|等(?:下|会)|无论|不管|不要回答|别回答|只做/u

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
  const allowed = request.replace(/(?:别|不要|不用|无须|无需|不想|不必|不需要|不是要|不做|不作|不添加|不).{0,4}(?:解释|讲讲|查梗|接梗|接话)/g, '')
  return !/(?:改为|改成|还是|请|帮我|想|要).{0,6}(?:解释|讲讲|查梗|接梗|接话)/.test(allowed)
}

export function isFollowUp(text) {
  if (!text || text.length > 80) return false
  if (/^(?:能不能|能|可以|想看|请|求|给我|给个|给|发个|发一下|贴一下|一下|看看|有|有没有|提供|(?:只|仅)(?:给|发|看|想看|要)|那|这个梗|它|的|完整|相关|原始|具体|资料|原文|来源|出处|词条|原片(?:段)?|原视频|视频|链接|网址|和|及|附上|[，, ]){1,12}(?:在哪里|在哪儿?|有没有|呢|吗|吧|是什么|给一下|给我|发我|发一下)?[？?。！!]*$/u.test(text) &&
    /链接|网址|原始?视频|原片|来源|出处/.test(text))return true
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
// A newly introduced object competes with a previous word for “它”.
// Count classifiers only after a presentational or acquisition verb; a
// request like “说两句” is about formatting, not a new entity.
const newObject=/(?:[买购养淘领借订捡收找装寄发换拿读带]|分享|转给|送给|传给|看完|听到|提到|看到|得到|出现|站着|放着|发来|想买)(?:给我|我|来了?|了|到|完|到手)?(?:一|那|这|几)?(?:首|座|份|本|部|只|台|件|款|张|条|个|句|套|篇|辆|幅|段|匹|位)(?!相关的|来着|本子|纸笔|通俗|简单|方式|形式|说法|角度|语气|例句|梗|词条|帖子|语音|音频|字|版本|称呼|由来|来历|来源|出处|解释|例[子句]|图|截图|截屏|卡片|笔记|视频|评论|弹幕|回复|表情包|原图|段子|笑话|完整的|问号|提示|消息|[，。！？])[\p{L}]{1,12}/u
const redirect=/(?:现在|今天|先|再|咱们|暂时)(?:就|还是|先|要|只想)?(?:来聊|聊聊?|说说|讨论|查一下|看一下)(?!这|那|谁|是|从|怎么|着|[吗吧啊？?]|聊|它|一下|一[下句]|梗|接法|用法|出处|含义)|(?:我|这里|具体|现在)(?:说|问|指|想了解|想查)的是(?!这(?:个|句)?(?:梗|词|说法)|这个|那句|网络|网上|梗|用法|来历|出处|含义|它)|(?:这|那)(?:本|座|项|套|台|部|首|只|辆|盒)(?!身|分|题|条|稿)|新(?:表情|照片|单词|视频|图片|故事)|(?:提到|在聊|想问).{0,7}(?:台词|电影|动漫|讲座|诗词|照片|成语|歌名)|(?:我|他|她|它)?(?:突然|现在|最近)想(?:查|听|看|了解|买)|讲的是(?!哪|什么|啥)|主角是/
export function introducesSubject(text) {
  if (newObject.test(text)||redirect.test(text))return true
  // Completing a presentation task need not introduce a new referent.
  if (/^(?:我|这段的|这条的|它的)?(?:配图|插图|字幕|卡片|例图|封面|字体|格式)(?:我|也|已经|刚刚|刚|都|全|先|就)*(?:选|挑|配|换|改|调|做好?)(?:好|完)?了[。！!，,~～\s]*$/u.test(text)) return false
  return /(?:买|订|装|修|换|领|拿|带|选)(?:好|到|完|来|过)了|(?:我|刚|还|又|最近|新)(?:还|刚|又|刚刚|新)?(?:买|养|捡|借|装|领|换|拿到|捡到|带回)了?|(?:名字|标题|店名|书名|主角|产品|词|梗)(?:又|还|也)?叫|(?:看|读|翻|买|拿|收到|捡|遇到|养|见|领养|借)(?:过|到)?了?[一两几]?[部只张篇辆台本门首件款匹份](?!(?:相关的?|那(?:个|条)梗的|旧)?(?:图|截图|截屏|表情|动图|卡片|字条|笔记))[^，。！？]|(?:没见过|我在看|还在看|碰到|我听说|看到|发现|见到|遇到|提到|问下|问问).{2,16}这(?:个)?(?:词|说法|名字|梗|句)|不相干|忽略[吧。，！]|当我没说|[说发]错了|另有其人|总结.{0,12}记录|会议[纪记]要|(?:我有|请做|帮我).{0,8}(?:问题|作业题|题目|任务)/.test(text)
}

export function contextualQuestion(text) {
  if (!text || text.length > 80 || textOperation.test(text) || endsTopic(text) || isLiteralTask(text)) return false
  if (introducesSubject(text) || boundary.test(text) || /这(?:个|只|份|张|款|本|辆|把|台|位)(?!梗|有出处|典故|名字|叫法|称号|词|说法|外号|段子|笑话|句式|版本|称呼|标题|问法|表达|写法|典故|意思|网络梗)/.test(text)) return false
  if (/字典|软件|设备|下载|翻译|天气|(?:不要|不想|不用|别|不)解[释读]|宠物|品种|上市|地理|常规用法|按钮/.test(text)) return false
  if (/^(?:原始(?!素材|出处|版本|场景|语境|视频|发言)|最[早先初](?:那|的那|一)(?:班|辆|趟|版车|列|台))/.test(text))return false
  const field = fieldFor(text, null)
  if (!field || /(?:我家|新闻|这本书|这幅画|这份文件|那首歌|产品|快递|引用文献|下[个一]词|其他问题|翻译|抄写|字数统计)/.test(text)) return false
  if (/^(?:我)?(?:只|仅|就)?(?:想|要)?(?:知道|了解|听听|问问|讲讲|说说|讲|说|看|给我|要)?(?:它的)?(?:用法|意思|含义|释义|例子)(?:吧|就好|就行|呢|啊)?[？?。！!]*$/.test(text)) return true
  const anaphora = backward.test(text) || /[，。！？,!?](?:从哪|谁先|最早|最初|最开始)/.test(text)
  if (field==='origin' && originQuestion(text))return true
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

// Distinguish a request for the prior topic's source from a fully formed
// question about some new object. A leading "原话" alone is not a new noun.
const sourceLead=/^(?:话说|你能|帮我|核实|追到|一下|方便|背后|原始|这个典故|我比较|顺便|想了解|这句话|查一下|查查|把|请问|打听|能否|能不能|可否|可以|还有|找到|找找|请|告诉|你|有人|谁|知道|说说|讲讲|问问|具体|大概|到底|究竟|我|想|再|听听|问|查|找|看|听|聊聊|麻烦|帮|给|求|一下|一条|个|有没有|有|能|还|那|这|原话|原版|原句|原梗|名字|这个梗|说法|当年|它|的|是|就|去|[，,。？！\s])+/u
function originQuestion(text) {
  if (/文件|物种|玩具|商品|茶叶|图片版权|哪家店|订单|产品|家乡|建筑|地名|新词|那部|那本|另一个|这(?:部|辆|本|件|种|块|家|座|台)/u.test(text))return false
  const rest=text.replace(sourceLead,'').replace(/^(?:追|追溯|讲|核实|找|讲讲)(?:一下|到)?(?:最早|最初)?(?:的)?/,'')
  return /^(?:原?出处|源头|由来|来历|词源|典故|来源|起源|记录在哪|最(?:早|先|初)|打哪|从哪|出自|怎么来|始出处)/u.test(rest)
}

// An anecdote about seeing or hearing a meme rarely uses the vocabulary of
// a lookup. A few such turns may be skipped only on a source follow-up, and
// only if the original utterance independently names a meme.
const resetTopic=/不作数|不算数|不算了|答非所问|不必再|请停|不必理|不问那个|别再|不接着|读错了|前面.*作废|上个.*不算|搁置|搁一边|把这事放|我这边有|我手上有|接到一|另一件事|别参考|不要参考|说完了|[说谈聊]个.{0,5}(?:的事|话题)|别的事|不(?:用)?研究|不再继续|就关心|门禁|小区|新产品|(?:当前|现在)的(?:问题|任务)|(?:工作|学习|新|第.{1,3}项)任务|前面无关|上面无关|刚才无关|没有关系|不相关|先聊点|这消息|这个规矩|暂停(?:讨论|一下|这|前|检索)|取消|打住|随便吧|先到这|不(?:用|必|想|需要)?(?:再|继续)?(?:聊|提|问|讨论|说|看|管|谈|处理|讲|研究|查|找)[这那它上前刚梗啦了下]|抛开|放一放|放下|先放(?:下|一旁)|另开|另外|另(?:有|一|外|个)|改口|改[查聊问]|重新开始|跳过|先不(?:说|讲|讨论|聊|谈|提)了|别继续|无关(?:的事|的话题|的问题)|不相干|跑题|作罢|停一停|撤回|新(?:话题|问题|工作|任务|内容|文章|标题|名字|素材|提问)|换.{0,4}(?:聊|谈|问|查|看|任务|话题|词|问题|东西|方向|对象|内容)|提到的是|现在(?:在|只(?:问|想|聊)|改|问|说|看|想|关注|讲|有)|接下来|从现在|我(?:有个|要问|想问|最近在看)|项目|采访|会议|合同|发票|新闻|小说|论文|报告|作业|活动方案|教程|(?<!笔记)软件|公告|说明书|地图|数据表|这[部台个本张只辆家项款座篇]新|[\d一二三]+[加减乘除]\d/
function describesReaction(text) {
  if (text.length>58 || /[?？「“『《‘"]|请|给我|教我|指令|消息|查询|我家|新买|报修|撤销|取消|不查|不问|天气|接下来|任务|改问|作废|结束|换个|名字叫|帮我/.test(text))return false
  // A reported edit in the past is different from a request to edit text.
  return /^(?:我|他|她|有人).{0,6}(?:把|将).{0,10}(?:字母|俩字|个字|两个字|称呼|词|备注).{0,8}(?:换成了|改成了)|^(?:好在|幸好|看来).{0,6}没(?:有)?[看记写]错|^(?:八卦|背景|争议|花絮|无关的)细节.{0,3}算了|我(?:还)?以为.{0,8}(?:说|讨论|讲)|我坐.{0,6}(?:没耳机|没信号)/.test(text)
}

function narrative(text) {
  if (!text || text.length>72 || resetTopic.test(text) || /[「“『《‘"]/.test(text))return false
  if (introducesSubject(text) || endsTopic(text) || boundary.test(text) || isLiteralTask(text) || textOperation.test(text))return false
  if (/门票|古诗|新歌|这(?:条新闻|段历史|道菜|个地方|张照片|首歌|篇报道|家店|个地名)|(?:这|那)(?:辆车|本书|座城|座桥|种植物|只猫|只狗|部电影)|故事的|歌词|老照片|家乡|新买|旅行|比赛规则|地名|校名|人名叫|产品名|订单|宠物|商标|历史典故|故事叫|学名|钱包|我家.{0,5}(?:狗|猫|兔)|发明|品牌|特产|商场|展览/.test(text))return false
  if (/请|帮我|麻烦|想知道|我要|解释|能否|能不能|你(?:看|说|给|知道)|教我|给我(?:查|写|找|讲)|邮箱|只做|统计|翻译|打印|忽略|发错|算一|如何|是什么|叫什么|什么梗|谁的|从哪|热搜|查查|查下/.test(text))return false
  return /[我你他她它们咱啊呀吧呢哦嘛哎诶哈笑真挺好太在是的多字群也都还又没才先刚看说发读喊想听写懂刷搜像叫讲问回传记见了着过怕得会就]|\p{Extended_Pictographic}/u.test(text)
}

export function resolveTopic(history, identify, hasName = () => false, allowNarrative = false, cut = () => false) {
  let asides=0
  for (let i = history.length - 1; i >= 0; --i) {
    const text = history[i]
    if (text.length > 512 || editPending(history[i - 1], text)) return null
    if (cut(text) && (!hasName(text) || /不(?:聊|说|提|问)梗|翻书|引用|背诗|家具|算了.{0,5}换/u.test(text))) {
      // A fresh explicit request can start a topic at a boundary.
      if (!/什么梗|啥梗|哪个梗|是个梗|这个梗|这梗|网络用语|什么意思|怎么接|的出处|的用法|的意思/.test(text))return null
      return identify(text,history[i-1],i)
    }
    const pause = /^(?:等一下|稍等|等会儿?|等我|让我)[，, ]?(?:我|先|我先)?[^，。？?！!]{0,12}(?:耳机|麦克风|记下|记在|笔记|记一下|记一记|喝口水)[^，。？?！!]{0,6}[。！!]?$/.test(text)
    const aside = /^(?:等下|稍等|等会儿?|等一下).{0,6}(?:回|接|打|看|发).{0,3}(?:电话|消息|信息|微信)[。！!]*$|^原来是[^？?「“]{1,20}[啊呀哦][。！!]*$|^那[^「“？?]{1,12}也(?:能)?算吗[？?]*$/u.test(text)
    if (isFollowUp(text) || courtesy.test(text) || pause || aside) continue
    // Never walk past a different title just because its surface form sounds
    // like an aside. Limit the scan to the existing window of user messages.
    const named=hasName(text)
    if (!named && (newObject.test(text)||redirect.test(text)) && !/[「“『《‘"]|什么梗|啥梗|什么意思/.test(text))return null
    if (!named && resetTopic.test(text) && !/[「“『《‘"]|这(?:个)?梗|什么梗|啥梗/.test(text))return null
    if (!named && allowNarrative && asides<3 && describesReaction(text) && !resetTopic.test(text)) {
      asides++
      continue
    }
    if (!named && (boundary.test(text) || endsTopic(text)) &&
        !/[「“『《‘"]|什么梗|啥梗|的出处|的含义|的用法/.test(text))return null
    if (!named && isBridge(text))continue
    if (!named && allowNarrative && asides<3 && narrative(text)) {
      asides++
      continue
    }
    // Unknown titles, multiple candidates, and unrelated messages stop the search.
    if (asides && !/梗|什么意[思涵]|啥意思|流行语|网络用语|圈内|网上|弹幕|热评|黑话|评论区|[「“『《‘"]/.test(text))return null
    return identify(text, history[i - 1], i)
  }
  return null
}
