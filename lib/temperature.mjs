import { observation } from './observations.mjs'
import { reachFor } from './reach.mjs'

// A date is evidence that a particular sense existed, not its first use or its expiry.
const classics = new Map()
function attest(year, url, names) {
  for (const name of names.split(' ')) classics.set(name, {year,url})
}
attest(2008,'https://china.googleblog.com/2008/12/2008_3155.html','打酱油 囧')
attest(2009,'https://www.chinanews.com/cul/news/2009/12-24/2035903.shtml','贾君鹏你妈妈喊你回家吃饭 哥吃的不是面，是寂寞 杯具 偷菜')
attest(2010,'https://news.cntv.cn/society/20101202/107855.shtml','神马都是浮云 凡客体')
attest(2013,'https://www.chinanews.com/cul/2013/12-17/5627318.shtml','十动然拒 累觉不爱 人艰不拆 喜大普奔')
attest(2014,'https://www.moe.gov.cn/s78/A19/A19_ztzl/ztzl_yywzfw/shenghuoxz/201412/t20141222_182201.html','我读书少，你不要骗我')
attest(2016,'https://www.cac.gov.cn/wxb_pdf/zazhiwlcb201701.pdf#page=34','蓝瘦香菇')
attest(2017,'https://www.mts.cn/2017/11/2017-internet-buzz-words/','小拳拳捶你胸口')
const evidence = new Map(classics)
for (const name of ['YYDS','躺平','破防','绝绝子','我看不懂，但我大受震撼']) {
  evidence.set(name, {year:2021,url:'https://dxs.moe.gov.cn/zx/a/jj/211207/1739940.shtml'})
}
evidence.set('爱你老己',{year:2025,url:'https://www.news.cn/comments/20251231/34c8f53fd7664cf6a3b1224970a772c8/c.html'})

// Never infer a meme use from a homograph, a single video or a tag alone.
const literal = new Set('清楚 普通人 随便 卡拉 正确的 房间 成熟 毕业 答案 爱你 宝宝辅食 包的 土豆泥 小苹果 芜湖 啊？ 刀工 雷霆 嘉豪 扎啤 典 token 传下去 打酱油 偷菜 杯具 囧 出卖灵魂 佳能400D 蜘蛛侠 科目三 虚构推理 羊了个羊 眼里有光 挑战失败 大航海时代 雨一直下 环保剑'.split(' '))
const reference = new Set('危险流浪者号 手机壳彩蛋（未定事件簿） 奶牛猫处刑曲 蓝皮鼠大脸猫 楼主 斑竹 火星文 江南style 企鹅'.split(' '))
const contextual = new Set('皇粮服 老登 扎啤 路边一条 阿米诺斯 鸡你太美 老资历'.split(' '))
const reusable = new Set('退退退 YYDS 破防 绝绝子 显眼包 哈基米 电子榨菜 爱你老己 栓Q 老六 芜湖 科目三 不是哥们 何意味 包的 我看不懂，但我大受震撼'.split(' '))
const dayMs = 86400000
export const dayOf = (ms=Date.now()) => Math.floor((ms+8*3600000)/dayMs)
const snapshot = dayOf(Date.parse(observation.date+'T00:00:00+08:00'))
const guidance = new Map([
  ['佳能400D','先分清相机问题和夸大性能的玩笑。'],
  ['出卖灵魂','只有涉及让出核心技术或自主权时才适合这个典故。'],
  ['二游第一烧包','限定游戏角色语境，避免套在现实人物身上。'],
  ['蓝多多来了','这是配画面的素材，文字聊天不用硬接。'],
  ['圆皮Coke','这是图片典故，脱离原图不建议模仿。'],
  ['实话小婴儿','笑点来自婴儿形象和成人台词的反差。'],
  ['虚构推理','区分作品名和玩家批评剧情的反讽。'],
  ['对他使用炎拳吧','涉及伤害或真实纠纷时不拿受害者开玩笑。'],
  ['大外孙你牛波一','称呼有长幼关系，陌生人之间不建议用。'],
  ['去色色监狱','限熟人间用表情包打断玩笑。'],
  ['MVP公式','限讨论贡献与胜负不一致的场景。'],
  ['肯德基疯狂星期四','适合有铺垫的周四反转段子。'],
  ['宝宝辅食','区分真正的喂养问题和平台标签的借用。']
])
const publicWindow = 30
const zeroAfter = 90
const labels = {A:'样本复用',B:'可接话',C:'需语境',D:'资料型'}
const temperatures = {classic:'经典老梗',active:'近期有复用',familiar:'常见表达',local:'个人常用',cold:'按需',zero:'零度',archive:'个人归档',low:'冷宫'}
// A common string can refer to a different person, song, place or game.
const homographs=new Set('奥利给给 马东梅 秽土转生 嘉豪 基米'.split(' '))
const namedOnly=new Set('广告 神了 宝子 下头 你无敌了 贴贴 老资历 雷霆 一整个 懂得都懂 格局打开 一问一个不吱声 起猛了 我全都要 我是秦始皇 来财 不烧心 成分 这合理吗 绝杀 夹子音 破防 开香槟 硬控'.split(' '))
const shortReplies=new Set('何意味 不是哥们 省流 绷住 红温 绝绝子 芭比Q了 我真的会谢 双厨狂喜 你礼貌吗 我嘞个豆 开摆 电子榨菜 啊对对对 小丑竟是我自己 已老实求放过 不是哥们儿'.split(' '))

