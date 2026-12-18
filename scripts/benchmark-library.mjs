/** Offline regression check. Never opens the database for writing or calls a model. */
import { DatabaseSync } from 'node:sqlite'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'

const root = resolve(process.argv[2] || join(import.meta.dirname, '..'))
const file = process.argv[3] ? resolve(process.argv[3]) : null
if (file && !file.endsWith('.json')) throw Error('请用 .json 文件保存测试结果。')
const { openMemeWiki } = await import(pathToFileURL(join(root, 'lib/core.mjs')))
const db = new DatabaseSync(join(root, 'data/memes.db'), { readOnly: true })
const { addSpelling } = await import(pathToFileURL(join(root, 'lib/retro.mjs')))
const { attachAdditions, inContext } = await import(pathToFileURL(join(root, 'lib/supplements.mjs')))
const { sourceReader } = await import(pathToFileURL(join(root,'lib/sources.mjs')))
attachAdditions(db)
const wiki = openMemeWiki()
const catalog = db.prepare('SELECT title, aliases, origin, slug, summary FROM memes ORDER BY title').all().map(row=>inContext(row))
addSpelling(catalog)
const rows = catalog.filter(row=>wiki.rating(row.title)?.recommended)
if (!rows.length)throw Error('精选梗库为空，停止测评')
const reader=sourceReader(db)
const refs = new Map(rows.map(r=>[r.title,reader(r)]))
db.close()
const titles = new Set(catalog.map(r => r.title))
const names = new Map()
for (const row of catalog) {
  for (const a of (row.aliases || '').split(',').map(s => s.trim()).filter(Boolean)) {
    if (titles.has(a)) continue
    names.set(a, names.has(a) && names.get(a) !== row.title ? null : row.title)
  }
}
const selected = new Set(rows.map(row=>row.title))
const aliasRows = [...names].filter(([,r]) => selected.has(r)).map(([alias,title]) => ({alias,title}))
const report = { scope:'recommended', titles: rows.length, uniqueAliases: aliasRows.length, tests: [] }
const labels = [
  ['X是什么梗？', 'meaning'],
  ['「X」是什么意思？', 'meaning'],
  ['「X」怎么接？', 'usage'],
  ['X的出处是什么？', 'origin'],
  ['X有原视频吗？', 'origin'],
  ['「X」有原视频吗？', 'origin'],
  ['求X的原片链接', 'origin'],
  ['能给我X的出处链接吗？', 'origin'],
  ['求一下X的原视频', 'origin'],
  ['「X」是什么意思？\n出处呢？', 'origin'],
  ['「X」是什么意思？不要讲出处。', 'omit'],
  ['原样抄写下面这句话，别解释。\nX有原视频吗？', 'skip'],
  ['X是什么梗？', 'meaning', true],
  ['「X」有原视频吗？', 'origin', true],
  ['X有原视频吗？', 'origin', true],
]
try {
  for (const [pattern, intent, aliases] of labels) {
    const sample = aliases ? aliasRows : rows
    const result = { pattern, aliases: !!aliases, n: sample.length, pass: 0, skipped: 0, wrong: 0, invalid: 0, examples: [] }
    for (const row of sample) {
      const name = aliases ? row.alias : row.title
      const turns = pattern.split('\n').map(s => ({ role: 'user', content: s.replace('X', () => name) }))
      const { title, field, prompt, reason } = wiki.select(turns)
      const ref = refs.get(row.title)
      const link = ref?.wiki
      const video = ref?.video
      const hasSource = /\n(?:出处|资料链接|相关视频（不代表首发）) /.test(prompt)
      let metric
      if (intent === 'skip') metric = !title && !prompt ? 'pass' : 'invalid'
      else if (!title) metric = 'skipped'
      else if (title !== row.title) metric = 'wrong'
      else if (intent === 'origin') {
        const complete = pattern !== 'X的出处是什么？' || !row.origin || prompt.includes(row.origin.trim())
        metric = field === 'origin' && complete && link && prompt.includes(link) &&
          (!video || prompt.includes(video)) ? 'pass' : 'invalid'
      } else {
        metric = field === (intent === 'omit' ? 'meaning' : intent) &&
          !!prompt && !hasSource && !(link && prompt.includes(link)) ? 'pass' : 'invalid'
      }
      result[metric]++
      if (metric !== 'pass' && result.examples.length < 12) {
        result.examples.push({ name, expected: row.title, selected: title, field, reason, metric })
      }
    }
    report.tests.push(result)
    console.log(aliases ? '别名' : '主名', pattern.replace('\n', ' → '), result.pass + '/' + result.n,
      '跳过', result.skipped, '选错', result.wrong, '其他不符', result.invalid)
  }
} finally { wiki.close() }
if (file) writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
