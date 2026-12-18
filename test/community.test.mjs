import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {openMemeWiki} from '../lib/core.mjs'
import {usageTotals} from '../lib/totals.mjs'
import {additions} from '../lib/additions.mjs'
import {attachAdditions} from '../lib/supplements.mjs'
import {createSelector} from '../lib/prefetch.mjs'
import {rateEntry} from '../lib/temperature.mjs'

const example=(count,extra={})=>({title:'测试用语',scope:'cross-platform',metric:'meme-uses',count,
  cumulative:true,senseChecked:true,asOf:'2025-12-01',url:'https://example.org/verified',...extra})
const totals=(...rows)=>usageTotals(rows)
const rate=(...rows)=>rateEntry({title:'测试用语',tags:'口头禅'},undefined,null,totals(...rows))
test('低于一千才冷藏，不把缺失、字面词频、单站或近月样本当作累计上限',()=>{
  for(const count of [0,1,999]){
    const r=rate(example(count))
    assert.equal(r.state,'low')
    assert.ok(!r.inPool&&!r.automatic&&!r.recommended&&!r.canPlay)
  }
  assert.equal(rate(example(1000)).inPool,true)
  assert.equal(rate(example(999),example(1001)).inPool,true)
  assert.equal(rate(example(1001),example(999)).inPool,true)
  for(const x of [null,example(null),example(-1),example(34.1),example('0'),example(0,{url:''}),
    example(3,{metric:'views'}),example(0,{metric:'comments'}),example(3,{scope:'douyin'}),
    example(90,{asOf:'2025-02-29'}),example(1,{cumulative:false}),example(2,{senseChecked:false})])
    assert.equal(rate(x).reach.tier,'regular')
  for(const title of ['蓝瘦香菇','神马都是浮云','awsl','爷青回']){
    assert.ok(rateEntry({title},undefined,null,totals(example(2,{title}))).inPool)
  }
})

test('冷宫不能靠复读或好评复活，仍可点名查含义和出处',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,aliases,summary,usage,origin,tags); INSERT INTO memes VALUES('测试用语',null,'供查询。','不要输出的用法。','测试资料。','口头禅')")
  const choose=createSelector(db)
  const opts={totals:totals(example(999)),adjust:()=>.1,activity:{read:()=>({regular:true,played:1,last:1})}}
  for(const input of ['测试用语','用“测试用语”接一句','下一轮再聊「测试用语」','「测试用语」怎么接？']){
    assert.equal(choose([input],'new',opts).prompt,'',input)
  }
  assert.equal(choose.cacheStats().warm,0)
  assert.match(choose(['测试用语是什么梗？'],'new',opts).prompt,/供查询/)
  assert.match(choose(['测试用语的出处'],'new',opts).prompt,/测试资料/)
  assert.equal(choose(['用“测试用语”接一句'],'new',{totals:totals(example(1000))}).field,'usage')
})

test('新词条给可追溯的公开报道，常见义与同名特定义分开处理',t=>{
  const w=openMemeWiki()
  t.after(()=>w.close())
  const ask=(...turns)=>w.select(turns.map(content=>({role:'user',content})))
  assert.equal(additions.length,33)
  for(const item of additions){
    const usage=ask('用「'+item.title+'」回一句')
    assert.equal(usage.title,item.title,item.title)
    assert.equal(usage.field,'usage',item.title)
    assert.doesNotMatch(usage.prompt,/https?:\/\//)
    assert.ok(ask(item.title+'的出处').prompt.includes(item.url),item.title)
    assert.doesNotMatch(ask(item.title+'的出处').prompt,/cnmeme\.wiki/)
  }
  assert.match(ask('奥利给是什么意思？').prompt,/加油/)
  assert.match(ask('奥利给的出处').prompt,/moe\.gov\.cn/)
  assert.match(ask('大娘说的“奥利给”是什么梗？','出处呢？').prompt,/斗地主/)
  assert.match(ask('疯狂星期四怎么接？').prompt,/V我50/)
  assert.match(ask('星铁里“疯狂星期四”是什么梗？').prompt,/星穹铁道/)
  for(const name of ['何意味','绷住','破防','省流','红温','YYDS','电子榨菜','鸡你太美','张万森下雪了']){
    assert.ok(w.rating(name).recommended,name)
    assert.equal(ask('用「'+name+'」回一句').title,name)
  }
  for(const s of ['我去芜湖出差','这个菜真香','怎么学科目三','有个同学叫红温','我妈包的饺子','今天吃什么','我难受想哭','给我翻译“爷青回”','我给文件加了.jpg后缀'])
    assert.equal(ask(s).prompt,'',s)
})

test('增补是只读临时视图，本地同名词和同步更新总是优先',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,slug,tags,usage,origin,other,summary,aliases);CREATE TABLE meme_sources(title,slug);INSERT INTO meme_sources(title) VALUES('底库');INSERT INTO main.memes(title,summary) VALUES('好家伙','本地定义')")
  attachAdditions(db)
  assert.equal(db.prepare("SELECT summary FROM memes WHERE title='好家伙'").get().summary,'本地定义')
  assert.equal(db.prepare("SELECT count(*) n FROM main.memes").get().n,1)
  const run=createSelector(db)
  assert.match(run(['真香是什么梗？']).prompt,/体验/)
  db.exec("INSERT INTO main.memes(title,summary) VALUES('真香','站点更新')")
  assert.match(run(['真香是什么梗？']).prompt,/站点更新/)
})
