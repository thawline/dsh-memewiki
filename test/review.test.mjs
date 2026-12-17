import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { createReviewRunner, markApplied, reviewCounts } from '../lib/review.mjs'
import { seedSync } from '../lib/sync.mjs'

const receipt = (id, status = 'queued') => ({ 请求id:id, 状态:status, slug:'old', 标题:'旧称呼' })
const profile = rows => ({ 凭证:{ token:'fake-for-offline-test' }, 提交记录:rows })

test('分页检查全部待审记录，旧版已通过的记录补取新 slug，只确认实际落库的回执', async t => {
  const db = profile(Array.from({ length:15 }, (_, i) => receipt(15-i)))
  db.提交记录.push(receipt(99,'approved'))
  const pages = []
  let batch
  const runner = createReviewRunner({
    read:()=>structuredClone(db),
    write:v=>Object.assign(db,v),
    request:async (path, { method }) => {
      assert.equal(method,'GET')
      pages.push(path)
      if (pages.length===1) {
        db.提交记录.unshift(receipt(100))
        return {状态:200,数据:{items:[{request_id:99,status:'approved',entry_slug:'new'}],next_before_id:16}}
      }
      return {状态:200,数据:{items:[
        {request_id:1,status:'approved',entry_slug:'one'},
        {request_id:2,status:'rejected',review_note:'已驳回'},
        {request_id:3,status:'approved',entry_slug:'../bad'},
        {request_id:9,status:'approved',entry_slug:'new'},
        {request_id:101,status:'approved',entry_slug:'not-local'},
      ]}}
    },
    start:rows=>{batch=rows;return {ok:true}},
  })
  t.after(()=>runner.dispose())
  const a=runner.refresh(), b=runner.refresh()
  assert.equal(a,b)
  assert.equal((await a).回流,3)
  assert.deepEqual(pages,['/requests?limit=100','/requests?limit=100&before_id=16'])
  assert.equal(db.提交记录[0].请求id,100)
  assert.deepEqual(batch.map(r=>r.request_id),[9,1,99])
  assert.equal(markApplied(db,batch,['new'],'now'),2)
  assert.equal(markApplied(db,batch,['new'],'again'),0)
  await runner.refresh()
  assert.equal(pages.length,2)
  assert.deepEqual(batch.map(r=>r.request_id),[1])
  assert.equal(db.提交记录.find(r=>r.请求id===2).审核,'已驳回')
  assert.equal(reviewCounts(db).待回流,2)
})

test('未连接、无待审记录不发请求，凭证更换及插件停止时不回写旧响应',async () => {
  let data={}, requests=0, signal
  const runner=createReviewRunner({
    read:()=>data, write:()=>assert.fail('stale write'), start:()=>assert.fail('stale worker'),
    request:async (_,o)=>{
      requests++
      signal=o.signal
      data=profile([receipt(2)])
      data.凭证.token='different-token'
      return {状态:200,数据:{items:[{request_id:2,status:'approved',entry_slug:'new'}]}}
    },
  })
  assert.equal((await runner.refresh()).ok,false)
  data=profile([receipt(1,'rejected')])
  assert.equal((await runner.refresh()).回流,0)
  data=profile([receipt(2)])
  data.凭证.expires_at='2020-01-01T00:00:00Z'
  assert.equal((await runner.refresh()).ok,false)
  assert.equal(requests,0)
  data=profile([receipt(2)])
  assert.equal((await runner.refresh()).ok,false)
  assert.equal(requests,1)
  runner.dispose()
  assert(signal.aborted)
  assert.equal((await runner.refresh()).ok,false)
})

test('低频轮询延时启动、合并手动刷新，停止插件后不再启动回流',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  let count=0,starts=0
  const db=profile([receipt(1)])
  const runner=createReviewRunner({
    read:()=>structuredClone(db),
    write:p=>Object.assign(db,p),
    request:async()=>({状态:200,数据:{items:[
      {request_id:1,status:++count===1?'queued':'approved',entry_slug:'new'},
    ]}}),
    start:()=>{starts++;return {ok:true}},
  })
  runner.schedule()
  t.mock.timers.tick(14_999)
  assert.equal(count,0)
  t.mock.timers.tick(1)
  await runner.refresh()
  assert.equal(count,1)
  t.mock.timers.tick(60_000)
  assert.equal(count,1)
  runner.schedule() // A new submission can bring the next refresh forward.
  t.mock.timers.tick(15_000)
  await runner.refresh()
  assert.equal(count,2)
  assert.equal(starts,1)
  runner.dispose()
  t.mock.timers.tick(31*60_000)
  assert.equal(starts,1)
})

