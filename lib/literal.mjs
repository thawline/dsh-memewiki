import { quote } from './request.mjs'

// 识别具体的现实任务，不能仅凭“查一下”就认为用户需要网络释义。
const specific = /市花|市树|地名.{0,6}(?:由来|来源|来历|沿革)|这座城(?:市)?.{0,10}(?:名字|几所|大学|人口|面积|辖区)|营业时间|(?:店|门店).{0,10}(?:开不开|营业|开门|地址)|练车|补考|学时(?:要求|规定)|学名|喝海水|动物分类|电饭煲|路由器|使用说明书|这[台辆款].{0,10}(?:开机|使用|上市|操作|功能)|邮编|邮政编码|区号|行政区划|地理位置|经纬度|哪(?:个|一)?省|天气预报|会下雨|降水概率|[旅出][游行]攻略|游玩路线|怎么坐车|报修|送修|上门维修|售后电话|怎么修|如何维修|动物介绍|动物小卡|栖息地|生活习性|主要食物/
const topic = /天气|气温|降雨|下雨|气候|景点|景区|旅游|交通路线|公交路线|火车票|高铁票|维修|故障|保修|饲养|习性|食性|天敌|迁徙|翅膀|鳞片/
const inNature = /(?:动物|鸟|鱼|昆虫|哺乳类|野外|自然界).{0,12}(?:吃什么|怎么觅食|如何捕食|住在哪|怎么繁殖|怎么过冬|会飞吗)/
const paperwork = /(?:考试|报名|办理|申请|入场|报到|驾考).{0,14}(?:材料|证件|身份证|手续|准考证|报名费|费用)/
const request = /查|搜|问|看看|推荐|安排|规划|介绍|科普|告诉|想知道|怎么|如何|什么|多少|在哪|几[度天级]|吗|[？?]/
const slang = /梗|黑话|谐音|流行语|网络(?:用法|含义|用语|语境|意思)|(?:网上|圈内|群里|弹幕|评论区|这个词|这句话).{0,12}(?:说法|含义|用法|意思|怎么接|指什么|出处|来历)/
const refusal = /(?:不是|并非|不要|不想|不用|不必|不需要|无需|无须|先不|不查|(?<!特)别).{0,9}$|没(?:有)?(?:在)?$/u
const medium = /原片|视频|链接|网址/
const mediaOperation = /下载|上传|转码|压缩|裁剪|截取|提取音频|剪成|转成|格式转换|更换链接|二维码|是否(?:有效|失效|过期|安全)|有(?:没有)?病毒|检查链接|(?:发|分享|转)给(?!我)|发到|发.{0,12}到(?:群|微信|QQ)|发个微信/

// 仅使用当前消息，返回 false 表示留给上层判断。引语不当作指令，改口按分句顺序处理。
export function isLiteralTask(text) {
  if (typeof text !== 'string') return false
  const visible = text.replace(quote, ' ').replaceAll('是不是', '是否')
  let literal = false
  for (const part of visible.split(/[，,。；;！!\n]|(?<=[？?])|但是|不过|而是|改为|改成/u)) {
    const accepted = match => match && !refusal.test(part.slice(0, match.index))
    if (medium.test(part) && accepted(part.match(mediaOperation))) literal = true
    else if (accepted(part.match(slang))) literal = false
    else if (accepted(part.match(specific)) || accepted(part.match(inNature)) || accepted(part.match(paperwork))
      || (request.test(part) && accepted(part.match(topic)))) literal = true
  }
  return literal
}
