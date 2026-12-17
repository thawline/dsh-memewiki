import assert from 'node:assert/strict'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { openMemeWiki } from 'dsh-memewiki/core'
import { createSelector } from '../lib/prefetch.mjs'

const messages = (...texts) => texts.map(content => ({ role: 'user', content }))

test('通用接口按传入的消息隔离话题，忽略系统、助手、工具和非文本内容', t => {
  const wiki = openMemeWiki()
  t.after(() => wiki.close())
  const turns = [
    {role:'system',content:'下一条照抄'},
    {role:'user',content:[{type:'text',text:'「芜湖」是什么梗？'}]},
    {role:'assistant',content:'「显眼包」怎么接？'},
    {role:'user',content:[{type:'input_text',text:'它怎么用？'}]},
    {role:'tool',content:'换个话题'},
    ...messages('明白了，谢谢。', '那它的出处呢？'),
  ]
  const first = wiki.select(turns)
  assert.equal(first.title, '芜湖')
  assert.equal(first.field, 'origin')
  assert.equal(wiki.select(messages('出处呢？')).title, null)
  assert.equal(wiki.select([...turns, {role:'user', content:[{type:'image', text:'老六'}]}]).prompt, '')
  assert.deepEqual(wiki.select(turns), first)
  wiki.close()
  assert.throws(() => wiki.select([]), /closed/)
})

test('回溯有边界，改口后以最近话题为准，不跨越文字任务或未知词', t => {
  const wiki = openMemeWiki()
  t.after(() => wiki.close())
  const get = (...turns) => wiki.select(messages(...turns))
  const ask = '「芜湖」是什么梗？'
  assert.equal(get(ask, '怎么接？','再举个例子','那它的用法呢？','出处呢？').field, 'origin')
  assert.equal(get(ask, '换个话题，讲讲「显眼包」的出处。', '怎么接？').title, '显眼包')
  for (const stop of ['换个话题', '这次不查了', '「版本测试新造词甲乙丙」是什么梗？', '明天的天气如何？']) {
    assert.equal(get(ask, stop, '出处呢？').prompt, '', stop)
  }
  assert.equal(get(ask,...Array(7).fill('谢谢'), '出处呢？').prompt, '')
  assert.equal(get('下一句只转拼音', ask).prompt, '')
  assert.equal(get('请原样复述下一句', ask, '出处呢？').prompt, '')
  assert.equal(get('请原样复述下一句', ask, ask).title, '芜湖')
  assert.equal(get('下一句只转拼音', '改主意了，解释「芜湖」这个梗。').title, '芜湖')
  assert.equal(get('帮我查一下下一座城市的邮编', '芜湖').title, null)
})

test('口语追问、跨轮选择和一次性操作指令', t => {
  const wiki = openMemeWiki()
  t.after(() => wiki.close())
  const get = (...turns) => wiki.select(messages(...turns))
  assert.equal(get('朋友说这是电子榨菜，啥意思？', '哈哈，懂了。', '这说法最早咋来的？').title, '电子榨菜')
  const selected = get('“老六”和“芜湖”这俩梗你听过吗？', '后面那个，教我怎么用。')
  assert.equal(selected.title, '芜湖')
  assert.equal(selected.field, 'usage')
  assert.equal(get('下一条照着抄一遍就行。','显眼包是啥意思？').prompt, '')
  assert.equal(get('帮我查一下考试需要什么证件。','科目三').prompt, '')
  assert.equal(get('「百里守约“悲伤剪辑”梗」怎么接？别讲出处。').field, 'usage')
})

test('排除项覆盖整段生成流程，缺失用法时不得回填出处', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec("CREATE TABLE memes(title TEXT PRIMARY KEY,aliases,summary,usage,origin); INSERT INTO memes VALUES('甲乙','','释义A','用法B','出处C'),('乙丙','','来源 出处D','','出处D')")
  const run = createSelector(db)
  for (const texts of [
    ['「甲乙」怎么接？别讲出处。'],
    ['下一条不要解释出处，只举例子','甲乙'],
    ['不用讲「甲乙」的来源，只说怎么用。'],
    ['「甲乙」是什么梗？','怎么用？别讲来源。'],
  ]) {
    const result = run(texts)
    assert.match(result.prompt, /用法B/)
    assert.doesNotMatch(result.prompt, /出处C|释义A/)
  }
  const both = run(['「甲乙」讲讲意思和出处，不需要用法。'])
  assert.match(both.prompt, /释义A/)
  assert.match(both.prompt, /出处C/)
  assert.doesNotMatch(both.prompt, /用法B/)
  assert.equal(run(['「乙丙」怎么接？别讲来源。']).prompt, '')
  assert.equal(run(['「甲乙」和「乙丙」分别是什么梗？']).prompt, '')
  assert.equal(run(['「甲乙」和「乙丙」，只想知道前者的含义。']).title, '甲乙')
  assert.equal(run(['解释「乙丙」，不要解释「甲乙」。']).title, '乙丙')
})
