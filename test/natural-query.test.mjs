import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createSelector } from '../lib/prefetch.mjs'
import { saveSources } from '../lib/sources.mjs'

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE memes(title TEXT PRIMARY KEY, slug TEXT, aliases TEXT, summary TEXT, usage TEXT, origin TEXT)')
  const put = db.prepare('INSERT INTO memes VALUES (?,?,?,?,?,?)')
  for (const [title, aliases = ''] of [
    ['人机学姐','小机姐,Campus Bot,共享称呼'], ['老六','共享称呼'], ['给'],
    ['芜湖'], ['下次一定'], ['看雨'], ['人机学姐和老六'], ['表情包'],
    ['夜班','NIGHT 表情包'], ['别说出处，我听过了'], ['还可以再还'], ['句子要完整'],
  ]) put.run(title,title,aliases,'独立释义。','适用场景。','完整来历。')
  saveSources(db,[
    {title:'人机学姐',slug:'人机学姐',source_video:{bvid:'BV1aNHSeuENh'}},
    {title:'老六',slug:'老六'},
  ])
  const run = createSelector(db)
  return (...turns) => run(turns)
}

test('自然索取出处和原片时，完整标题或别名优先，识别请求词与语气词', t => {
  const ask = fixture(t)
  for (const q of [
    '人机学姐有原视频吗？', '求小机姐的原片链接', '求一下人机学姐的原视频',
    '能给我 CAMPUS　bot 的出处链接吗？', '哪能看到人机学姐的原片？',
    '人机学姐的原视频能发我一下吗', '我想看看人机学姐最初那段视频',
    '「人机学姐」有原视频吗？', '有没有「小机姐」的原片链接？',
    '帮我找一下人机学姐的相关视频链接', '谁有小机姐的原始视频？',
  ]) {
    const row = ask(q)
    assert.equal(row.title,'人机学姐',q)
    assert.equal(row.field,'origin',q)
    assert.match(row.prompt,/cnmeme\.wiki\/entry\//,q)
    assert.match(row.prompt,/相关视频（不代表首发） .*BV1aNHSeuENh/,q)
    assert.doesNotMatch(row.prompt,/完整来历/,q)
  }
  for (const name of ['给','下次一定','看雨','还可以再还','人机学姐和老六','别说出处，我听过了','句子要完整']) {
    assert.equal(ask('求'+name+'的原片链接').title,name)
    assert.equal(ask(name+'有原视频吗？').title,name)
  }
  assert.equal(ask('night 表情包是什么梗？').title,'夜班')
  assert.equal(ask('求ＮＩＧＨＴ 表情包的原片链接').title,'夜班')
  assert.match(ask('人机学姐的出处是什么？').prompt,/完整来历/)
  assert.match(ask('人机学姐是什么梗？','给我完整出处和链接').prompt,/完整来历/)
})

test('明确只要原片时不拿讲解或词条页冒充，缺少资料不伪造链接', t => {
  const ask = fixture(t)
  for (const result of [
    ask('只给我人机学姐的原视频'),
    ask('求人机学姐的原片，不要讲解视频。'),
    ask('人机学姐是什么梗？','只给原片，别发讲解视频'),
  ]) {
    assert.equal(result.title,'人机学姐')
    assert.match(result.prompt,/无法确认原片/)
    assert.doesNotMatch(result.prompt,/https?:/)
  }
  assert.match(ask('老六有原视频吗？').prompt,/cnmeme\.wiki/)
  assert.doesNotMatch(ask('老六有原视频吗？').prompt,/bilibili/)
  assert.match(ask('求芜湖的原片链接').prompt,/暂无可核实/)
  assert.doesNotMatch(ask('求芜湖的原片链接').prompt,/https?:|完整来历/)
})

test('出处追问可换目标，不抢占转写、取消、歧义、原片操作或叙述', t => {
  const ask = fixture(t)
  const start = '人机学姐是什么梗？'
  for (const q of ['求原片链接','给出处链接','能给我它的出处链接吗？']) {
    assert.equal(ask(start,'我记个笔记。',q).title,'人机学姐',q)
    assert.equal(ask(start,'换个话题。',q).prompt,'',q)
  }
  assert.equal(ask(start,'求老六的原片链接').title,'老六')
  assert.equal(ask('求小机姐的原片链接','怎么接？').field,'usage')
  assert.equal(ask('原样抄写下面这句话，别解释。','人机学姐有原视频吗？').prompt,'')
  assert.equal(ask('下一条只转拼音。','能给我小机姐的出处链接吗？','出处呢？').prompt,'')
  for (const q of [
    '求「人机学姐」和芜湖的原片链接','求小机姐、老六的原片链接',
    '「老六」和「芜湖」有原视频吗？','求共享称呼的原片链接',
    '求老六测试机甲的原片链接','别给我老六的原视频','请帮我查一下「芜湖」的邮编',
    '把「人机学姐」的原片链接转成二维码','请检查「人机学姐」的原片链接是否失效',
    '昨天我转发了「人机学姐」的原视频','我找到人机学姐的原视频了。',
    '帮我下载「人机学姐」的原片','原样抄写“人机学姐有原视频吗？”',
  ]) assert.equal(ask(q).prompt,'',q)
  assert.doesNotMatch(ask('人机学姐是什么意思？不要讲出处。').prompt,/https:|完整来历/)
})
