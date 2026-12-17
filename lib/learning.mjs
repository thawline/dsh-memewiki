import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

const require = createRequire(import.meta.url)
const intents = ['meaning', 'origin', 'usage', 'bare']
const sigmoid = w => 1 / (1 + Math.exp(-w))

function key(title, intent) {
  const i = intents.indexOf(intent)
  if (typeof title !== 'string' || !title.trim() || i < 0) {
    throw new TypeError('无效词条或学习意图')
  }
  return [createHash('sha256').update(title.trim()).digest('hex'), i]
}

// 正负投票的最大影响不对称，优先减少用户明确拒绝的注入。
function adjustment(weight) {
  const signal = 2 * sigmoid(weight) - 1
  return signal * (signal < 0 ? 0.14 : 0.10)
}

export function createLearner(file) {
  let db, read, save

  function open(create = false) {
    if (db) return db
    if (!create && (file === ':memory:' || !existsSync(file))) return null
    if (create && file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    const { DatabaseSync } = require('node:sqlite')
    const conn = new DatabaseSync(file)
    try {
      conn.exec('PRAGMA busy_timeout = 1000')
      conn.exec(`
        CREATE TABLE IF NOT EXISTS local_votes (
          title_hash TEXT NOT NULL,
          intent INTEGER NOT NULL,
          weight REAL NOT NULL,
          positive INTEGER NOT NULL,
          negative INTEGER NOT NULL,
          PRIMARY KEY (title_hash, intent)
        ) WITHOUT ROWID
      `)
      read = conn.prepare('SELECT weight FROM local_votes WHERE title_hash = ? AND intent = ?')
      save = conn.prepare(`
        INSERT INTO local_votes (title_hash, intent, weight, positive, negative)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(title_hash, intent) DO UPDATE SET
          weight = excluded.weight,
          positive = positive + excluded.positive,
          negative = negative + excluded.negative
      `)
      db = conn
      return db
    } catch (error) {
      conn.close()
      throw error
    }
  }

  return {
    adjust(title, intent) {
      const k = key(title, intent)
      if (!open()) return 0
      return adjustment(read.get(...k)?.weight ?? 0)
    },

    vote(title, intent, helpful) {
      if (typeof helpful !== 'boolean') throw new TypeError('请明确选择有用或无用')
      const k = key(title, intent)
      const conn = open(true)
      conn.exec('BEGIN IMMEDIATE')
      try {
        const w = read.get(...k)?.weight ?? 0
        // 每个词条和意图对应一个独立特征。显式反馈到达时，执行一次
        // 带 L2 正则的逻辑回归梯度更新，旧偏好可以被后来的反向反馈纠正。
        const y = Number(helpful)
        const next = w + 0.8 * (y - sigmoid(w) - 0.04 * w)
        save.run(...k, next, y, 1 - y)
        conn.exec('COMMIT')
        return adjustment(next)
      } catch (error) {
        try { conn.exec('ROLLBACK') } catch { /* SQLite 可能已自动回滚 */ }
        throw error
      }
    },

    stats() {
      if (!open()) return { positive: 0, negative: 0, entries: 0 }
      return { ...db.prepare(`
        SELECT coalesce(sum(positive), 0) AS positive,
               coalesce(sum(negative), 0) AS negative,
               count(DISTINCT title_hash) AS entries
        FROM local_votes
      `).get() }
    },

    reset() {
      open()?.exec('DELETE FROM local_votes')
    },

    close() {
      db?.close()
      db = read = save = undefined
    },
  }
}
