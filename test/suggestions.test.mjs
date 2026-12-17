import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {makeMentions, suggestNames} from '../lib/mentions.mjs'
import {openMemeWiki} from '../lib/core.mjs'

test('匹配器同时找出重叠、重复及后缀词，按原字符计算边界', () => {
  const titles = ['AB','ABA','BA','BAB','ABAB','🔥打工人','打工人','工人','打工','新词','词条']
  const lookup = makeMentions(titles)
  for (const text of ['ABABABA','🔥打工人打工','新词条','没有匹配']) {
    assert.deepEqual(new Set(lookup.matching(text)), new Set(titles.filter(x => text.includes(x))))
  }
  assert.equal(lookup('提到🔥打工人这个梗。').key,'🔥打工人')
  assert.equal(lookup('提到ABAB这个梗。').key,'ABAB')
  assert.equal(lookup('提到ABAB，聊聊打工人。').ambiguous,true)
})

test('建议支持单字替换、漏字、多字和相邻对调，短词不猜，别名指向相同主名', t => {
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE memes(title TEXT PRIMARY KEY, aliases TEXT)')
  db.prepare('INSERT INTO memes VALUES (?,?)').run('电子榨菜','午餐搭档,午餐搭子')
  for (const q of ['电子炸菜','电子菜','电子榨蔬菜','电子菜榨','午餐搭当']) {
    assert.deepEqual(suggestNames(db,q),['电子榨菜'],q)
  }
  assert.deepEqual(suggestNames(db,'电子'),[])
  assert.deepEqual(suggestNames(db,'电子榨菜',0),[])
  assert.deepEqual(suggestNames(db,'午时用餐'),[])
})

test('改名沿用旧入口，错字建议不触发自动注入，投递链接使用新地址', t => {
  const wiki=openMemeWiki()
  t.after(()=>wiki.close())
  for(const [old, title] of [['升贵游戏','深柜游戏'],['爱数学瑞瑞','爱数学锐锐'],['谁能百里挑击','谁能百里挑基']]) {
    const r=wiki.select([{role:'user',content:old+'的出处是什么？'}])
    assert.equal(r.title,title)
    assert(r.prompt.includes('https://cnmeme.wiki/entry/'+encodeURIComponent(title)))
  }
  assert(wiki.suggest('人机学姐哇').includes('人机学姐'))
  assert.equal(wiki.select([{role:'user',content:'「人机学姐哇」是什么意思？'}]).title,null)
})
