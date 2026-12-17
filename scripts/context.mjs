// One UTF-8 JSON request per line. Reuse the database cache, never the caller's messages.
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { openMemeWiki } from '../lib/core.mjs'

const wiki = openMemeWiki()
try {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of input) {
    let result
    try {
      const { messages } = JSON.parse(line)
      result = wiki.select(messages)
    } catch (error) {
      result = { error: error instanceof SyntaxError || error instanceof TypeError ? 'invalid_request' : 'selection_failed' }
    }
    if (!process.stdout.write(JSON.stringify(result) + '\n')) await once(process.stdout, 'drain')
  }
} finally {
  wiki.close()
}
