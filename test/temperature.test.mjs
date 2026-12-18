import test from 'node:test'
import assert from 'node:assert/strict'
import {openMemeWiki} from '../lib/core.mjs'
import {createSelector} from '../lib/prefetch.mjs'
import {createActivity} from '../lib/activity.mjs'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync, rmSync, readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'

const date=Date.parse('2026-12-18T09:30:00+08:00')
const messages=(...s)=>s.map(content=>({role:'user',content}))
function setup(t,options={}) {
  const wiki=openMemeWiki({now:()=>date,...options})
  t.after(()=>wiki.close())
  return {wiki, get:(...texts)=>wiki.select(messages(...texts))}
}
test('评论中出现同形词不能把普通表达升成热梗', t=>{
  const {wiki,get}=setup(t)
  const p=wiki.rating('包的')
  assert.equal(p.bilibili+p.douyin,7)
  assert.equal(p.review,'literal')
  assert.equal(p.automatic,false)
  assert.equal(wiki.rating('清楚').automatic,false)
  for(const s of ['清楚','清楚是什么意思？','普通人','包的','我妈包的饺子好吃','佳能400D怎么用？','宝宝辅食怎么用','芜湖怎么玩','难受想哭','楼主','随便','皇粮服','码头整']) assert.equal(get(s).prompt,'',s)
  for (const title of ['清楚','普通人','包的','佳能400D','宝宝辅食','皇粮服','芜湖','楼主']) {
    assert.equal(get(title+'是什么梗？').title,title)
  }
  assert.match(get('「佳能400D」怎么接？').prompt,/先分清相机/)
  assert.match(get('「蓝多多来了」怎么接？').prompt,/文字聊天不用硬接/)
  assert.equal(get('何意味').field,'bare')
  assert.equal(get('请把下一句转拼音。','何意味').prompt,'')
})
test('经典老梗可预热和复古接话，保留防误触和点名查出处', t=>{
  const db=new DatabaseSync(new URL('../data/memes.db',import.meta.url),{readOnly:true})
  t.after(()=>db.close())
  const run=createSelector(db)
  assert.equal(run(['下一轮再聊「蓝瘦香菇」']).prompt,'')
  assert.equal(run.cacheStats().warm,1)
  const {wiki,get}=setup(t)
  assert.equal(wiki.rating('蓝瘦香菇').state,'classic')
  assert.equal(wiki.rating('蓝瘦香菇').evidence.year,2016)
  assert.equal(get('蓝瘦香菇').field,'bare')
  assert.equal(get('什么是蓝瘦香菇？').title,'蓝瘦香菇')
  assert.equal(get('有人网名叫蓝瘦香菇，怎么回复他？').prompt,'')
  assert.equal(get('下一句原样照抄','蓝瘦香菇').prompt,'')
  assert.equal(run(['杯具'],'new',{adjust:()=>.1}).prompt,'')
  assert.match(get('蓝瘦香菇是什么梗？','出处呢？').prompt,/cnmeme\.wiki/)
  assert.equal(get('难受想哭是什么梗？').title,'蓝瘦香菇')
  assert.equal(get('喜大普奔的来历').field,'origin')
  assert.equal(get('不要用“蓝瘦香菇”这个梗').prompt,'')
})
test('跨日才可升温，自动命中、同日重放和追问不会给自己续期',t=>{
  let d=0
  const now=()=>date+d*86400000
  const {wiki,get}=setup(t,{now,activityFile:':memory:'})
  const word='awsl'
  assert.equal(wiki.rating(word).state,'familiar')
  for(let i=0;i<4;i++) assert.equal(get('「awsl」怎么接？').field,'usage')
  assert.equal(wiki.rating(word).automatic,true)
  d++
  get('awsl怎么用？')
  assert.equal(wiki.rating(word).state,'local')
  assert.equal(get(word).field,'bare')
  d=30
  get(word)
  get('awsl怎么用？','怎么接？')
  d=31
  assert.equal(wiki.rating(word).state,'familiar')
  assert.equal(get(word).field,'bare')
  d=91
  assert.equal(wiki.rating(word).state,'zero')
  assert.equal(wiki.rating('何意味').state,'zero')
  assert.equal(get('我其实说的是别的事。','awsl').prompt,'')
  assert.equal(get('awsl是什么梗？').title,word)
  assert.equal(wiki.rating(word).state,'familiar')
  for(d=92;d<95;d++){
    get('蓝瘦香菇怎么用？')
    get('请问「蓝多多来了」怎么接？')
    get('芜湖这个梗怎么用？')
  }
  assert.equal(wiki.rating('蓝瘦香菇').state,'classic')
  assert.equal(wiki.rating('蓝多多来了').state,'zero')
  assert.equal(wiki.rating('芜湖').automatic,false)
})
test('独立 Agent 热度可选持久化，不落原文和标题，关闭学习时也能查',t=>{
  const home=mkdtempSync(join(tmpdir(),'meme-activity-'))
  const file=join(home,'days.db')
  try {
    const pick=(d)=>openMemeWiki({activityFile:file,now:()=>date+d*86400000})
    for(const d of [0,1]){
      const w=pick(d)
      try {assert.equal(w.select(messages('「awsl」怎么接？')).field,'usage')} finally {w.close()}
    }
    const w=pick(1)
    try {assert.equal(w.rating('awsl').state,'local')} finally {w.close()}
    assert.equal(readFileSync(file).includes(Buffer.from('awsl')),false)
    const s=createActivity(file)
    try {s.reset();assert.equal(s.size(),0)} finally {s.close()}
  } finally {rmSync(home,{recursive:true,force:true})}
})
test('设置页可分页检索历史库，手动归档即时生效且不影响原始链接',async t=>{
  t.mock.method(Date,'now',()=>date)
  const old=process.env.DSH_HOME, home=mkdtempSync(join(tmpdir(),'meme-settings-'))
  process.env.DSH_HOME=home
  let hook,api,dispose,tool
  t.after(()=>{dispose?.();if(old===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=old;rmSync(home,{recursive:true,force:true})})
  const {apply}=await import('../lib/index.js?temperature')
  apply({on(n,f){if(n==='dispose')dispose=f},effect:f=>f(), tools:{register(t){if(t.name==='search_meme_wiki')tool=t}},
    systemPrompt:{context(p){hook=p.text}},webServer:{register(p){api=p.handler}}})
  async function request(path,data){
    const req=Readable.from(data?[Buffer.from(JSON.stringify(data))]:[])
    Object.assign(req,{method:data?'POST':'GET',url:'/api/memewiki/'+path,headers:{'content-type':'application/json'}})
    let result
    await api(req,{writeHead(status){assert.equal(status,200)},end(v){result=JSON.parse(v.toString())}})
    return result
  }
  const h=text=>hook({agent:{session:{snapshotEvents:()=>[{type:'user/message',payload:{text}}]}}})
  const base=await request('list?scope=pool&limit=120')
  assert.ok(base.total>6000 && base.items.every(x=>x.rating.inPool))
  assert.ok((await request('list?scope=recommended')).total>700)
  assert.equal((await request('list?scope=low')).total,0)
  const extra=(await request('list?scope=pool&q='+encodeURIComponent('真香'))).items[0]
  assert.equal(extra.title,'真香')
  assert.ok(extra.references.local)
  assert.match(await tool.execute({query:'真香',origin:true}),/globalpeople\.com\.cn/)
  assert.match(h('爷青回的出处'),/36kr\.com/)
  await request('learning',{action:'reset'})
  assert.equal((await request('list?scope=pool&q='+encodeURIComponent('难受香菇'))).items[0].title,'蓝瘦香菇')
  assert.match(await tool.execute({query:'难受香菇',origin:true}),/cnmeme\.wiki/)
  const list=await request('list?scope=classic&limit=3')
  assert.equal(list.items.length,3)
  assert.equal(list.total,15)
  assert.ok(list.items.every(x=>x.rating.state==='classic'&&x.rating.inPool))
  const title='蓝瘦香菇'
  assert.ok(h(title))
  await request('learning',{action:'archive',title,value:true})
  assert.equal((await request('list?scope=pool')).total,base.total-1)
  assert.doesNotMatch(h('考试挂科了，来个老梗'),/蓝瘦香菇/)
  assert.equal(h(title),'')
  await request('learning',{action:'toggle',enabled:false})
  assert.equal(h(title),'')
  assert.match(h('蓝瘦香菇的出处'),/cnmeme\.wiki/)
  assert.equal((await request('learning')).days,1)
  await request('learning',{action:'toggle',enabled:true})
  assert.equal((await request('list?scope=archive&q='+encodeURIComponent(title))).items[0].rating.manual,true)
  assert.match(h('蓝瘦香菇的出处'),/cnmeme\.wiki/)
  assert.match(await tool.execute({query:title,origin:true}),/cnmeme\.wiki/)
  assert.doesNotMatch(await tool.execute({query:'难受香菇'}),/直接照用法|怎么用 \/ 怎么接/)
  await request('learning',{action:'archive',title,value:false})
  assert.ok(h(title))
  await request('learning',{action:'reset'})
  assert.equal((await request('learning')).days,0)
})