// Load a complete throwaway plugin, including the real sync subprocess. Both
// the host and child fetch implementations are replaced before the first GET.
async function host(t, partial=false) {
  const base=resolve(tmpdir())
  const dir=mkdtempSync(join(base,'memewiki-review-'))
  const project=join(import.meta.dirname,'..')
  const old=process.env.DSH_HOME
  let dispose,api,hook
  process.env.DSH_HOME=dir
  t.after(()=>{
    dispose?.()
    if(old===undefined)delete process.env.DSH_HOME
    else process.env.DSH_HOME=old
    assert.equal(dirname(dir),base)
    assert.match(basename(dir),/^memewiki-review-[\w-]+$/)
    rmSync(dir,{force:true,recursive:true})
  })
  cpSync(join(project,'lib'),join(dir,'lib'),{recursive:true})
  for(const d of ['data','scripts'])mkdirSync(join(dir,d))
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  writeFileSync(join(dir,'scripts/sync-cnmeme.mjs'),"import '../mock.mjs'\n" +
    readFileSync(join(project,'scripts/sync-cnmeme.mjs'),'utf8').replace(/^#![^\n]*\n/,''))
  const item={title:'正确名称',slug:'new',aliases:['旧称呼'],updated_at:'2026-06-03T00:00:00Z',
    content_html:'<h2>来源</h2><p>新出处</p><h2>用法</h2><p>站方用法</p>'}
  const feed=join(dir,'feed.json')
  const log=join(dir,'calls.txt')
  const second={...item,title:'另一个词条',slug:'other',aliases:[],content_html:''}
  writeFileSync(feed,JSON.stringify(partial?[item,second]:[item]))
  writeFileSync(join(dir,'mock.mjs'),[
    "import {readFileSync,appendFileSync} from 'node:fs'",
    "globalThis.fetch=async (url,options)=>{",
    "  if(options?.headers?.authorization||!url.startsWith('https://cnmeme.wiki/api/v1/public/memes'))throw Error('bad endpoint')",
    "  appendFileSync('calls.txt',url+'\\n')",
    "  const items=JSON.parse(readFileSync('feed.json','utf8'))",
    "  return Response.json(url.includes('?')?{items,has_more:false}:{item:items.find(x=>url.endsWith('/'+x.slug))})",
    "}",
  ].join('\n'))
  const db=new DatabaseSync(join(dir,'data/memes.db'))
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,slug TEXT,tags TEXT,usage TEXT,origin TEXT,other TEXT,summary TEXT,aliases TEXT);"+
    "INSERT INTO memes VALUES('旧称呼','old','','旧用法','旧出处','','释义','')")
  seedSync(db,[{title:'旧称呼',slug:'old',updated_at:'2025-01-01T00:00:00Z'}])
  db.close()
  const previous=receipt(2,'approved')
  if(partial)previous.slug='other'
  writeFileSync(join(dir,'memewiki-feedback.json'),JSON.stringify(profile([receipt(1),previous])))
  const calls=[]
  t.mock.method(globalThis,'fetch',async(url,o)=>{
    calls.push(url)
    assert.equal(o.method,'GET')
    assert.equal(url,'https://cnmeme.wiki/api/v1/integrations/requests?limit=100')
    return Response.json({items:[1,2].map(request_id=>({request_id,status:'approved',
      entry_slug:partial && request_id===2?'other':'new'}))})
  })
  const {apply}=await import(pathToFileURL(join(dir,'lib/index.js')).href)
  apply({
    on(event,fn){if(event==='dispose')dispose=fn},
    effect:fn=>fn(),tools:{register(){}},
    webServer:{register({handler}){api=handler}},
    systemPrompt:{context(p){hook=p.text}},
  })
  const query=text=>hook({agent:{session:{snapshotEvents:()=>[{type:'user/message',payload:{text}}]}}})
  async function call(route,body) {
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    Object.assign(req,{method:body?'POST':'GET',url:'/api/memewiki'+route})
    let status,payload
    await api(req,{writeHead(code){status=code},end(raw){payload=JSON.parse(raw.toString())}})
    return {status,...payload}
  }
  async function finish(){
    for(let i=0;i<180;i++){
      const status=await call('/sync')
      if(status.状态!=='running')return status
      await wait(60)
    }
    assert.fail('sync timeout')
  }
  return {call,finish,query,calls,downloads:()=>readFileSync(log,'utf8').trim().split('\n'),
    update:patch=>writeFileSync(feed,JSON.stringify([{...item,...patch}]))}
}

