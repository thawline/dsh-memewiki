import {createHash} from 'node:crypto'

// Examples for conversation, not historical quotations or replacements for the source.
const examples = new Map([
  ['打酱油','旁观时自嘲。例「你们继续辩，我就是路过打个酱油。」'],
  ['囧','碰上小尴尬时收尾。例「跟着队伍排了十分钟，才发现人家在等校车。囧」'],
  ['贾君鹏你妈妈喊你回家吃饭','用熟人的名字喊人下线。例「小周，你妈妈喊你回家吃饭，排位明天再打！」'],
  ['哥吃的不是面，是寂寞','把具体动作换成情绪。例「哥等的不是公交，是一个不用早八的明天。」'],
  ['杯具','用“悲剧”的谐音自嘲。例「给手机充了一晚，插座没开，杯具了。」'],
  ['偷菜','怀念农场游戏。例「当年六点能爬起来偷菜，现在八点的课都悬。」'],
  ['神马都是浮云','看淡得失。例「排名神马的都是浮云，先把这碗面吃了。」'],
  ['凡客体','用短句列出反差，再用自我介绍收尾。例「爱早睡，也爱凌晨两点的烧烤。我是小王，我为自己代言。」'],
  ['十动然拒','先表示感动，再俏皮拒绝。例「谢谢你大清早喊我跑步，我十动然拒，翻了个身。」'],
  ['累觉不爱','小事反复折腾后的自嘲。例「终稿改到了第十八版，累觉不爱。」'],
  ['人艰不拆','被熟人说中糗事时求放过。例「知道我在等半价就行了，人艰不拆啊。」'],
  ['喜大普奔','夸张宣布好消息。例「宿舍终于来热水了，喜大普奔！」'],
  ['我读书少，你不要骗我','半信半疑地反问。例「这就算修好了？我读书少，你不要骗我。」'],
  ['蓝瘦香菇','轻微失落时自嘲，认真倾诉时先听对方说。例「排到我刚好卖完，蓝瘦，香菇。」'],
  ['小拳拳捶你胸口','只在熟人相互撒娇时用。例「说好最后一口留给我的，小拳拳捶你胸口。」']
])
export const retroUsage = title=>examples.get(title)
// Use examples only with the bundled usage text. A local edit or a later
// upstream correction takes priority, including an intentionally empty field.
const shipped=new Map([
  ['人艰不拆','82f730cc740e41a2'],['偷菜','be6d370f89d5f262'],['凡客体','7b9150ef62055c2e'],
  ['十动然拒','49166008758e40ff'],['哥吃的不是面，是寂寞','fd4d6aba0b8352c7'],['喜大普奔','1c7c57670335af8c'],
  ['囧','58a6eb0f9be3c70c'],['小拳拳捶你胸口','d7c8ff3da391ebac'],['我读书少，你不要骗我','f9458b6eec63d7cf'],
  ['杯具','0fd0ecd1b22740db'],['神马都是浮云','8cb9e40aa45d0f67'],['累觉不爱','03cf040e8b12f8b0'],
  ['贾君鹏你妈妈喊你回家吃饭','fca5705f2d69904c'],['蓝瘦香菇','e133fa4fd8ff350d'],['打酱油','a065123eb4af6594']
])
export function forPlay(row) {
  if (!row?.usage || !shipped.has(row.title))return row
  const hash=createHash('sha256').update(row.usage).digest('hex').slice(0,16)
  return hash===shipped.get(row.title)?{...row,usage:retroUsage(row.title)}:row
}
export const alternate = '难受香菇'
export const canonical = '蓝瘦香菇'

// Apply the additional spelling only if the database has not claimed it.
export function addSpelling(rows) {
  const row=rows.find(r=>r.title===canonical)
  if (!row || rows.some(r=>r.title===alternate || r.aliases?.split(',').some(a=>a.trim()===alternate))) return
  row.aliases=[row.aliases,alternate].filter(Boolean).join(',')
}

