// Standalone, read-only entry point. No host configuration, registration, or network.
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { createSelector } from './prefetch.mjs'
import { HISTORY_LIMIT } from './dialog.mjs'
import { suggestNames } from './mentions.mjs'
import { createActivity } from './activity.mjs'
import { attachAdditions } from './supplements.mjs'
import { usageTotals } from './totals.mjs'

function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.flatMap(part => {
    if (typeof part === 'string') return [part]
    if (['text', 'input_text'].includes(part?.type) && typeof part.text === 'string') return [part.text]
    return []
  }).join('\n')
}

const bundled=fileURLToPath(new URL('../data/memes.db', import.meta.url))
export function openMemeWiki({ database=bundled, activityFile, now, propagation, additions=database===bundled } = {}) {
  const db = new DatabaseSync(database, { readOnly: true })
  const options={activity:activityFile ? createActivity(activityFile) : null, now, totals:usageTotals(propagation)}
  let select
  try {
    if (additions)attachAdditions(db)
    select = createSelector(db)
  } catch (error) {
    db.close()
    throw error
  }
  return {
    rating(title) {
      if (!select) throw new Error('MemeWiki is closed')
      return select.rating(title,options)
    },
    suggest(name, limit) {
      if (!select) throw new Error('MemeWiki is closed')
      return suggestNames(db, name, limit)
    },
    select(messages) {
      if (!select) throw new Error('MemeWiki is closed')
      if (!Array.isArray(messages)) throw new TypeError('Expected an array of messages')
      const turns = []
      let session
      for (let i = messages.length - 1; i >= 0 && turns.length < HISTORY_LIMIT; --i) {
        const m = messages[i]
        if (m?.role !== 'user' || (m.source?.kind && m.source.kind!=='user')) continue
        // Optional scope for hosts that multiplex sessions. Do not inherit
        // older messages from another (or an unspecified) session.
        const id = m.sessionId ?? m.session_id ?? null
        if (turns.length && id !== session) break
        session = id
        const text = textOf(m.content).trim()
        // A non-text user turn is a boundary, never replay a stale query.
        if (!text) break
        turns.push(text)
      }
      const { title, field, reason, prompt } = select(turns.reverse(),'new',options)
      return { title, field: title ? field : null, reason, prompt }
    },
    close() {
      options.activity?.close()
      if (select) db.close()
      select = null
    },
  }
}
