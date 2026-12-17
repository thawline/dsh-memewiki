import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createSelector} from '../lib/prefetch.mjs'
import {openMemeWiki} from '../lib/core.mjs'
import {makeMentions} from '../lib/mentions.mjs'

function setup(t) {
  const db=new DatabaseSync(':memory:')
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY, aliases TEXT DEFAULT '', summary TEXT DEFAULT '独立含义。', usage TEXT DEFAULT '该梗出自某节目。可用于形容意料之外的结果。', origin TEXT DEFAULT '出处内容。')")
  for (const title of ['老六','电子榨菜','显眼包','科目三','芜湖','雪糕刺客','企鹅','下次不敢了','出处不用说','表情包','清楚','咖啡豆','咖啡豆 困困星球']) {
    db.prepare('INSERT INTO memes(title) VALUES(?)').run(title)
  }
  t.after(()=>db.close())
  const run=createSelector(db)
  return (...turns)=>run(turns)
}

test('同一个追问只可越过保持原话题的插话', t=>{
  const get=setup(t)
  const a='群里有人提到电子榨菜这个说法。',q='那能告诉我这个词最初是怎么传开的吗？'
  for(const p of ['我记个笔记。','回答短一点，方便我做字幕。','等会，我先找张截图。']) {
    const r=get(a,p,'好呀。',q)
    assert.equal(r.title,'电子榨菜',p)
    assert.equal(r.field,'origin')
  }
  for(const p of ['另一个新梗叫天台熊猫测试词。','先讲讲这段代码。','换个话题。','只做原文记录。','现在讲「未收录甲乙丙」这个词。','帮我用中文写封求职信。']) {
    assert.equal(get(a,p,q).prompt,'',p)
  }
  for (const other of ['我养了一只猫，它是从哪来的？','新手表买好了，它怎么用？','这份文件来自哪儿？','帮我用中文写一封求职信。']) {
    assert.equal(get(a,other).prompt,'',other)
  }
})

test('词条出现在限定语和话题中的处理不同', t=>{
  const get=setup(t)
  const previous='「电子榨菜」是什么梗？', end='最早从哪来的？'
  assert.equal(get(previous,'这段请讲清楚。',end).title,'电子榨菜')
  assert.equal(get(previous,'我先找张表情包。',end).title,'电子榨菜')
  assert.equal(get(previous,'配图已经选好了。',end).title,'电子榨菜')
  assert.equal(get(previous,'我选好了新手机。',end).prompt,'')
  assert.equal(get(previous,'配图选好了，换个话题。',end).prompt,'')
  assert.equal(get(previous,'你知道清楚这个说法吗？',end).title,'清楚')
  assert.equal(get(previous,'有人提到表情包，你懂吗？',end).title,'表情包')
})

test('取消、改口和文本操作不被标题的问句覆盖', t=>{
  const get=setup(t),first='帮我解释下一个网络梗。',q='「老六」是什么梗？'
  for(const p of ['打住。','撤销上个请求。','上一条当我没说。','换个话题。','先做道数学题。']) {
    assert.equal(get(first,p,'老六').prompt,'',p)
  }
  for(const p of ['我发的下一条只抄。','下一行只统计多少字。','下一句反过来写，不要解释。','接下来只检查错别字。','下一条脱敏。']) {
    assert.equal(get(p,q).prompt,'',p)
    assert.equal(get(p,q,'出处呢？').prompt,'',p)
  }
  assert.equal(get('下一条只抄。','刚才说错了，我想问「老六」这个梗。','谢谢','出处呢？').title,'老六')
  assert.equal(get('给下一条梗翻译成家人都听得懂的大白话。','老六').field,'meaning')
})

test('真实世界问题不因题名重合而预查', t=>{
  const get=setup(t)
  for(const ask of ['查一下「芜湖」的市花。','「企鹅」的拉丁学名是什么？','「科目三」的补考要求是什么？','教我怎么用「老六」的电饭煲。']) {
    assert.equal(get(ask).prompt,'',ask)
  }
  assert.equal(get('不是问「芜湖」的市花，而是问这个梗怎么用。').field,'usage')
})

test('新旧目标同时出现时从指令确定唯一焦点，否则放弃',t=>{
  const get=setup(t),a='「老六」和「显眼包」这两个词听过吗？'
  assert.equal(get(a,'后者怎么用？','它的出处呢？').title,'显眼包')
  assert.equal(get(a,'先讲第二个的含义。','那第一个的出处呢？').title,'老六')
  assert.equal(get(a,'我先记一下。','后者的用法？').title,'显眼包')
  assert.equal(get(a,'第二个按钮怎么用？').prompt,'')
  assert.equal(get(a,'第一个是雪糕刺客，怎么用？').title,'雪糕刺客')
  assert.equal(get('别解释「老六」，解释显眼包。').title,'显眼包')
  for(const q of ['老六和「显眼包」谁更适合用来自嘲？','「老六」、显眼包和电子榨菜分别是什么意思？','讲讲显眼包、电子榨菜各自的出处。'])assert.equal(get(q).prompt,'',q)
})

test('排除出处同时移除用法里的来源句，标题中的下次和出处均不支配指令',t=>{
  const get=setup(t)
  for(const tail of ['先不讲出处。','来历不用讲。','不关心起源。','出处先放一边。','不求出处。']) {
    const r=get('「老六」怎么用？'+tail)
    assert.equal(r.field,'usage',tail)
    assert.match(r.prompt,/意料之外/)
    assert.doesNotMatch(r.prompt,/出自某节目|出处内容/)
  }
  assert.equal(get('「下次不敢了」想用它回好友一句，不用讲源头。').field,'usage')
  assert.equal(get('「出处不用说」怎么接？').field,'usage')
})