function classify(title,tags,obs) {
  if (guidance.has(title)) {
    const grade=['圆皮Coke','蓝多多来了','实话小婴儿','佳能400D'].includes(title)?'D':
      ['肯德基疯狂星期四','MVP公式'].includes(title)?'B':'C'
    return [grade,guidance.get(title)]
  }
  if (reference.has(title)) return ['D','名称、素材或术语，优先解释']
  if (contextual.has(title)) return ['C','限圈内或含贬义，避免主动套用']
  if (classics.has(title)) return ['B','有早期用例，保留复古接梗，不随闲置降级']
  if (title==='awsl') return ['B','曾广泛用于弹幕，适合夸赞可爱的事物']
  const videos=(obs?.bilibili?.[1]||0)+(obs?.douyin?.[1]||0)
  if (obs?.review==='matched' && videos>=3) return ['A','抽样中至少三条视频下出现相符用法']
  if (literal.has(title) && !reusable.has(title)) return ['C','字面义、专名或同形词容易混淆']
  if (reusable.has(title) || obs?.review==='matched') return ['B','有可复用表达，主动推荐证据不足']
  if (/小曲$|处刑曲$|舞蹈$|彩蛋（|背景音乐$|转场$|剪辑教程$|素材包$/.test(title)) return ['D','疑似音视频素材或作品索引']
  if (/句式模板|句式套用|句式模仿|口头禅|台词模仿|台词梗|情绪表达/.test(tags)) return ['B','标签提示有可复用的句式，尚未核实流行度']
  if (/音乐梗|图像梗|舞蹈|鬼畜素材|搞笑视频|角色设计|设定梗|人物介绍|背景音乐|角色介绍|科普/.test(tags) && !/文字梗|谐音梗|文字游戏/.test(tags)) return ['D','偏向视听素材、角色或设定']
  return ['C','缺乏跨场景复用证据，点名再查']
}

export function rateEntry({title,tags=''}, day=dayOf(), activity=null,totals=null) {
  const obs = observation.matches.get(title)
  let [grade,reason] = classify(title,tags||'',obs)
  const historical = classics.has(title)
  const reach=reachFor(title,historical,totals)
  const multiple=reach.matchedPosts>=3 && !homographs.has(title)
  const known=reach.known
  // Membership is permissive. Evidence helps ranking and the separate bare-name gate.
  const supported=!homographs.has(title) && !!(known || multiple || grade==='A' ||
    reach.measured || reach.sources.length || reusable.has(title) || title==='疯狂星期四')
  if (!historical && supported) {
    if (multiple) {
      grade='A'
      reason='新增样本中至少 '+reach.matchedPosts+' 个视频下有相符用例'
    } else if (grade!=='A') {
      grade=known?.level==='clear'||shortReplies.has(title)?'B':'C'
      reason=known?.note || (reach.sources.length?'存在公开报道或榜单用例，按场景使用':'有常见对话用法，未判定全网次数')
    }
  }
  if (homographs.has(title))reason='同名用法容易混淆，保留原条目供点名查用'
  const tier=historical?'classic':reach.low?'low':supported?'popular':grade==='D'?'material':'regular'
  reach.tier=tier
  const inPool=!activity?.archived && tier!=='low' && tier!=='material'
  const recommended=inPool && (tier==='classic'||tier==='popular')
  const canPlay=inPool
  const ambiguous=literal.has(title)||homographs.has(title)||namedOnly.has(title)||contextual.has(title)||
    (known?.level==='context' && !shortReplies.has(title))||Array.from(title).length<2 || /^\.\w+$/.test(title)
  const played=activity?.played
  const local = !!activity?.regular && Number.isInteger(played) && played<=day && day-played<publicWindow
  const last = Number.isInteger(activity?.last) && activity.last<=day ? activity.last : null
  const idle = day - (last ?? snapshot)
  const recent = obs?.review==='matched' ? Math.max(...[obs.bilibili,obs.douyin].filter(Boolean)
    .map(x=>dayOf(Date.parse(x[2]+'T00:00:00+08:00')))) : -Infinity
  const live = grade==='A' && day>=snapshot && day>=recent && day-recent<publicWindow
  const eligible = grade==='A'||grade==='B'
  const clear=known?.level==='clear' || shortReplies.has(title)
  let state='cold'
  if(activity?.archived) state='archive'
  else if(historical) state='classic'
  else if(reach.low) state='low'
  else if(idle>=zeroAfter || grade==='D') state='zero'
  else if(inPool && local && eligible) state='local'
  else if(recommended && live) state='active'
  else if(recommended && clear && !ambiguous) state='familiar'
  // Zero is a routing rule, not a claim that no one on the internet uses a phrase.
  const automatic=inPool && !ambiguous && (['classic','familiar','local'].includes(state) ||
    (state==='active' && clear))
  return {grade, reason, state, automatic, ambiguous, manual:!!activity?.archived, historical, inPool, recommended, canPlay, reach,
    guidance:guidance.get(title)||'', label:labels[grade], temperature:temperatures[state],
    evidence:evidence.get(title)??null, bilibili:obs?.bilibili?.[0]??0,douyin:obs?.douyin?.[0]??0,
    review:obs?.review??'unknown', asOf:observation.date}
}

