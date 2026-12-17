import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { createLearner } from '../lib/learning.mjs'

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'memewiki-test-'))
  const file = join(folder, 'profile', 'votes.sqlite')
  const a = createLearner(file)
  const b = createLearner(file)
  t.after(() => {
    a.close()
    b.close()
    if (existsSync(file)) unlinkSync(file)
    if (existsSync(dirname(file))) rmdirSync(dirname(file))
    rmdirSync(folder)
  })
  return { a, b, file }
}

const empty = { positive: 0, negative: 0, entries: 0 }

test('无投票时不建库，不接受隐式反馈', t => {
  const { a, file } = fixture(t)
  assert.equal(a.adjust('芜湖', 'usage'), 0)
  assert.deepEqual(a.stats(), empty)
  assert.throws(() => a.vote('芜湖', 'usage', 'false'), TypeError)
  assert.throws(() => a.vote('芜湖', 'other', true), TypeError)
  assert.throws(() => a.vote(' ', 'usage', false), TypeError)
  a.reset()
  assert.equal(existsSync(dirname(file)), false)
})

test('只记录摘要和数值，跨连接可见，重启后保留，支持重置', t => {
  const { a, b, file } = fixture(t)
  const title = 'private-title-不保存原文'
  const n = a.vote(title, 'usage', true)
  assert.ok(n > 0)
  assert.equal(b.adjust(title, 'usage'), n)
  assert.equal(b.adjust(title, 'meaning'), 0)
  assert.equal(b.adjust('另一个词', 'usage'), 0)
  b.vote(title, 'meaning', false)
  a.vote('另一个词', 'origin', false)
  assert.deepEqual(b.stats(), { positive: 1, negative: 2, entries: 2 })
  a.close()
  b.close()
  assert.equal(readFileSync(file).includes(Buffer.from(title)), false)
  assert.equal(a.adjust(title, 'usage'), n)
  b.reset()
  assert.deepEqual(a.stats(), empty)
  assert.equal(a.adjust(title, 'usage'), 0)
})

test('重复反馈有界，旧偏好能够反转', t => {
  const model = createLearner(':memory:')
  t.after(() => model.close())
  for (const positive of [false, true, false]) {
    for (let i = 0; i < 100; i++) {
      const delta = model.vote('典', 'bare', positive)
      assert.ok(delta >= -0.14 && delta <= 0.10)
    }
    assert.equal(model.adjust('典', 'bare') > 0, positive)
  }
  assert.deepEqual(model.stats(), { positive: 100, negative: 200, entries: 1 })
})
