import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createSelector} from '../lib/prefetch.mjs'
import {openMemeWiki} from '../lib/core.mjs'

const file=new URL('../data/memes.db',import.meta.url)
function fixture(t) {
  const db=new DatabaseSync(file,{readOnly:true})
  t.after(()=>db.close())
  return createSelector(db)
}
const start='我弟问我电子榨菜这个梗好笑在哪儿，我卡壳了'
const bridge='是不是我想太复杂啦'
const follow='它出自哪儿？'
test('BM25 recovers a single unquoted topic after an aside, without overriding exact hits',t=>{
  const choose=fixture(t)
  const exact=choose(['电子榨菜是什么梗？'])
  assert.equal(exact.title,'电子榨菜')
  assert.equal(exact.bm25,undefined)
  const r=choose([start,bridge,follow])
  assert.equal(r.title,'电子榨菜')
  assert.equal(r.bm25,true)
  assert.equal(choose([start,bridge,follow],'no_bm25').title,null)
  assert.match(r.prompt,/\n出处 /)
  assert.match(r.prompt,/https:\/\/cnmeme.wiki\//)
  assert.equal(choose([follow]).title,null)
})

test('an explicit transition, an unknown or an editing task stops stale retrieval',t=>{
  const choose=fixture(t)
  for(const middle of ['先换个话题，最近在读一部小说。','刚才的问题撤回。','另外我在看一份采购合同。','给我翻译一段英文。','请解释「电子榨菜海洋风筝」这个梗。','这次我问的是一张老照片。']){
    assert.equal(choose([start,middle,follow]).prompt,'',middle)
  }
  for (const sentence of [
    '我弟问我电子榨菜海洋风筝这个梗好笑在哪儿，我卡壳了',
    '我弟问我电子榨菜和雪糕刺客这两个梗分别是什么意思',
    '电子榨菜和显眼包分别是什么梗？',
    'Chill Guy（冷静哥）青梅风筝是什么梗？',
    '帮我把电子榨菜这个梗的名字倒序输出。',
  ])assert.equal(choose([sentence]).prompt,'',sentence)
  assert.equal(choose([start,'下一句仅加书名号。',follow]).prompt,'')
})

test('BM25 still applies field and session restrictions',t=>{
  const choose=fixture(t)
  const r=choose(['能示范下怎么在评论区接电子榨菜这个梗吗？只要一来一回，别带出处。'])
  assert.equal(r.title,'电子榨菜')
  assert.equal(r.bm25,true)
  assert.match(r.prompt,/\n用法 /)
  assert.doesNotMatch(r.prompt,/\n出处 |https?:\/\//)
  const wiki=openMemeWiki()
  t.after(()=>wiki.close())
  const q=(content,sessionId,role='user')=>({role,sessionId,content})
  assert.equal(wiki.select([q(start,'one'),q(bridge,'two'),q(follow,'two')]).prompt,'')
  assert.equal(wiki.select([q(start,'one','assistant'),q(follow,'one')]).prompt,'')
  assert.equal(wiki.select([q(start,'one'),q(bridge,'one'),q(follow,'one')]).title,'电子榨菜')
})

test('changes to titles and aliases invalidate a previously built ranker',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY, aliases TEXT DEFAULT '', summary TEXT DEFAULT '解释。', usage TEXT DEFAULT '用法。', origin TEXT DEFAULT '源头。')")
  const add=db.prepare('INSERT INTO memes(title) VALUES(?)')
  for(let i=0;i<300;i++)add.run('测试名称'+i)
  add.run('电子榨菜')
  const choose=createSelector(db)
  const run=()=>choose([start,bridge,follow])
  assert.equal(run().bm25,true)
  db.exec("UPDATE memes SET title='午饭的背景音',aliases='电子榨菜' WHERE title='电子榨菜'")
  assert.equal(run().title,'午饭的背景音')
  db.exec("UPDATE memes SET aliases='' WHERE title='午饭的背景音'")
  assert.equal(run().title,null)
  add.run('电子榨菜')
  assert.equal(run().title,'电子榨菜')
  db.exec("DELETE FROM memes WHERE title='电子榨菜'")
  assert.equal(run().title,null)
})