// A direct question may use archived material. A vague partial match may not.
// Preserve explicit topic follow-ups but never let mere prefetch count as use.
export function routeEntry(rating,{hit,active,field,text,history,aliases}) {
  const locked=['archive','zero','low'].includes(rating.state)
  if (rating.state==='low' && (field==='usage'||hit.bm25)) return 'blocked'
  if (hit.mode==='partial' && !rating.automatic) return 'blocked'
  if (!rating.canPlay && field!=='origin' && /(?:回|接|说|写|造|编|发|来|玩|整)(?:一?[句条段个]|两句)|造句|帮我回|替我回|帮我用|拿.{1,35}玩梗/.test(text)
      && !/什么梗|什么意思|解释|含义|什么是|什么用法/.test(text)) return 'blocked'
  if (!rating.canPlay && hit.bm25 && field==='usage') return 'blocked'
  if (/(?:人|同事|同学|朋友|室友|队友|同桌|同伴|网友)叫|昵称是|用户名|网名叫|账号名/.test(text) && !/梗|用法|来历|来源|出处/.test(text)) return 'blocked'
  if (active<=0) {
    // A colloquial alias such as 难受想哭 is not consent to joke.
    if (!hit.bare || text!==hit.key) return 'blocked'
    return rating.automatic ? 'normal':'blocked'
  }
  const cue=/梗|网络|圈内|弹幕|评论区|说法|用法|含义|怎么接|流行语|出处|来源|来历|原片|视频|[“「『"《]/
  if (hit.key==='蓝瘦香菇' && text.includes('难受想哭') && !/梗|流行语|蓝瘦香菇|出处|来历|来源|原视频|原片|网络用语/.test(text)) return 'blocked'
  const explicitReply=field==='usage' && rating.canPlay && /^(?:请)?(?:给我|帮我)?(?:用|借|拿).{1,40}(?:接|回)一句[。?!？！]*$/u.test(text)
  if (rating.ambiguous && !explicitReply && !cue.test(text) && !hit.bare && hit.mode!=='followup') {
    if (/怎么用|怎么玩|如何用|如何玩|咋用|怎么玩|怎么回|怎么操作|怎么做/.test(text)) return 'blocked'
    if (/^(清楚|普通人|随便|房间|正确的|毕业|成熟|答案|爱你|包的|土豆泥|宝宝辅食|卡拉|刀工)$/.test(hit.key)) return 'blocked'
  }
  if (locked) {
    const forms=[hit.key,...(aliases||'').split(',').map(x=>x.trim()).filter(Boolean)]
    const named=s=>forms.some(f=>s.toLowerCase().includes(f.toLowerCase()))
    if (hit.mode==='followup') {
      if (!history.some(s=>named(s) && (forms.includes(s) || /[?？「“《"梗]|意思|出处|解释|用法|来历|来源|怎么用|怎么接|评论区|弹幕|网络用语|刷屏/.test(s)))) return 'blocked'
    } else if (!named(text) && !['alias','normalized','exact'].includes(hit.mode)) return 'blocked'
  }
  if (field==='bare' && !rating.automatic) return 'blocked'
  return 'normal'
}
