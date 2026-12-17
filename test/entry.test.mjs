import test from 'node:test'
import assert from 'node:assert/strict'
import {deriveSummary,prepareEntry,withoutOrigin,separateUsage,excerpt,usageExcerpt,meaningExcerpt} from '../lib/entry.mjs'
import {extractEntry,importEntry,recoverSections} from '../lib/import.mjs'

test('首句以带引号的词名加“指”定义对象时优先用完整句，区分指挥或指出', () => {
  const row = { title: '数学锐锐', summary: '来源 旧版条目…', origin: '“数学锐锐”指《爱数学》丛书中的角色锐锐。她是一位学霸。' }
  assert.equal(prepareEntry(row).summary, '“数学锐锐”指《爱数学》丛书中的角色锐锐。')
  assert.equal(deriveSummary({ ...row, origin: '“数学锐锐”指出了这个推导中的漏洞。' }).text, '')
})

test('整理摘要仅采用完整句，保留原文，避免自动覆盖人工摘要',()=>{
  const row={title:'测试',summary:'来源 一条旧摘录…',usage:'该梗主要用于调侃准备许久却没有机会发挥的情形。可配合失望的表情。',origin:'该梗来自一部作品。'}
  const clean=prepareEntry(row)
  assert.equal(clean.summary,'“测试”常用来调侃准备许久却没有机会发挥的情形。')
  assert.equal(separateUsage(clean),'可配合失望的表情。')
  assert.equal(clean.usage,row.usage)
  assert.equal(clean.origin,row.origin)
  assert.equal(prepareEntry(clean),clean)
  assert.equal(deriveSummary({...row,usage:'这个梗是指当一个人…'}).text,'')
  assert.equal(deriveSummary({...row,usage:'该梗用于形容“这句话不完整。'}).text,'')
})
test('导入可解析组合标题、HTML 实体、列表及定义，不引入脚本正文',()=>{
  const item={title:'甲乙',aliases:['测试','测试'],tags:['短语'],summary:'来源 该梗…',
    content_html:'<h2>来源</h2><p>来自 A &amp; B。<script>bad()</script></p><h2>含义</h2><p>表示对意外变化的惊讶。</p><h2>含义与用法</h2><ul><li>看到新变化时可以说&#x201C;甲乙&#x201D;。</li></ul>'}
  const parsed=extractEntry(item)
  assert.equal(parsed.origin,'来自 A & B。')
  assert.equal(parsed.aliases,'测试')
  assert.match(parsed.usage,/“甲乙”/)
  assert.equal(importEntry(item).summary,'“甲乙”表示对意外变化的惊讶。')
  assert.doesNotThrow(()=>extractEntry({title:'测试',content_html:'<h2>用法</h2><p>&#999999999;示例。</p>'}))
})
test('来源过滤按整句移除，未提及来源的原文不改写',()=>{
  assert.equal(withoutOrigin('这个词出自一段视频。适合在聊天时表示惊讶。'),'适合在聊天时表示惊讶。')
  assert.equal(withoutOrigin('这个词最早见于一段视频。'),'')
  assert.equal(withoutOrigin('例一\n例二'),'例一\n例二')
  assert.equal(withoutOrigin('这个梗来自某本书。提到“借鉴请标明出处”时可以说笑。','借鉴请标明出处'),'提到“借鉴请标明出处”时可以说笑。')
})

test('区分用例记录和首创，补回旧库分节同时保留参考资料',()=>{
  const other='含义\n某种说法。\n\n早期记录\n某年可见此用法。\n\n没有证据支持具体首创者。\n\n用法与语气\n用于开玩笑。\n\n参考资料\n参考一。'
  const a=recoverSections({other,usage:'',origin:''})
  assert.equal(a.usage,'用于开玩笑。')
  assert.match(a.origin,/不能据此认定首创.*某年.*\n\n没有证据/)
  assert.equal(a.other,other)
  const row=extractEntry({title:'测试',content_html:'<h2>使用记录</h2><p>有记录。</p><h2>怎么使用</h2><p>举例。</p>'})
  assert.match(row.origin,/不能据此认定首创/)
  assert.equal(row.usage,'举例。')
  assert.equal(recoverSections({...a,usage:'改过的文字'}).usage,'改过的文字')
})

test('有限篇幅内优先完成例句、标明拟例，截断时保护引号和 Unicode',()=>{
  assert.equal(excerpt('在朋友面前可以说“这个有趣！”接着是一段很长的文字。',16),'在朋友面前可以说“这个有趣！”')
  assert.equal(excerpt('🦊'.repeat(9),4),'🦊🦊🦊…')
  const intro='这个说法常用来形容意料之外的好运。'
  const example='例句：“只剩一张票，居然让我买到了！”'
  assert.equal(usageExcerpt(intro+'废话'.repeat(90)+'\n- '+example,45),intro+' '+example)
  assert.equal(usageExcerpt('拟例　拼手气终于轮到我了！\n\n'+intro,80),'拟例 拼手气终于轮到我了！')
})

test('梗义卡补充笑点但不重复首句，不用传播史充当解释',()=>{
  const summary='用来形容本想炫耀却当场出糗的场面。'
  const usage=summary+'这个梗出自一段视频。前后反差越大，喜剧效果越明显。'
  const row={title:'演示梗',summary,usage}
  assert.equal(meaningExcerpt(row,85),summary+' 前后反差越大，喜剧效果越明显。')
  assert.equal(meaningExcerpt(row,25),summary)
})
