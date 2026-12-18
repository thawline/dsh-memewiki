import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createSelector, recentUsers } from '../lib/prefetch.mjs'

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec("CREATE TABLE memes (title TEXT PRIMARY KEY, aliases TEXT, summary TEXT DEFAULT '含义', usage TEXT DEFAULT '用法', origin TEXT DEFAULT '来历')")
  const insert = db.prepare('INSERT INTO memes (title, aliases) VALUES (?, ?)')
  insert.run('芜湖', 'wuhu')
  insert.run('我看不懂，但我大受震撼', '')
  insert.run('去码头整点薯条', '')
  return createSelector(db, row => row.title)
}

test('同一末句按前文区分查梗与转写', t => {
  const select = fixture(t)
  assert.equal(select(['帮我解释下一个网络梗', '芜湖']).title, '芜湖')
  assert.equal(select(['请把下一条转成拼音', '芜湖']).prompt, '')
  assert.equal(select(['原样照抄下一条', '芜湖']).prompt, '')
})

test('否定针对当前分句，后续改口可以重新开启查梗', t => {
  const select = fixture(t)
  const boosted = { adjust: () => .1 }
  for (const request of [
    '可不是群里发的动画梗啊。给自然课做张卡片。',
    '也不用接谐音梗，帮我拟一条报修留言。',
    '不需要你解释评论区流行的那个梗。按地名处理。',
    '不用玩这个谐音梗，只回答它在哪个省。',
  ]) {
    assert.equal(select(['帮我查梗', request, '芜湖'], 'new', boosted).title, null, request)
  }
  for (const request of [
    '这是群里发的动画梗吗？',
    '我想确认一下是不是谐音梗。',
    '我说的不是地名是梗。',
    '我看不懂这个谐音梗。',
    '别接梗了，不过帮我查查它的出处。',
    '不是让你照抄，而是让你解释这个梗。',
    '有人说“这里不用接谐音梗”，但我想知道来历。',
  ]) assert.equal(select([request, '芜湖']).title, '芜湖', request)
})

test('字数描述和人物顺序不覆盖前文，明确的取字、数数指令优先', t => {
  const select = fixture(t)
  const ask = '帮我解个圈内的称呼。'
  for (const aside of ['就两个字。', '下面这三个字。', '是第一个人喊的。', '轮到第二个人了。']) {
    assert.equal(select([ask, '我找找。', aside, '芜湖']).title, '芜湖', aside)
    assert.equal(select(['下一词照抄', aside, '芜湖']).title, null, aside)
  }
  const play = select(['查查轮到第二个人时该怎么喊。', '我开麦了。', '芜湖'])
  assert.equal(play.title, '芜湖')
  assert.equal(play.field, 'usage')
  assert.equal(select(['最后两个字是我看不懂的缩写。', '芜湖']).title, '芜湖')
  for (const edit of [
    '只取前两个字。', '请给我第二个字。', '数数有几个字？', '只回最后一个字。', '这个谐音梗一共多少个字？',
    '这回只回复前两个字', '帮我数这几个字', '刚才说错了，只写前两个字',
  ]) {
    assert.equal(select([ask, edit, '芜湖']).title, null, edit)
  }
})

test('结合上下文理解特殊写法和称呼，普通找人或编辑任务仍跳过', t => {
  const select = fixture(t)
  for (const question of [
    '他把那句话换了一种写法。这个字是故意写的？',
    '下面这个词是特意这么拼的吗？',
    '论坛的帖子里开头就喊下面这两个字。发帖的人想找谁啊？',
    '游戏群里有人用这个称呼。指的是哪类人？',
  ]) assert.equal(select([question, '芜湖']).title, '芜湖', question)
  for (const other of [
    '他故意写错了名字，请原样照抄。',
    '学校里有人喊我，这事我该找谁？',
    '我在论坛提交了申请。接下来该找谁？',
    '论坛里有人喊这两个字。只取第一个字。',
    '是故意这么写的吗？算了，先帮我转成拼音。',
  ]) assert.equal(select([other, '芜湖']).title, null, other)
})

test('长标题、别名、短查询与未收录词', t => {
  const select = fixture(t)
  assert.equal(select(['请问，「我看不懂，但我大受震撼」是什么梗？']).title, '我看不懂，但我大受震撼')
  assert.equal(select(['WUHU是什么梗？']).title, '芜湖')
  assert.equal(select(['码头整']).title, null)
  assert.equal(select(['去码头整点薯条是什么梗？']).title, '去码头整点薯条')
  assert.equal(select(['「芜湖小猫球」是什么梗？']).prompt, '')
})

test('仅保留最近八条用户消息，跳过其他插件注入的文本', () => {
  const events = ['一', '二', '三', '四', '五', '六', '七', '八', '九'].map(text => ({
    type: 'user/message', payload: { text },
  }))
  events.push({ type: 'assistant/message', payload: { text: '好' } })
  events.push({ type: 'user/message', payload: { text: '提示', source: { kind: 'plugin' } } })
  const recent = recentUsers({ snapshotEvents: () => events }, p => p.text)
  assert.deepEqual(recent, ['二', '三', '四', '五', '六', '七', '八', '九'])
})
