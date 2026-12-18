import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {openMemeWiki} from '../lib/core.mjs'
import {rateEntry,dayOf,routeEntry} from '../lib/temperature.mjs'
import {qualifies,MIN_TEXTS} from '../lib/reach.mjs'
import {createSelector} from '../lib/prefetch.mjs'
import {forPlay,addSpelling} from '../lib/retro.mjs'

function setup(t) {
  const wiki=openMemeWiki()
  t.after(()=>wiki.close())
  return (...turns)=>wiki.select(turns.map(content=>({role:'user',content})))
}

test('只有有来源的专项文本记录可单独达线，不跨样本叠加，不把热度当计数',()=>{
  const sample=(count,type='text')=>({type,count,url:'https://example.org/stats'})
  assert.equal(MIN_TEXTS,1000)
  assert.ok(qualifies([sample(1000)]))
  for(const set of [[],[sample(999),sample(2)],[sample(1e8,'topic')],[sample(1e8,'list')],
    [sample(1e8,'views')],[sample(1e8,'corpus')],[sample('30000')],[{count:30000,type:'text'}]])assert.ok(!qualifies(set))
  const normal=rateEntry({title:'芜湖'})
  assert.equal(normal.reach.corpus.count,31222)
  assert.ok(normal.inPool&&!normal.automatic)
  const sampleOnly=rateEntry({title:'破防'})
  assert.ok(sampleOnly.inPool&&sampleOnly.canPlay&&!sampleOnly.automatic)
  assert.ok(rateEntry({title:'蓝瘦香菇'}).reach.measured)
  assert.ok(rateEntry({title:'啊？'}).inPool&&!rateEntry({title:'啊？'}).automatic)
})

test('没有传播数的新词可以点名用，重复点名只提升个人使用，不会冒充大众梗',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,aliases,summary,usage,origin,tags); INSERT INTO memes VALUES('测试占位甲',null,'定义','虚拟例子','甲来源','句式模仿')")
  const run=createSelector(db)
  const opts={adjust:()=>.1}
  assert.equal(run.rating('测试占位甲',opts).inPool,true)
  assert.equal(run.rating('测试占位甲',opts).reach.corpus,null)
  for (const s of ['测试占位甲','给我来个老梗'])
    assert.equal(run([s],'new',opts).prompt,'',s)
  assert.equal(run.cacheStats().warm,0)
  assert.match(run(['用“测试占位甲”回一句'],'new',opts).prompt,/虚拟例子/)
  const regular=run.rating('测试占位甲',{activity:{read:()=>({last:dayOf(),regular:true,played:dayOf()})}})
  assert.equal(regular.state,'local')
  assert.equal(regular.recommended,false)
  assert.match(run(['测试占位甲的出处'],'new',opts).prompt,/甲来源/)
  assert.equal(run(['测试占位甲是什么梗？'],'new',opts).field,'meaning')
  assert.equal(routeEntry(run.rating('测试占位甲',opts),{hit:{mode:'partial'},active:1,field:'meaning',text:'测试'}),'blocked')
})

test('15 个经典老梗闲置十年依然支持点名、玩梗和来源追问，手动归档优先',t=>{
  const titles=['打酱油','囧','贾君鹏你妈妈喊你回家吃饭','哥吃的不是面，是寂寞','杯具','偷菜','神马都是浮云','凡客体','十动然拒','累觉不爱','人艰不拆','喜大普奔','我读书少，你不要骗我','蓝瘦香菇','小拳拳捶你胸口']
  const get=setup(t)
  for(const title of titles) {
    const classic=rateEntry({title},dayOf()+3653,{last:dayOf()})
    assert.ok(classic.inPool&&classic.state==='classic'&&classic.evidence.url.startsWith('https:'))
    const manual=rateEntry({title},dayOf(),{archived:true})
    assert.ok(!manual.inPool&&!manual.canPlay&&!manual.automatic)
    for (const s of ['用'+title+'玩个老梗','用“'+title+'”来个复古梗','请用「'+title+'」给我回一句','用'+title+'接一句']) {
      const r=get(s)
      assert.equal(r.title,title,s)
      assert.equal(r.field,'usage',s)
      assert.match(r.prompt,/例「/)
      assert.doesNotMatch(r.prompt,/https?:\/\//)
    }
    assert.equal(get('别用“'+title+'”这个梗').prompt,'',title)
    assert.match(get('用'+title+'玩个老梗','出处呢？').prompt,/cnmeme\.wiki/)
  }
})

test('复古请求匹配场景，避免反复选同一个词，字面任务和倾诉优先',t=>{
  const get=setup(t)
  for(const s of ['难受香菇','用难受香菇接一句','考试挂科了，来个老梗','用“难受香菇”玩个老梗'])assert.equal(get(s).title,'蓝瘦香菇',s)
  assert.equal(get('难受香菇是什么梗？').field,'meaning')
  assert.match(get('用难受香菇玩个老梗','出处呢？').prompt,/cnmeme\.wiki/)
  assert.equal(get('给我来个复古的老梗').title,'神马都是浮云')
  assert.equal(get('我想复古一下，帮我接个老梗').field,'usage')
  assert.equal(get('来个复古梗，接一句').field,'usage')
  assert.equal(get('我同事叫蓝瘦香菇，怎么回他？').prompt,'')
  assert.equal(get('给我来个复古的老梗','出处呢？').title,'神马都是浮云')
  assert.notEqual(get('来个老梗','再来个老梗').title,get('来个老梗').title)
  assert.equal(get('终于放假了！给我来个老梗').title,'喜大普奔')
  assert.equal(get('用“YYDS”回一句').field,'usage')
  assert.equal(get('下一句原样照抄','来个老梗').prompt,'')
  for(const s of ['别给我来个老梗','难受想哭','难受想哭怎么回','我去打酱油','杯具','偷菜','囧','啊？','翻译这句话：给我来个老梗','别用“难受香菇”这个梗'])assert.equal(get(s).prompt,'',s)
})

test('自定义词条和别名优先，不覆盖用户编辑',()=>{
  const row={title:'蓝瘦香菇',usage:'自定义例子',aliases:'难受想哭'}
  assert.equal(forPlay(row),row)
  addSpelling([row,{title:'难受香菇'}])
  assert.equal(row.aliases,'难受想哭')
  addSpelling([row,{title:'其他',aliases:'难受香菇'}])
  assert.equal(row.aliases,'难受想哭')
})
