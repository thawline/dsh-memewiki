// Shared by the plan, field selection and follow-up resolver. Only inspect the
// visible instruction, never a quoted title or a model's previous response.
export const originCue = /出处|来龙去脉|由来|来源|来历|起源|源于|出自|源头|词源|来头|来路|典故|溯源|追溯|考古|首次|追到|发端|传出来|怎么变成.{0,4}梗|原始(?:素材|语境|场景|版本)|谁(?:先|最先|第一个|最早)?(?:说的|喊的|叫的|发明|起名|创造|先用)|最(?:早|先|初|开始)|(?:哪[里儿]?|何处)(?:传|流传|冒|火|出现|来)|从(?:哪|何)|打哪|(?:怎么|咋).{0,4}(?:来的|传开|传出|火起|走红|流行)|(?:当初|一开始).{0,12}(?:有|成|怎么|谁|哪)|(?:来自|出于)(?:哪|何|什么)/
export const usageCue = /用法|(?:怎么|如何|怎样|咋|教我|学着)(?:顺着|跟着|拿来|拿它|去|套|往|给)?.{0,3}(?:用|接|回|喊|玩|刷|搭腔|造句)|接梗|接一[句下]|跟一句|回一句|接话|接个|接[啥哪什]|举.{0,3}例|例[子句]|造.{0,2}句|示范|演示|一问一答|搭腔|示例|(?:啥|什么|哪种)(?:时候|场合|情境|语境|情况|时机).{0,7}(?:用|发|说|玩|刷)|(?:适合|用在|能用|适用).{0,6}(?:语境|情境|场[景合面]|对话|聊天)/
export const meaningCue = /释义|意思|含义|怎么理解|指(?:的是?)?(?:什么|啥|谁|哪)|想表达|怎么解读|在(?:说|调侃|讽刺)(?:什么|啥)|解释|什么梗|啥梗|大白话/
export const detailCue = /详细|完整介绍|展开讲|全部信息|全面介绍|完整词条/
const useInContext = /玩梗|接上(?!文件|链接)|调侃|打趣|自嘲|套用|搭话|回一句|顺着接|用这个梗|开(?:个|个小)?玩笑/
export const exampleContext = /梗|接|举|回|搭|配图|搭腔|时机|对话|短评|文案|套|惯用|口吻|用在|措辞|使用|语气|玩法|对白|演一|示范|例句|语境|情境|用上|玩笑|适合|用法|教我用|学着用|怎么发|怎么配|怎么说|怎么写|场合|群里|聊天|弹幕|评论/

export function fieldFor(text, fallback) {
  if (/谁能(?:看懂|读懂|听懂)|表达(?:什么|啥)|指(?:的)?是(?:什么|啥|哪)|梗义|咋理解/.test(text) && !/出处|来源|起源|来历|由来/.test(text)) return 'meaning'
  if (originCue.test(text)) return 'origin'
  if (usageCue.test(text)) return 'usage'
  if (meaningCue.test(text)) return 'meaning'
  if (useInContext.test(text)) return 'usage'
  return fallback
}

export function asksForExplanation(text) {
  return /梗|网上|圈内|网络|黑话|外号|流行语/.test(text) &&
    /(?:翻译|翻成|翻下|拆开|解释|说说|讲讲).{0,20}(?:大白话|人话|听懂|听得懂|含义|意思|指(?:啥|什么|谁))|(?:大白话|人话).{0,12}翻译/.test(text) &&
    !/别解释|不要解释|不用解释|不讲|不查|翻译?成(?:英|外|日|法|俄|德|韩)|英文|直译|原样|拼音|逐字|字数|只(?:输出|翻译|抄写)/.test(text)
}

export const textOperation = /文件名|扩展名|文件后缀|转(?:成|为)?拼音|逐字(?:复述|照抄|复制)|原封不动|只(?:抄|复制|复述|转写|取第|输出原)|字数统计|数一数.{0,4}字/