const topics=[
  [/心塞|错过|挂科|考试挂了|难受|没抢到|卖完|没赶上|失落|没买到|想哭|考砸/,canonical],
  [/看淡|随缘|无所谓|佛系|算了/,'神马都是浮云'],
  [/开心|好消息|放假|成功|录取|过了|中奖/,'喜大普奔'],
  [/拒绝|婉拒/,'十动然拒'],
  [/围观|路过|吃瓜/,'打酱油'],
  [/尴尬|社死/,'囧'],
  [/农场|种菜/,'偷菜'],
  [/好累|加班|改稿/,'累觉不爱'],
  [/揭穿|拆穿/,'人艰不拆'],
  [/自我介绍|代言/,'凡客体'],
  [/怀疑|真的假的/,'我读书少，你不要骗我'],
  [/吃饭|下线/,'贾君鹏你妈妈喊你回家吃饭']
]
export function retroRequest(text,history,available) {
  // Only a direct, unqualified invitation can choose a title on the user's behalf.
  text=text.replace(/^(?:(?:我|我们|咱们)?(?:想|要|想要)?(?:复古|怀旧)(?:一下|一把|一回|点儿?)?)[，,。！!]\s*/u,'')
    .replace(/梗[，,]\s*(?=(?:帮我|给我)?(?:回|接|说)(?:复)?一句)/u,'梗')
    .replace(/^(?:我)?想找(?:一)?(?:些|个|点)/u,'来个')
  if (/^(?:上古|经典|复古|怀旧)?老梗来一?[个条句][吧呀啊。！!？?]*$/u.test(text))text='来个老梗'
  const m=text.match(/^(?:([^，,。！？!?]{1,40})[，,。！!]\s*)?(?:请|麻烦)?(?:帮我|给我|咱们|我想)?(?:再)?(?:来|玩|整|接|说|讲|用|推荐)(?:一?[个句条点]|点儿)?(?:复古|怀旧|经典|老)(?:的)?(?:老)?梗(?:来|给我|帮我)?(?:回复?我?|接|说|逗我)?(?:一句|一下|一个)?[啊呗吧呀啦嘛呢？?！!。~～]*$/u)
  if(!m)return
  const context=m[1] || history.at(-1)?.slice(-120) || ''
  if (/别|不想|不要|不用|不许|禁止|关闭|取消|翻译|改写|拼音|抄写|照抄|原样|转写|复述|复制|输出|去世|生病|丧事|自杀|重病|丧礼/.test(context))return
  const preferred=topics.find(([pattern])=>pattern.test(context))?.[1]
  if (m[1] && !preferred)return
  const fallback=['神马都是浮云','哥吃的不是面，是寂寞','杯具','我读书少，你不要骗我']
  const offset=history.filter(t=>/老梗|复古梗|怀旧梗|经典梗/.test(t)).length%fallback.length
  return [preferred,...fallback.slice(offset),...fallback.slice(0,offset)].find(t=>t && available(t))
}
export function asksToPlay(text) {
  return /(?:用|拿|借).{1,35}(?:来|玩|接|整)(?:一?[个句条点])?(?:怀旧|复古|经典|老)(?:的)?老?梗|^(?:请)?(?:给我|帮我)?(?:来|玩|整)一?个.{1,26}的(?:复古|怀旧|老)?梗[啊呀吧！!。]*$/u.test(text)
    && !/不要|别|不想|不用|关闭|拒绝|禁止|谢绝|取消|出处|意思|来源|来历|什么|翻译|抄写|改写|复述|原样|拼音/.test(text)
}

// Parse a complete title before interpreting a negation inside that title.
export function namedPlay(text) {
  const match=text.match(/^(?:请)?(?:给我|帮我)?(?:来|玩|整)一?个(.{1,26}?)的(?:复古|怀旧|老)?梗[啊呀吧！!。]*$/u)
    || text.match(/^(?:请)?(?:给我|帮我|怎么|如何)?(?:用|拿|借)(.{1,35}?)(?:(?:来|玩|接|整)(?:一?[个句条点])?(?:怀旧|复古|经典|老)(?:的)?老?梗|复古一下|怀旧一下|(?:接|回)一句)[啊呀吧！!。?？]*$/u)
  return match?.[1].replace(/^[「“]|[」”]$/g,'')
}