test('混合消息数组中的会话边界和外来消息不延续旧查询', t=>{
  const wiki=openMemeWiki()
  t.after(()=>wiki.close())
  const a={role:'user',content:'「电子榨菜」是什么梗？',sessionId:'A'}
  const b={role:'user',content:'它的出处呢？',session_id:'B'}
  assert.equal(wiki.select([a,b]).prompt,'')
  assert.equal(wiki.select([{...a,sessionId:'B'},b]).title,'电子榨菜')
  assert.equal(wiki.select([{...a,sessionId:'B',source:{kind:'plugin'}},b]).prompt,'')
  assert.equal(wiki.select([b]).prompt,'')
})

test('子串索引保留唯一前缀优先和 Unicode 匹配',()=>{
  const titles=['午餐电子榨菜','电子榨菜','电子食堂','雪糕刺客','🔥打工人','打工人']
  const m=makeMentions(titles)
  for(const q of ['电子','电子榨','菜','打工人','雪糕','刺客','🔥打','无结果']) {
    const prefix=titles.filter(k=>k.startsWith(q))
    const found=prefix.length?prefix:titles.filter(k=>k.includes(q))
    assert.equal(m.partial(q),found.length===1?found[0]:null,q)
  }
  assert.equal(m('网上有人提到电子榨菜这个梗。').key,'电子榨菜')
  assert.equal(m('网上有人提到电子榨菜甲乙丙这个梗。'),null)
})

test('未知长名中的空格不把同前缀短词单独变成话题', t=>{
  const get=setup(t)
  assert.equal(get('我想问的是，咖啡豆 困困星球的太空船！这个在网上什么意思？').prompt,'')
  assert.equal(get('有人提到咖啡豆 困困星球这个梗。','出处呢？').title,'咖啡豆 困困星球')
  assert.equal(get('咖啡豆 是什么梗？').title,'咖啡豆')
})

test('无歧义时识别大小写、全角和间隔，保留精确标题优先级', t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,aliases TEXT,summary TEXT DEFAULT '解释。',usage TEXT DEFAULT '用法。',origin TEXT DEFAULT '来源。')")
  for (const [title,aliases] of [['YYDS','永远的神'],['GG',''],['GG Bond',''],['ABC','昵称'],['abc','昵称']]) {
    db.prepare('INSERT INTO memes(title,aliases) VALUES(?,?)').run(title,aliases)
  }
  const select=createSelector(db)
  assert.equal(select(['ｙｙｄｓ 是什么意思？']).title,'YYDS')
  assert.equal(select(['「YyDs」是什么梗？','出处呢？']).title,'YYDS')
  assert.equal(select(['yyds']).title,null)
  assert.equal(select(['请解释下一个梗。','yyds']).title,'YYDS')
  assert.equal(select(['GG　 bond是什么梗？']).title,'GG Bond')
  assert.equal(select(['「AbC」是什么梗？']).title,null)
  assert.equal(select(['「昵称」是什么梗？']).title,null)
  assert.equal(select(['「abc」是什么梗？']).title,'abc')
  assert.equal(select(['请原样复述下一句','ＹＹＤＳ是什么梗？']).title,null)
})

test('缓存的解释不得串入受限问题，编辑后按词库版本更新',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,aliases TEXT,summary TEXT,usage TEXT,origin TEXT)")
  db.prepare('INSERT INTO memes VALUES(?,?,?,?,?)').run('示范词','','描述友好的反差。','拟例　这是一个意料之外的场面！','某次晚会。')
  const get=createSelector(db)
  const question=['「示范词」是什么意思？']
  const before=get(question)
  assert.match(before.prompt,/拟例/)
  assert.deepEqual(get(question),before)
  assert.doesNotMatch(get(['「示范词」只讲含义，别给用法和例子。']).prompt,/拟例|意料之外/)
  assert.deepEqual(get(question),before)
  db.exec("UPDATE memes SET usage='拟例　换一个完全不同的场景！'")
  assert.match(get(question).prompt,/完全不同/)
  assert.doesNotMatch(get(question).prompt,/意料之外/)
})

test('查出处允许有限的叙事插话，不能跨过引入新对象的消息',t=>{
  const get=setup(t),start='刚刷到显眼包这个梗，我来请教一下。'
  const last='你知道最早是谁说的吗？'
  assert.equal(get(start,'午饭时我同事聊到的。','我差点笑到呛水。',last).title,'显眼包')
  for(const next of ['同事刚分享了一首老歌。','她发来一份设备说明书。','接下来查快递。','这个话题说完了。','我想买一个徽章。']) {
    assert.equal(get(start,next,last).prompt,'',next)
  }
  for(const next of ['蓝牙技术最早是谁发明的？','这本书最早在哪儿出版？','我今天看了一部新剧，它是从哪儿来的？']) {
    assert.equal(get(start,next).prompt,'',next)
  }
})

test('将聊天记录里的原话与真正想用的梗分开',t=>{
  const get=setup(t)
  const r=get('同学问我“今天怎么穿得这么亮”，借显眼包这个梗回他一句，不用说来龙去脉。')
  assert.equal(r.title,'显眼包')
  assert.equal(r.field,'usage')
  assert.doesNotMatch(r.prompt,/出处内容/)
  assert.equal(get('下一句只要把猫替换成表情，其他别动。','老六').prompt,'')
  assert.equal(get('我发的下一行全都倒过来写，免解释。','显眼包').prompt,'')
})