test('真实插件回调和离线同步进程串联，审核改名、冲突预览、旧表单保护、幂等和删除保护',async t=>{
  const {call,finish,query,calls,downloads,update}=await host(t)
  assert.match(query('「旧称呼」的出处是什么？'),/旧出处/)
  const first=(await call('/get?title=旧称呼')).item
  assert.equal(first.revision,(await call('/list')).items[0].revision)
  assert.equal((await call('/save',{title:'旧称呼',usage:'自己编辑',revision:first.revision})).status,200)
  const stale=(await call('/get?title=旧称呼')).item
  assert.equal((await call('/feedback/refresh',{})).回流,2)
  assert.equal((await call('/sync',{})).status,409)
  const state=await finish()
  assert.equal(state.状态,'done',JSON.stringify(state))
  assert.equal(state.方式,'审核回流')
  assert.equal(state.回流,2)
  assert.equal(state.改名,1)
  assert.equal(state.冲突,1)
  assert.equal((await call('/save',stale)).status,409)
  assert.equal((await call('/delete',stale)).status,409)
  assert.deepEqual(downloads(),['https://cnmeme.wiki/api/v1/public/memes/new'])
  assert.match(query('「旧称呼」的出处是什么？'),/新出处/)
  assert.match(query('「正确名称」的出处是什么？'),/新出处/)
  assert.equal((await call('/feedback/refresh',{})).回流,0)
  assert.equal(calls.length,1)
  const history=await call('/feedback')
  assert.equal(history.待回流,0)
  assert.equal(history.提交记录.every(r=>r.新slug==='new' && r.回流于),true)
  assert(!JSON.stringify(history).includes('fake-for-offline-test'))
  const conflict=await call('/sync/conflicts?limit=1')
  assert.equal(conflict.total,1)
  assert.equal(conflict.items[0].local,'自己编辑')
  assert.equal(conflict.items[0].remote,'站方用法')
  const current=(await call('/get?title=正确名称')).item
  assert.equal((await call('/save',{原标题:'正确名称',title:'本地名字',revision:current.revision})).status,200)
  assert.equal((await call('/sync/conflicts')).items[0].title,'本地名字')
  assert.equal((await call('/get?title=本地名字')).item.slug,'new')
  assert.equal((await call('/save',{title:'本地名字',usage:'站方用法'})).status,200)
  assert.equal((await call('/sync/conflicts')).total,0)
  update({updated_at:'2026-06-04T00:00:00Z',content_html:'<h2>来源</h2><p>再更新</p>'})
  await call('/sync',{})
  assert.equal((await finish()).更新,1)
  assert.equal((await call('/get?title=本地名字')).item.origin,'再更新')
  assert.equal((await call('/delete',{title:'本地名字'})).status,200)
  await call('/sync',{})
  assert.equal((await finish()).总数,0)
  assert.equal((await call('/list')).total,0)
})

test('部分回流失败后仅补失败项，成功项不再下载',async t=>{
  const {call,finish,downloads,update}=await host(t,true)
  assert.equal((await call('/feedback/refresh',{})).回流,2)
  const first=await finish()
  assert.equal(first.状态,'error')
  assert.equal(first.回流,1)
  assert.equal(first.失败,1)
  const history=await call('/feedback')
  assert.equal(history.待回流,1)
  assert.ok(history.提交记录[0].回流于)
  assert.ok(!history.提交记录[1].回流于)
  update({title:'另一个词条',slug:'other',aliases:[]})
  assert.equal((await call('/feedback/refresh',{})).回流,1)
  const second=await finish()
  assert.equal(second.状态,'done',JSON.stringify(second))
  assert.equal(second.回流,1)
  assert.equal((await call('/feedback')).待回流,0)
  assert.deepEqual(downloads().map(u=>u.split('/').pop()),['new','other','other'])
})
