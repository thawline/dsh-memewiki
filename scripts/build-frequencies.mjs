// Usage: node scripts/build-frequencies.mjs PATH/word_counter_19_more.tsv
// Derived subset of jnext/chinese_word_frequency (Apache-2.0).
// Match complete stored titles. Never treat a missing token as a zero.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
const bytes=readFileSync(process.argv[2])
const hash=createHash('sha256').update(bytes).digest('hex')
if (hash!=='72004BD188EBF67DFFFCFF4982D42C3C36D8C70B2CAD89FFCFBEE02CE179C4B8'.toLowerCase()) throw Error('词频表版本不同，请核对数据源和口径')
const db=new DatabaseSync(fileURLToPath(new URL('../data/memes.db',import.meta.url)),{readOnly:true})
const titles=new Set(db.prepare('SELECT title FROM memes').all().map(row=>row.title))
db.close()
const hits=new Map()
for(const line of bytes.toString('utf8').split(/\r?\n/)) {
  const [word,count]=line.split('\t')
  if (titles.has(word) && /^\d+$/.test(count))hits.set(word,Number(count))
}
const out=[
  '// Derived by scripts/build-frequencies.mjs from jnext/chinese_word_frequency (Apache-2.0).',
  '// Exact title subset only. Mixed senses, never used as a count of meme uses.',
  "export const corpusUrl='https://huggingface.co/datasets/jnext/chinese_word_frequency'",
  "export const corpusHash='"+hash+"'",
  'const counts=new Map([',
  ...[...hits].map(pair=>'  '+JSON.stringify(pair)+','),
  '])',
  'export const corpusCount=title=>counts.get(title)??null',''
]
writeFileSync(new URL('../lib/corpus.mjs',import.meta.url),out.join('\n'))
console.log({titles:titles.size,hits:hits.size,above:[...hits.values()].filter(n=>n>=30000).length})
