// Optional local recall for a single, identifiable meme. BM25 ranks dictionary
// forms only. User text, votes and previous conversations never enter the index.
import { makeNameRanker } from './bm25.mjs'
import { isLiteralTask } from './literal.mjs'
import { originCue, textOperation, usageCue, meaningCue } from './intent.mjs'
import { editPending, endsTopic, introducesSubject, isBridge } from './dialog.mjs'
import { quote } from './request.mjs'

const topic = /梗|流行语|网[上络]用语|玩笑话|网络黑话|热评|黑话|弹幕|表情包/u
const multi = /分别|这(?:几|俩|两)个?|各自|二选一|对比|还是哪个|哪个更|两者|都是什么|(?:和|与|跟).{1,20}有啥区别/u
const denied = /不(?:要|必|用|想|许|再|准|是).{0,5}(?:查梗|玩梗|解释|当梗|讨论|科普)|别.{0,4}(?:讲梗|查梗|解释|当成梗)|按字面|不是梗|疑似错字|查错别字/u
const edit = /照抄|照写|抄写|誊写|原样|逐字|翻译|倒序|拼音|替换|校对|加上?.{0,6}(?:引号|书名号|括号)|(?:字符|字数)统计|只输出/u
// Grouped by function: a discourse reset, an outside referent, word edges
// and evidence of a short aside. Compile once, never on the query path.
const cues = (...parts) => new RegExp(parts.map(p => p.source).join('|'),'u')
const cuesEnding = (...parts) => new RegExp('(?:'+cues(...parts).source+')$','u')
const cuesStarting = (...parts) => new RegExp('^(?:'+cues(...parts).source+')','u')
const shift = cues(
  /话题.{0,4}(?:说完|结束|先放)|先到这|告一段落|打个岔(?![，,]?(?:讲|说|解释)?这(?:个|种))/u,
  /(?:插|问|说)(?:一句|下|个|点)别的|(?:还有|顺便问|请教)个?(?:新|别的)|突然想起个事/u,
  /(?:离开|抛开|略过|不找|撤掉).{0,8}(?:梗|上个|翻拍|题)|(?:题|梗|话题).{0,5}(?:撤掉|换掉|不问了)/u,
  /先把.{1,10}的事|(?:另外|顺带|再|改|换|另)(?:说|问|谈|聊)(?:件|个|下|一)/u,
  /(?:先|现在|来|再|另)(?:说|问|聊).{0,10}(?:的事|问题)|改问|跳过(?:吧|这|上|刚|那个)|换到|换成(?:别|另)/u,
  /(?:回|聊回)到?我的|聊回|不想问|先把.{0,6}一边|暂停(?:聊|讨论)|新问题|不看梗|[个件]无关/u,
  /换(?:一?个|下|一?件|条|个新|到|成)?(?:事|题|话|一|问题|方向|内容|别的)|换个(?!说法|例子|方式|角度|语气)|跑个?题/u,
  /岔(?:开|个)|(?:转|切)(?:个|到|换)?(?:话题|个话题|题|别的)|聊点别的|另(?:外|一)[个件条则]|说(?:点|个)别的|插一句别的/u,
  /先回到|回到正题|正事|翻篇|不相关|不相干|(?:不|别)(?:说|聊|谈|管|提|问|纠结|讨论|研究|讲).{0,8}(?:梗|这个|那个|了)/u,
  /(?:换|改)(?:聊|说|问|谈)|(?:先|暂时).{0,7}(?:放|撂|搁|扔)(?:下|在?一边|一放)/u,
  /先不(?:问|说|讲|查|谈|提|管|考虑|聊)|到此为止|揭过|作废|^算了(?:吧|[，。！？]|$)|当我没说|收回|撤回|忘掉/u
)
const object = cues(
  /地理|历史上|命名|作文|菜谱|典籍|文物|出处标注|引用|背诗|句诗|那段|食品|小吃|习惯|风俗|古代|展品|美术|馆藏|古人|古诗词|名著|作者签名|拍的那|楼下|墙上|早餐店|动物园|题字|转载|这首|广告|店铺|墙面|正经的|文言文/u,
  /(?:校服|藏书票|古井|发言稿|图案|教材|规则|讲座|舞步|动作|跳舞|婚礼|民间故事|习俗|展览|题目|工作|邮件|作业|歌词|唱过|那两句|名句|家具|那组|通知|仪式|某某|这件事)/u,
  /(?:这|那|另|另一个|这几|那几)(?:[一两几]?[份幅座部篇首台辆套款支瓶枚本章则]|个(?:成语|典故|术语|地名|产品|词汇|物件|软件))/u,
  /古诗|诗句|名言|谚语|名著|文献|论文|报告|图表|引文|歌词|曲子|画作|海报|展板|合同|校徽|校训|课文|课本|老照片|数据表|广告词|标语|古籍/u,
  /俗语|古文|文件|台词|书名|诗词|菜名|风俗|景点|成语|地名|片头|插画|人名|原件|说明书|报表|讲义|装备|电影|小说|歌曲|品牌|天气|股票|算法/u
)
const foreign = /[「“『《‘"]|https?:\/\/|@\w/u
const punct = /[\s，,。！？?!：:；;、~～…（）()]/u
const left = cuesEnding(
  /一排|一串|私信我|来[了]?句|说起|来了个|反复刷|接上|说我在|问我|提了|配了|提过|写了|聊到|说到|听过|看到过|刷到过|翻出|迷|感觉|知道/u,
  /发现|好几次|都是|想到|想到过|有没有|听过没|念叨|像|试试|想试|到过|谁知道|求问|谁懂|问|觉得|弹幕里|示范下|提到|演示|带|打听下|下|问问/u,
  /我问|问个|问下|了解|科普|解释|说说|聊聊|讲讲|搜|看看|看|研究|说的|说|听到|看到|听说|刷到|叫|叫作|叫做|带上|来个|发|打|用|用上/u,
  /用到|拿|玩|接|学|回|品|关于|想知道|那个|这个|就|是|写着|写的|最近|示范|一下|比如|到了|的是|懂|整|提起|分析|理解|解读|搞懂|弄懂/u,
  /的|好奇/u
)
const right = cuesStarting(
  /那个梗|这[个种]?(?:[\u4e00-\u9fff]{1,2})?梗|[从怎]哪|吐槽/u,
  /这(?:一|个|句|串|种|条|段|网络|个网络|个网)?(?:梗|词|说法|话|名字|称呼)|算|当作|作为|被|在|是|有|的|调侃|示范|举例|吗|吧/u,
  /啊|呢|好笑|到底|竟然|究竟|啥|怎么|咋|什么|如何|为啥|为什|用来|放在|用在|梗|我想|帮我|能否|求/u
)
const continuation = cues(
  /离谱|笑|上头|围观|惊讶|挺|刚|刚才|顺手|后面|怕|自己|要靠|有时候|犹豫|不敢|重点|我|你|咱|他|她|大家|这|它|那|他们|看|感觉|好像/u,
  /好奇|好笑|笑点|意思|理解|这词|句子|这梗|哈哈|原来|听|读|懂|想|记|捋|琢磨|反应|语气|语感|玩笑|开涮|外行|好吧|等等|稍等|先等|等会/u,
  /继续|接着|然后|所以|好家伙|难怪|确实|大概|大伙|突然|有点|太|还|真|没|嗯|呀|了|嘛|哈|啊|诶|吧|呢/u,
  /\p{Extended_Pictographic}/u
)
const namedSource = /(?:发布链接|起源|来历|来源|出处|源头|来头|来路|由来|追溯|出自|源自|最早|最初|最先|最开始|原始|原作者|原帖|原版|原文|原片|原视频|第一版|谁先|谁最|谁第|打哪|从哪|哪里来|哪儿来|怎么来|咋来|怎么火)/u

// Do not treat an arbitrary new noun followed by “的出处” as a pronoun.
export function implicitOrigin(s) {
  if (!s || s.length>48 || !originCue.test(s) || !namedSource.test(s) || object.test(s) ||
      shift.test(s) || foreign.test(s) || edit.test(s) || textOperation.test(s) || isLiteralTask(s))return false
  const prefix=s.slice(0,s.search(namedSource)).replace(/[\s，,。！？!?]/gu,'')
  const residue=prefix.replace(/(?:可不可以|可以|能不能|可否|能否|方便|有办法|原来|知道|想问|想看|了解|想了解|想知道|好奇|到底|具体|究竟|其实|现在|一开始|当时|起初|当初|原本|原话|在|什么时候|发布|原句|没|原图|当初|段|声音|称呼|形象|事儿|事|定律|外号|句式|版本|原版|这个|这句|这种|这词|这个词|这条|那个|刚才|前面|上面|刚刚|说法|叫法|名字|表情包|网梗|网络|流行语|哪里|哪儿|什么|确切|最开始|最初|帮忙|帮我|麻烦|请问|大概|最|找找|解释|讲讲|介绍|说说|聊聊|找到|看到|追到|查到|定位|追查|查查|一下|回头|它|这|那|其|个|一|词|句|话|梗|的|是|么|原|真|有|啥|能|帮|忙|发|查|找|到|看|说|讲|给|问|再|请|下|来|就|我|你|想|还|知|道|人|谁|呀|呢|吗|求|得|不|可|以)/gu,'')
  return residue==='' && !/别|不用|不要|不查|不问|无须|无需|不用管/.test(s)
}

// Decode explicit topic termination independently of short-term recency.
export function cutsHistory(text) {
  if (shift.test(text))return true
  if (/不(?:说|问|聊|提|管)梗|(?:小区|门禁|设计稿|哼的|原件|版画|赛制|那版|那首|这首歌|那段|改聊|那一段|这套|家具|墙上|小吃|通知|仪式|规则|作业|发的照片|海报|名言|配乐|另一句|那两句|那句诗|那段|背诗|历史上|录像|转载|那张|那幅|那组|那份|歌词|藏书票|古诗|报告|讲义|片头|古井|引文|引用|俗语|展板|古籍|另一|合同|这幅|这首)/u.test(text) && !topic.test(text))return true
  return (object.test(text) && !topic.test(text) && !isBridge(text) &&
    /(?:这|那|一|现在|请问|问个|查|帮我|手边|看到|今天|之前|刚才|想找|昨天)/u.test(text))
}

// A complete name at the beginning of a longer unknown word can itself
// contain a shorter alias or spaces. Do not retry one of its inner spans.
export function extendsName(text, mentions, exact) {
  const m=text.match(/(?:是?(?:什么|啥)梗|的?(?:来源|来历|出处)(?:是什么|是啥)?)[啊吗呀呢？?。！!\s]*$/u)
  if(!m || !m.index)return false
  const name=text.slice(0,m.index).replace(/^(?:请问|改问|改查|换成|查一下|麻烦查下)[，,：:\s]*/u,'').trim()
  if(!name || exact(name))return false
  const prefix=mentions.matching(name).find(k=>name.startsWith(k))
  if (!prefix)return false
  const tail=name.slice(prefix.length)
  return /^[\p{L}\p{N}]+$/u.test(tail) &&
    !/^(?:是|指|到底|究竟|这|在|有|为|能|算|的|属于|怎么|又|是个|最早|最初|还|很|真|也|让我|可|梗$)/u.test(tail)
}

// Only a real request may start a fresh lookup. A topic in history can
// instead be a statement because the user's final turn supplies the request.
export function requestsMeme(text) {
  return meaningCue.test(text) || usageCue.test(text) || originCue.test(text) ||
    /[?？]|怎么|咋|为什么|为啥|哪来|讲讲|求教|看不懂|没懂|没看明白|科普|举例|啥梗|示范|编一|写一|来一|演示|接话/u.test(text)
}

export function makeHybrid(rows) {
  // Delay construction until an unresolved query actually needs a recall pass.
  const minScore=Math.min(18, 2*Math.log(1+rows.length))
  let rank
  function candidate(text) {
    if (!text || text.length>220 || multi.test(text) || !topic.test(text))return null
    const quotes=[...text.matchAll(quote)]
    if (quotes.length>1)return null
    const visible=text.replace(quote,' ')
    if (denied.test(visible) || edit.test(visible) || textOperation.test(visible) ||
        isLiteralTask(visible) || endsTopic(visible))return null
    const target=quotes.length?quotes[0][0].slice(1,-1).trim():text
    rank??=makeNameRanker(rows)
    const ranked=rank(target,8)
    const plausible=[]
    for(const hit of ranked){
      // No typo correction on this path. A BM25 neighbour alone cannot
      // authorize a lookup. Check the actual surface form and both edges.
      if(!hit.exact || hit.score<minScore || Array.from(hit.form).length<3)continue
      const at=target.indexOf(hit.form), before=target.slice(0,at),after=target.slice(at+hit.form.length)
      if(quotes.length && target!==hit.form)continue
      if(before && !punct.test(before.at(-1)) && !left.test(before)){
        // A reported utterance commonly ends immediately before a comma
        // ("群里回了 X，这梗..."). Relax only the left edge in this context.
        const reported=/(?:喊|叫|说|回|发|提|配|刷|聊|听|看到|写|学|玩|用|念|问|讲|笑|弹幕|评论|拿|想|哼|群里|同事|朋友|好奇|看|求|帮|喜欢|底下|私信|消息|突然|传来|来了|来[了句]|念叨|室友|刚刚|迷|知道|解释|科普|推荐|梗|最近|今天|突然|满脑子|感觉|发现|翻出)[^，。！？,?!；;]{0,10}$/u.test(before)
        const edge=/^(?:[，。!！?？、,\s]|这(?:个|个网络|种|句)?梗|的梗|是什么梗|这(?:个)?词|那(?:个)?梗|[被作]为|在网上)/u.test(after)
        if (!reported || !edge || hit.score < ranked[0].score*.85)continue
      }
      if(after && !punct.test(after[0]) && !right.test(after))continue
      if(plausible.some(x=>x.form.includes(hit.form)))continue
      plausible.push(hit)
    }
    const best=plausible[0]
    if(!best || plausible.length>1 || ranked[0].score>best.score*1.35)return null
    const instruction=quotes.length?visible:text.replace(best.form,' ')
    if(!topic.test(instruction)||/(?:与|和|跟|以及|或|、)\s*(?:这两个|这俩|那两个)|(?:和|与|或|以及|、)\s*$/u.test(instruction.trim()))return null
    return {key:best.key,form:best.form,r:.86,mode:'bm25',question:true,instruction,bm25:true}
  }
  // Search at most four earlier user turns. Any unknown content, a different
  // subject, or a literal task ends the search, even with a very strong match.
  function recover(history,known) {
    for(let i=history.length-1;i>=Math.max(0,history.length-4);i--){
      const s=history[i]
      if(s.length>220 || editPending(history[i-1],s) || (endsTopic(s) && !/玩玩算了|细节就算了/u.test(s)))return null
      const hit=candidate(s)
      if(hit)return hit
      if(s.length>64 || foreign.test(s) || cutsHistory(s) || introducesSubject(s) && !/拿这个来说|这句话想表达|(?:拿|取|收)(?:个|下|一下)?快递|没买/u.test(s) ||
          edit.test(s) || textOperation.test(s) || isLiteralTask(s) || known(s) ||
          object.test(s) || /(?:查|请问|问问|讲讲|搜|叫做|给我|帮我).{1,24}(?:名字|说法|出处|什么梗|啥梗|意思)|什么梗|啥梗|这是什么|叫做|求解/u.test(s))return null
      if(!isBridge(s) && !continuation.test(s))return null
    }
    return null
  }
  return {candidate,recover}
}
