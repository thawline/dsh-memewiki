import {additions} from './additions.mjs'

const records=new Map(additions.map(item=>[item.title,Object.freeze({...item,
  recognition:{level:item.level,category:'公开用例',note:item.sourceType}})]))
export const supplement=title=>records.get(title)
export const editorialLinks=row=>{
  const item=records.get(row?.title)
  return item && row.slug==='local:32:'+item.title ? {wiki:item.url,label:item.sourceType,local:true}:null
}

// Only attach to the read-only, bundled connection. Main rows (including
// local edits and subsequently synced entries) always win by title or alias.
export function attachAdditions(db) {
  if(!additions.length || !db.prepare("SELECT 1 FROM main.sqlite_master WHERE type='table' AND name='meme_sources'").get()
      || !db.prepare('SELECT 1 FROM main.meme_sources LIMIT 1').get())return
  db.exec('CREATE TEMP TABLE mw_extras(title TEXT PRIMARY KEY,slug,tags,usage,origin,other,summary,aliases)')
  const put=db.prepare("INSERT INTO mw_extras VALUES(?,?,?,?,?,'',?,'')")
  const aliases=new Set()
  for(const {aliases:names} of db.prepare("SELECT aliases FROM main.memes WHERE aliases IS NOT NULL AND aliases<>''").iterate())
    for(const name of names.split(','))aliases.add(name.trim().toLowerCase())
  for(const item of additions){
    if (!aliases.has(item.title.toLowerCase()))
      put.run(item.title,'local:32:'+item.title,'本地增补、网络用语',item.usage,item.origin,item.summary)
  }
  db.exec('CREATE TEMP VIEW memes AS SELECT title,slug,tags,usage,origin,other,summary,aliases FROM main.memes '+
    'UNION ALL SELECT e.* FROM mw_extras e WHERE NOT EXISTS (SELECT 1 FROM main.memes m WHERE m.title=e.title)')
}

// Keep the site's narrower sense intact. Use the broader one for ordinary
// questions and switch back when the user names the specific context.
const senses=new Map([
  ['奥利给',{prefix:'常用于评论区模仿大娘语气',specific:/大娘|小孩|斗地主|方言|小朋友/,
    summary:'常用作感叹词，为别人加油或夸人给力。另有斗地主视频中称小孩的谐音用法。',
    usage:'给朋友鼓劲。拟例「最后一圈了，稳住，奥利给！」',
    origin:'教育部公布的 2020 年十大网络用语把它解释为“给力噢”的倒读，经网络主播使用而流行。斗地主视频中的谐音用法是另一个语境。',
    url:'https://www.moe.gov.cn/jyb_xwfb/gzdt_gzdt/s5987/202012/t20201204_503560.html',label:'教育部年度网络用语'}],
  ['疯狂星期四',{prefix:'在《崩坏：星穹铁道》',specific:/星穹|星铁|铁道|崩坏|游戏文本/,
    summary:'借肯德基周四活动玩反转。一本正经讲半天，最后突然改口求朋友请客。游戏里也有致敬这个段子的文本。',
    usage:'用认真铺垫接突然的周四反转。拟例「有件事我从周一忍到现在，今天终于能说了。疯狂星期四，V我50。」',
    origin:'出自肯德基周四促销衍生的反转段子，常把故事的结尾改成请客或“V我50”。2022 年已有媒体记录这种玩法，不能由此推断首发。',
    url:'https://www.jiemian.com/article/8210558.html',label:'界面新闻相关报道'}]
])
export function inContext(row,text='',previous='') {
  const sense=senses.get(row?.title)
  if(!sense || !row.summary?.startsWith(sense.prefix) || sense.specific.test(text) || sense.specific.test(previous))return row
  return {...row,summary:sense.summary,usage:sense.usage,origin:sense.origin,contextualSource:true}
}
export function contextualLinks(row) {
  const sense=row?.contextualSource && senses.get(row.title)
  return sense ? {wiki:sense.url,label:sense.label,local:true}:null
}
