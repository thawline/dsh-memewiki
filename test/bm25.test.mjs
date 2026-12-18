import test from 'node:test'
import assert from 'node:assert/strict'
import { makeNameRanker } from '../lib/bm25.mjs'

test('BM25 按词形计算词频和文档长度，查询重复不加分，覆盖率按不同词片计算', () => {
  const rank = makeNameRanker([{title:'甲甲乙'}, {title:'甲丙'}])
  // Document lengths are 5 and 3. Both contain 甲, with frequencies 2 and 1.
  const idf = Math.log(1 + .5 / 2.5)
  const [a, b] = rank('甲')
  assert.equal(a.key, '甲甲乙')
  assert.equal(b.key, '甲丙')
  assert.ok(Math.abs(a.score - idf * 4.4 / (2 + 1.2 * (.25 + .75 * 5 / 4))) < 1e-12)
  assert.ok(Math.abs(b.score - idf * 2.2 / (1 + 1.2 * (.25 + .75 * 3 / 4))) < 1e-12)
  assert.equal(a.coverage, 1 / 4)
  assert.equal(b.coverage, 1 / 3)
  assert.deepEqual(rank('甲丁甲'), [a,b])
  assert.equal(rank('甲甲乙')[0].coverage, 1)
})

test('能召回未出现原词的近似输入，按 Unicode 码点切分', () => {
  const rank = makeNameRanker([{title:'𠮷祥如意大礼包'}, {title:'如意算盘'}])
  const [hit] = rank('想知道𠮷祥如意大理包')
  assert.equal(hit.key, '𠮷祥如意大礼包')
  assert.equal(hit.form, hit.key)
  assert.equal(hit.coverage, 10 / 13)
  assert.equal(hit.exact, false)
  assert.equal(hit.normalized, false)
})

test('保留实际命中的别名，规范化变体和重复别名不另计文档', () => {
  const rank = makeNameRanker([{title:'67', aliases:' six seven, sixseven, 6·7, SIX SEVEN, sixseven '}])
  const canonical = makeNameRanker([{title:'67', aliases:'six seven'}])
  assert.deepEqual(rank('six seven'), canonical('six seven'))
  const [hit] = rank('请问 sixseven 的意思')
  assert.equal(hit.key, '67')
  assert.equal(hit.form, 'sixseven')
  assert.equal(hit.exact, true)
  assert.equal(hit.normalized, true)
  const [folded] = rank('６ - ７')
  assert.equal(folded.form, '67')
  assert.equal(folded.exact, false)
  assert.equal(folded.normalized, true)
  assert.equal(rank('6·7')[0].form, '6·7')
})

test('不同主名共用的别名不归给任意一方，唯一主名优先，与遍历顺序无关', () => {
  const rows = [
    {title:'甲', aliases:'公共称呼,abc'},
    {title:'乙', aliases:'公共称呼,ＡＢＣ'},
    {title:'AbC'}, {title:'X-Y'}, {title:'xy'}
  ]
  for (const order of [rows, [...rows].reverse()]) {
    const rank = makeNameRanker(order.values())
    assert.deepEqual(rank('公共称呼'), [])
    assert.deepEqual(rank('x y'), [])
    assert.equal(rank('abc')[0].key, 'AbC')
    assert.equal(rank('AbC')[0].exact, true)
  }
})

test('同一主名只取最强词形，截断前去重，连续查询和同分排序稳定', () => {
  const rows = [...'甲乙丙丁戊己庚辛壬癸'].map(c => ({title:c+'龙', aliases:c+'龙飞,'+c+'龙飞天'}))
  const rank = makeNameRanker(rows)
  const reverse = makeNameRanker([...rows].reverse())
  for (const query of ['龙', '甲龙飞天', '庚龙飞丁龙飞天', '龙', '甲龙飞天']) {
    const all = rank(query, 100)
    assert.equal(all.length, rows.length)
    assert.equal(new Set(all.map(hit => hit.key)).size, rows.length)
    assert.deepEqual(reverse(query, 100), all)
    assert.deepEqual(rank(query), all.slice(0, 3))
    assert.deepEqual(reverse(query, 1), all.slice(0, 1))
  }
  assert.equal(rank('甲龙飞天')[0].form, '甲龙飞天')
})

test('空词库、无有效词片、超长查询和无效数量均不返回候选', () => {
  assert.deepEqual(makeNameRanker([])('甲'), [])
  const rank = makeNameRanker([{title:'甲', aliases:null}])
  for (const text of [null, undefined, 123, '', '！！', '乙', '甲'.repeat(513)]) {
    assert.deepEqual(rank(text), [])
  }
  for (const limit of [-1, 0, NaN]) assert.deepEqual(rank('甲', limit), [])
  assert.equal(rank('甲'.repeat(512))[0].key, '甲')
})
