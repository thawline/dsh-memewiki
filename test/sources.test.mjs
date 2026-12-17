import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {openMemeWiki} from '../lib/core.mjs'
import {sourceReader,saveSources} from '../lib/sources.mjs'
import {createSelector} from '../lib/prefetch.mjs'
import {extractEntry,importEntry} from '../lib/import.mjs'

test('三级标题的来源、用法和衍生各自保留全文',()=>{
  const item={title:'人机样例',summary:'来源 直播里说到“草莓…',content_html:'<h3>来源</h3><p>第一段。</p><p>后面提到“草莓塔”。</p><h3>用法</h3><p>这里才是用法。</p><h3>衍生</h3><p>其他。</p>'}
  const x=importEntry(item)
  assert.equal(x.origin,'第一段。\n\n后面提到“草莓塔”。')
  assert.equal(x.usage,'这里才是用法。')
  assert.match(x.other,/其他。/)
  assert(!x.summary.endsWith('…'))
  const old=extractEntry({title:'问答',content_html:'<h2>来源</h2><p>第一段。</p><h3>解释</h3><p>第二段。</p><h2>用法</h2><p>接话。</p>'})
  assert.equal(old.origin,'第一段。\n\n第二段。')
})

test('仅在查出处时给完整原文及实际资料链接，未收录的本地词不拼造链接', t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('create table memes(title text primary key,slug text,aliases text,usage text,summary text,origin text)')
  const put=db.prepare('insert into memes values(?,?,?,?,?,?)')
  const origin='一件事。'.repeat(166)+'后来才有这个绰号。'
  put.run('人机样例','测试?#','','用法。','简短解释。',origin)
  put.run('无出处词','无出处词','','用法。','等候确认。','')
  const select=createSelector(db)
  const ask=(...a)=>select(a).prompt
  assert(!ask('人机样例来源').includes('https'))
  saveSources(db,[{title:'人机样例',slug:'测试?#',source_video:{bvid:'BV1aNHSeuENh'}}])
  for(const words of [['人机样例是什么梗？','给我完整出处和链接'],['人机样例从哪里出来的？'],['人机样例的来源'],['介绍一下人机样例的来源'],['「人机样例」的详细出处是什么？']]){
    const reply=ask(...words)
    assert(reply.includes(origin),words.join('|'))
    assert(reply.includes(encodeURIComponent('测试?#')))
    assert(reply.includes('https://www.bilibili.com/video/BV1aNHSeuENh/'))
  }
  assert.match(ask('无出处词的来源'),/暂无可确认/)
  assert.doesNotMatch(ask('无出处词的来源'),/https|等候确认/)
  assert.doesNotMatch(ask('人机样例是什么意思？','只给来源链接'),/后来才/)
  assert.doesNotMatch(ask('人机样例出处，不要链接'),/https/)
  for(const q of ['「人机样例」是什么意思？','人机样例怎么接？','详细介绍人机样例','人机样例是什么意思？别说来历。']){
    assert.doesNotMatch(ask(q),/https|一件事|后来才/)
  }
  assert.equal(ask('人机样例是什么意思？','换个话题。','来源呢？'),'')
  assert.equal(ask('下条请原样照抄','人机样例的出处呢？'),'')
})

test('校验出处标识，不拼接任意域名，标题相同但站内标识不同不挂链接',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const item={title:'词一',slug:'词一',source_video:{bvid:'BV1234/evil'}}
  saveSources(db,[item,{title:'词二',slug:'..'}])
  const links=sourceReader(db)
  assert.equal(links(item).video,'')
  assert.equal(links({...item,slug:'本地'}),null)
  assert.equal(links({title:'词二',slug:'..'}),null)
})

test('人机学姐的来历能读到草莓塔之后，日常对话不附链接',t=>{
  const w=openMemeWiki()
  t.after(()=>w.close())
  const ask=(...a)=>w.select(a.map(content=>({role:'user',content})))
  const short=ask('人机学姐是什么意思？')
  assert.equal(short.title,'人机学姐')
  assert.doesNotMatch(short.prompt,/https|草莓塔|小树林/)
  const full=ask('人机学姐是什么意思？','出处呢？')
  assert.match(full.prompt,/草莓塔.*小树林.*被网友戏称为“人机学姐”。/)
  assert.match(full.prompt,/BV1aNHSeuENh/)
  assert.equal(ask('人机学姐这个梗是从哪里出来的？').field,'origin')
})
