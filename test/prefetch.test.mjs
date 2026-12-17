import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createSelector, recentUsers } from '../lib/prefetch.mjs'

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE memes (title TEXT PRIMARY KEY, aliases TEXT)')
  const insert = db.prepare('INSERT INTO memes VALUES (?, ?)')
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

test('长标题、别名、短查询与未收录词', t => {
  const select = fixture(t)
  assert.equal(select(['请问，「我看不懂，但我大受震撼」是什么梗？']).title, '我看不懂，但我大受震撼')
  assert.equal(select(['WUHU是什么梗？']).title, '芜湖')
  assert.equal(select(['码头整']).title, '去码头整点薯条')
  assert.equal(select(['「芜湖小猫球」是什么梗？']).prompt, '')
})

test('仅保留最近四条用户消息，跳过其他插件注入的文本', () => {
  const events = ['一', '二', '三', '四', '五'].map(text => ({
    type: 'user/message', payload: { text },
  }))
  events.push({ type: 'assistant/message', payload: { text: '好' } })
  events.push({ type: 'user/message', payload: { text: '提示', source: { kind: 'plugin' } } })
  const recent = recentUsers({ snapshotEvents: () => events }, p => p.text)
  assert.deepEqual(recent, ['二', '三', '四', '五'])
})
