import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createSelector } from '../lib/prefetch.mjs'

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,aliases,summary,usage,origin); INSERT INTO memes VALUES('芜湖','wuhu','释义甲','用法乙','来源丙'),('awsl',null,'释义甲','用法乙','来源丙')")
  const select = createSelector(db, row => '完整信息 ' + row.title)
  return { db, select }
}

test('预热不注入，下一轮只取相关字段，词库变动刷新缓存', t => {
  const { db, select } = fixture(t)
  assert.equal(select(['下一轮再聊「芜湖」']).prompt, '')
  assert.equal(select.cacheStats().warm, 0)
  assert.equal(select(['下一轮再聊「awsl」']).prompt, '')
  assert.equal(select.cacheStats().warm, 1)
  const meaning = select(['awsl是什么意思？']).prompt
  assert.equal(select.cacheStats().hits, 1)
  assert.match(meaning, /释义甲/)
  assert.doesNotMatch(meaning, /用法乙|来源丙/)
  assert.match(select(['芜湖是什么梗？', '那它怎么接？']).prompt, /用法乙/)
  assert.match(select(['芜湖是从哪来的？']).prompt, /来源丙/)
  assert.match(select(['请详细介绍芜湖']).prompt, /完整信息/)
  db.exec("UPDATE memes SET origin='更新后的记录' WHERE title='芜湖'")
  assert.match(select(['芜湖的出处']).prompt, /更新后的记录/)
  db.exec("DELETE FROM memes")
  assert.equal(select(['芜湖的出处']).prompt, '')
})

test('问称呼时只给释义，追问来历时再取完整出处', t => {
  const { db, select } = fixture(t)
  const source = '这个称呼源于一位主播。'
  db.prepare('UPDATE memes SET summary=?, origin=?').run('泛指一类玩家。'.repeat(30), source + '其余内容不展开。')
  const request = ['帮我解释一个圈内的称呼。', '就两个字。', '芜湖']
  const result = select(request)
  assert.equal(result.field, 'meaning')
  assert.match(result.prompt, /泛指一类玩家。/)
  assert.doesNotMatch(result.prompt, /背景|主播|其余内容/)
  assert.match(select([...request,'出处呢？']).prompt, /这个称呼源于一位主播。其余内容不展开。/)
  assert.ok(Array.from(result.prompt.split('\n释义 ')[1]).length <= 145)
  assert.doesNotMatch(select(['芜湖是什么意思？']).prompt, /主播/)
  db.prepare('UPDATE memes SET origin=?').run('这个词最初出现在某论坛。')
  assert.doesNotMatch(select(request).prompt, /背景/)
})

test('明确任务优先，正反馈不会强行干扰抄写，负反馈不会屏蔽直接询问', t => {
  const {select} = fixture(t)
  assert.equal(select(['下句照抄','芜湖'],'new',{adjust:()=>.1}).prompt, '')
  assert.match(select(['芜湖是什么意思？'],'new',{adjust:()=>-.14}).prompt, /释义甲/)
  assert.equal(select(['芜湖'],'new',{adjust:()=>-.14}).prompt, '')
})

test('真实回调与本地 API 串联，显式反馈可撤销，旧候选不可重复提交', async t => {
  t.mock.method(Date,'now',()=>Date.parse('2026-12-18T08:00:00+08:00'))
  const home = mkdtempSync(join(tmpdir(), 'memewiki-flow-'))
  const old = process.env.DSH_HOME
  process.env.DSH_HOME = home
  let hook, api, dispose
  t.after(() => {
    dispose?.()
    if (old === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = old
    rmSync(home, {recursive:true,force:true})
  })
  const {apply} = await import('../lib/index.js?local-flow')
  apply({
    on(name, fn) { if(name==='dispose') dispose=fn },
    effect: fn => fn(), tools:{register(){}},
    systemPrompt:{context(p){hook=p.text}}, webServer:{register(p){api=p.handler}},
  })
  const query = (text='蓝瘦香菇') => hook({agent:{session:{snapshotEvents:()=>[{type:'user/message',payload:{text}}]}}})
  assert.equal(query('芜湖'),'')
  assert.match(query('芜湖是什么梗？'),/芜湖/)
  assert.match(query('这是康康的梗。'), /用户在给你讲一个梗/)
  assert.match(query('我妹最近老在语音里念叨爱宝爱宝爱宝，她说这是网上的梗，什么意思呀？'), /梗百科·参考资料/)
  assert.equal(query('大家说这是某人的梗，对吗？'),'')
  async function call(body) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
    Object.assign(req,{method:body?'POST':'GET',url:'/api/memewiki/learning',headers:{'content-type':'application/json'}})
    let status, result
    await api(req,{writeHead(code){status=code},end(raw){result=JSON.parse(raw.toString())}})
    return {status,...result}
  }
  assert.ok(query())
  assert.equal((await call()).negative,0)
  const file = join(home,'memewiki-learning.db')
  assert.equal(existsSync(file),false)
  for (let i=1;i<=4;i++) {
    query()
    const id=(await call()).last.id
    const vote={action:'vote',id,helpful:false}
    assert.equal((await call(vote)).negative,i)
    assert.equal((await call(vote)).status,409)
  }
  assert.equal(query(),'')
  assert.equal((await call()).last.injected,false)
  assert.equal(readFileSync(file).includes(Buffer.from('蓝瘦香菇')),false)
  assert.equal((await call({action:'toggle',enabled:false})).enabled,false)
  assert.ok(query())
  assert.equal((await call()).last,null)
  await call({action:'toggle',enabled:true})
  assert.equal(query(),'')
  assert.equal((await call({action:'reset'})).entries,0)
  assert.ok(query())
})
