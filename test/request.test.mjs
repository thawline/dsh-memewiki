import test from 'node:test'
import assert from 'node:assert/strict'
import { parseRequest, resolveReference } from '../lib/request.mjs'

test('按分句分开用法和被排除的出处，支持省略标点及改口', () => {
  for (const text of [
    '「芜湖」怎么接？别讲出处。',
    '不用告诉我「芜湖」的出处，只说它怎么接。',
    '我只想知道「芜湖」的用法，别给我讲来源。',
    '别讲出处只说用法',
    '我不是问「芜湖」的来历，而是想知道怎么用。',
  ]) {
    const { positive, excluded, ambiguous } = parseRequest(text)
    assert.deepEqual(excluded, ['origin'], text)
    assert.match(positive, /怎么接|怎么用|用法/)
    assert.doesNotMatch(positive, /出处|来源|来历/)
    assert.equal(ambiguous, false)
  }
  assert.deepEqual(parseRequest('别讲出处，改主意了，还是给我说出处。').excluded, [])
})

test('仅请求的字段、整句拒绝与非梗指令分别处理', () => {
  const result = parseRequest('我知道出处了，只讲用法，别讲含义和历史。')
  assert.equal(result.positive, '只讲用法')
  assert.equal(result.only, true)
  assert.deepEqual(result.excluded, ['origin', 'meaning'])
  assert.deepEqual(parseRequest('别详细解释，给个例子就行。').excluded, ['detail'])
  assert.deepEqual(parseRequest('不想看用法，意思是什么？').excluded, ['usage'])
  assert.equal(parseRequest('别解释这个梗，只转拼音。').positive, '只转拼音。')
  assert.equal(parseRequest('别讲出处。').positive, '')
  assert.equal(parseRequest('原样复述下一句，不要回答。').positive, '原样复述下一句，不要回答。')
})

test('多引用优先依据选项指代、目标排除和当前提问者选择', () => {
  for (const [text, expected] of [
    ['解释「芜湖」这个梗，跳过「显眼包」。', '芜湖'],
    ['解释「显眼包」，不要解释「芜湖」。', '显眼包'],
    ['「芜湖」和「显眼包」，我只想知道前者的意思。', '芜湖'],
    ['「芜湖」和「显眼包」，不要解释后者，讲讲前者的含义。', '芜湖'],
    ['“第一个”还是“第二个”，只讲后者的含义。', '第二个'],
    ['朋友说“别讲出处”，我想知道「芜湖」的来历。', '芜湖'],
    ['「A」「B」「C」，查第二个。', 'B'],
  ]) {
    const result = parseRequest(text)
    assert.equal(result.focus, expected, text)
    assert.equal(result.ambiguous, false, text)
    assert.deepEqual(result.excluded, [], text)
  }
  assert.equal(parseRequest('「芜湖」和「显眼包」分别是什么意思？').ambiguous, true)
  assert.equal(parseRequest('朋友说“甲”，同事说“乙”。').ambiguous, false)
  for (const text of ['群里说“甲”，我回复“乙”。下面这个词怎么理解？', '把“甲乙”的第一个字改成“丙”。']) {
    const result = parseRequest(text)
    assert.equal(result.ambiguous, false)
    assert.equal(result.focus, null)
    assert.equal(result.positive, text)
  }
})

test('标题内部、转述与非否定句中的词不触发排除', () => {
  for (const text of [
    '「别说出处，我不想知道」怎么接？',
    '我不是很懂「芜湖」的意思。',
    '「芜湖」是不是谐音梗？',
    '不要只说出处，还想知道用法。',
    '我不知道这个词的含义。',
    '下条原样抄写，',
  ]) {
    assert.deepEqual(parseRequest(text), {
      positive: text, excluded: [], focus: null, ambiguous: false, only: false,
    })
  }
})

test('已知的内容和明确省略的字段不遮盖真正的问题', () => {
  const request = parseRequest('这个词的意思、用法我都清楚，这两项不用讲，想知道它是从哪里流传来的。')
  assert.deepEqual(request.excluded, ['usage', 'meaning'])
  assert.equal(request.positive, '想知道它是从哪里流传来的。')
  assert.deepEqual(parseRequest('只讲含义，不举用法，也别说背景。').excluded, ['usage', 'origin'])
  assert.deepEqual(parseRequest('用法就免了，最早是谁说的？').excluded, ['usage'])
})

test('序号与位置指代能作用于本轮或上一轮的候选集', () => {
  const names = ['甲', '乙', '丙']
  assert.equal(resolveReference('后面那个，怎么接？', names), '丙')
  assert.equal(resolveReference('请说说中间那条。', names), '乙')
  assert.equal(resolveReference('查第一句。', names), '甲')
  assert.equal(resolveReference('第一句和第二句都讲讲。', names), null)
  assert.equal(resolveReference('第二个人说了什么？', names), null)
  assert.equal(resolveReference('中间那个', ['甲', '乙']), null)
  assert.equal(parseRequest('第一句“甲”，第二句“乙”。只想问第一句的用法。').focus, '甲')
  assert.equal(parseRequest('「甲」「乙」「丙」，我就中间那个没懂。').focus, '乙')
  assert.equal(parseRequest('标题是「甲」，评论写了「乙」，署名「丙」。想问评论里的词怎么用。').focus, '乙')
})
