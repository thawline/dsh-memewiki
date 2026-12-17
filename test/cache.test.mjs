import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { createRowCache } from '../lib/cache.mjs'

function fixture(t, options) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE memes (title TEXT PRIMARY KEY, summary TEXT, usage TEXT)')
  const insert = db.prepare('INSERT INTO memes VALUES (?, ?, ?)')
  for (const title of ['甲', '乙', '丙', '丁']) insert.run(title, '释义', '用法')
  return { db, cache: createRowCache(db, options) }
}

test('预热后直接提升，重复预热不污染命中统计或创建副本', t => {
  const { cache } = fixture(t)
  const row = cache.prefetch('甲')
  assert.deepEqual({ ...row }, { title: '甲', summary: '释义', usage: '用法' })
  assert.equal(cache.prefetch('甲'), row)
  assert.deepEqual(cache.stats(), { hot: 0, warm: 1, hits: 0, misses: 0 })
  assert.equal(cache.get('甲'), row)
  assert.equal(cache.prefetch('甲'), row)
  assert.deepEqual(cache.stats(), { hot: 1, warm: 0, hits: 1, misses: 0 })
})

test('热层按真实访问顺序降级，温层按最近使用顺序淘汰', t => {
  const { cache } = fixture(t, { hot: 2, warm: 1 })
  const a = cache.get('甲')
  const b = cache.get('乙')
  cache.get('甲')
  cache.prefetch('乙')
  cache.get('丙')
  cache.prefetch('丁')
  assert.equal(cache.get('甲'), a)
  assert.notEqual(cache.get('乙'), b)
  assert.deepEqual(cache.stats(), { hot: 2, warm: 1, hits: 2, misses: 4 })
})

test('温层命中晋升时先腾出位置，保留本次被降级的热层词条', t => {
  const { cache } = fixture(t, { hot: 1, warm: 1 })
  const a = cache.get('甲')
  const b = cache.get('乙')
  assert.equal(cache.get('甲'), a)
  assert.equal(cache.get('乙'), b)
  assert.deepEqual(cache.stats(), { hot: 1, warm: 1, hits: 2, misses: 2 })
})

test('未收录返回 null，清空缓存后可见改动', t => {
  const { db, cache } = fixture(t)
  assert.equal(cache.get('未知'), null)
  assert.equal(cache.prefetch('未知'), null)
  cache.get('甲')
  cache.prefetch('乙')
  db.exec("UPDATE memes SET summary='新版'")
  cache.clear()
  assert.deepEqual(cache.stats(), { hot: 0, warm: 0, hits: 0, misses: 0 })
  assert.equal(cache.get('甲').summary, '新版')
  assert.equal(cache.get('乙').summary, '新版')
})

test('支持容量设为零，拒绝非法容量', t => {
  const { db, cache } = fixture(t, { hot: 0, warm: 0 })
  cache.prefetch('乙')
  assert.equal(cache.get('乙').usage, '用法')
  assert.deepEqual(cache.stats(), { hot: 0, warm: 0, hits: 0, misses: 1 })
  assert.throws(() => createRowCache(db, { warm: -1 }), RangeError)
})
