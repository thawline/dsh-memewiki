import { createHash } from 'node:crypto'
import { saveSources } from './sources.mjs'
import { importEntry } from './import.mjs'

const fields = ['usage', 'origin', 'other', 'summary', 'tags', 'aliases']
const hash = value => createHash('sha256').update(String(value ?? '')).digest('base64url').slice(0, 22)
const fingerprint = row => Object.fromEntries(fields.map(field => [field, hash(row[field])]))
const table = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
const schema = db => db.exec(
  'CREATE TABLE IF NOT EXISTS meme_sync(slug TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at TEXT NOT NULL, base TEXT NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS meme_sync_conflicts(slug TEXT NOT NULL, title TEXT NOT NULL, field TEXT NOT NULL, remote TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(slug,field));' +
  'CREATE TABLE IF NOT EXISTS meme_sync_deleted(slug TEXT PRIMARY KEY, title TEXT NOT NULL);'
)

// Only call this when building a trusted bundle, never on an unknown user's
// installation. The baseline is the shipped row after local editorial work.
export function seedSync(db, items) {
  const versions = new Map(items.map(item => [item.slug, item]))
  let n = 0
  db.exec('SAVEPOINT seed_sync')
  try {
    schema(db)
    const insert = db.prepare('INSERT OR IGNORE INTO meme_sync VALUES(?,?,?,?)')
    for (const row of db.prepare('SELECT * FROM memes').iterate()) {
      const item = versions.get(row.slug)
      if (item?.title !== row.title || !Number.isFinite(Date.parse(item.updated_at))) continue
      const base = fingerprint(row)
      const local = aliasList(row.aliases).filter(a => !aliasList(item.aliases).includes(a))
      if (local.length) base.keepAliases = local
      n += insert.run(row.slug, row.title, item.updated_at, JSON.stringify(base)).changes
    }
    db.exec('RELEASE seed_sync')
    return n
  } catch (error) {
    db.exec('ROLLBACK TO seed_sync; RELEASE seed_sync')
    throw error
  }
}

export function markDeleted(db, {slug, title}) {
  schema(db)
  slug = slug || title
  const original = db.prepare('SELECT title FROM meme_sync WHERE slug=?').get(slug)
  db.prepare('INSERT OR REPLACE INTO meme_sync_deleted VALUES(?,?)').run(slug, original?.title || title)
  db.prepare('DELETE FROM meme_sync WHERE slug=?').run(slug)
  db.prepare('DELETE FROM meme_sync_conflicts WHERE slug=?').run(slug)
  if (table(db, 'meme_sources'))db.prepare('DELETE FROM meme_sources WHERE title=?').run(title)
}

export function clearDeleted(db, {slug, title}) {
  if (table(db, 'meme_sync_deleted')) {
    db.prepare('DELETE FROM meme_sync_deleted WHERE slug=? OR title=?').run(slug || title, title)
  }
}

export function countConflicts(db) {
  return table(db, 'meme_sync_conflicts') ? db.prepare('SELECT COUNT(*) AS n FROM meme_sync_conflicts').get().n : 0
}

// The public feed has microsecond precision. Date.parse alone truncates it.
function timestamp(value) {
  const fraction = String(value).match(/\.(\d+)/)?.[1] || ''
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6))
}

export function checkItem(item) {
  if (typeof item?.title !== 'string' || !item.title.trim() || /[\r\n\0]/.test(item.title) ||
      typeof item.slug !== 'string' || !item.slug.trim() || !item.slug.isWellFormed() ||
      /^(?:\.|\.\.)$|[\\/\p{Cc}]/u.test(item.slug) ||
      typeof item.updated_at !== 'string' || !Number.isFinite(timestamp(item.updated_at))) {
    throw Error('公开词条字段不完整')
  }
}

const aliasList = aliases => Array.isArray(aliases) ? aliases : String(aliases || '').split(',').filter(Boolean)

// A title alias alone is not enough to retire another *live* entry. Normal
// scans have the complete list. Targeted imports use the receipt's old slug.
export function syncTargets(db, feed, { approved = false, addOnly = false } = {}) {
  const bySlug = new Map(), byName = new Map(), tracked = new Map(), official = new Map()
  for (const row of db.prepare('SELECT title,slug FROM memes').all()) {
    byName.set(row.title, row)
    if (row.slug) bySlug.set(row.slug, bySlug.has(row.slug) ? null : row)
  }
  const deletedSlugs = new Set(), deletedNames = new Set()
  const deleted = row => { deletedSlugs.add(row.slug); deletedNames.add(row.title) }
  if (table(db, 'meme_sync_deleted')) {
    for (const row of db.prepare('SELECT * FROM meme_sync_deleted').all()) deleted(row)
  }
  if (table(db, 'meme_sync')) {
    for (const record of db.prepare('SELECT slug,title,updated_at FROM meme_sync').all()) {
      tracked.set(record.slug, record)
      if (!bySlug.has(record.slug)) deleted(record)
      else official.set(record.title, bySlug.get(record.slug))
    }
  }
  const cutoff = table(db, 'meta') && timestamp(db.prepare("SELECT value FROM meta WHERE key='built_at'").get()?.value)
  const sourced = table(db,'meme_sources') && db.prepare('SELECT 1 FROM meme_sources WHERE title=? AND slug=?')
  const liveSlugs = new Set(feed.map(x => x.slug)), liveNames = new Set(feed.map(x => x.title))
  const targets = [], failures = [], applied = []
  const claims = new Map()
  for (const item of feed) {
    const {slug, title, previousSlug} = item
    const aliases = new Set(aliasList(item.aliases))
    const conflict = () => failures.push({title, error: '标题或标识冲突，保留本地词条'})
    const direct = bySlug.get(slug)
    const prior = approved && previousSlug ? bySlug.get(previousSlug) : undefined
    const sameName = byName.get(title)
    const candidates = new Set([direct, prior, sameName, official.get(title)].filter(x => x !== undefined))
    if (!approved && !direct) {
      for (const name of aliases) {
        const old = official.get(name) || byName.get(name)
        if (old?.slug && !liveSlugs.has(old.slug) && !liveNames.has(name)) candidates.add(old)
      }
    }
    if (candidates.size > 1 || candidates.has(null)) { conflict(); continue }
    const [old] = candidates
    if (deletedSlugs.has(slug) || deletedSlugs.has(previousSlug) || deletedNames.has(title) ||
        (!old && [...aliases].some(a => deletedNames.has(a) && !liveNames.has(a)))) {
      if (approved) applied.push(slug)
      continue
    }
    if (!old) { targets.push({item}); continue }
    if (addOnly) continue
    const base = tracked.get(old.slug)
    const previousTitle = base?.title || old.title
    const changedName = previousTitle !== title
    const moved = old.slug !== slug
    // Never reassign a private, untracked row based on a coincidental alias.
    // Legacy bundles with no source table only have a build timestamp.
    const privateRow = !base && !prior && (sourced ? !sourced.get(old.title, old.slug) : !cutoff)
    if ((privateRow && (moved || changedName)) ||
        (changedName && !aliases.has(previousTitle) && !prior) ||
        (moved && (liveSlugs.has(old.slug) || (approved && !prior)))) {
      conflict()
      continue
    }
    if (base && timestamp(item.updated_at) < timestamp(base.updated_at)) {
      if (changedName || moved) conflict()
      else if (approved) applied.push(slug)
      continue
    }
    if (!changedName && !moved && (base ? timestamp(item.updated_at) === timestamp(base.updated_at)
      : !approved && (!cutoff || timestamp(item.updated_at) <= cutoff))) {
      if (approved) applied.push(slug)
      continue
    }
    claims.set(old, (claims.get(old) || 0) + 1)
    targets.push({item, old})
  }
  const unique = targets.filter(({item, old}) => {
    if (!old || claims.get(old) === 1) return true
    failures.push({title:item.title, error:'多个站点词条指向同一本地记录，跳过改名'})
    return false
  })
  return { targets:unique, failures, applied }
}

export function prepareSync(target, detail) {
  const {item} = target
  if (!detail?.content_html || detail.slug !== item.slug || detail.title !== item.title ||
      (detail.updated_at && timestamp(detail.updated_at) !== timestamp(item.updated_at))) {
    throw Error('详情不完整或站点已变更')
  }
  const data = { ...item, ...detail }
  const remote = importEntry(data)
  if (remote.title !== item.title || remote.slug !== item.slug || !(remote.origin || remote.usage || remote.other)) {
    throw Error('没有可导入的正文')
  }
  if (/(?:…|\.{3})\s*$/u.test(remote.summary)) remote.summary = ''
  return { ...target, remote, source_video:data.source_video }
}

function mergeFields(old, incoming, state, pending) {
  const row = { ...incoming }
  const base = state ? JSON.parse(state.base) : {}
  const previousTitle = state?.title || old.title
  const renamed = previousTitle !== row.title
  const conflicts = {}
  if (state && old.title !== previousTitle && old.title !== row.title) {
    if (renamed || pending.has('title')) conflicts.title = row.title
    row.title = old.title
  }
  const example = old.usage?.startsWith('拟例　') && !renamed ? old.usage.split(/\n\s*\n/,1)[0] : ''
  if (example && row.usage && !row.usage.startsWith(example)) row.usage = example + '\n\n' + row.usage
  if (example && old.summary && !old.summary.endsWith('…') && (!state || hash(old.summary) === base.summary)) {
    row.summary = old.summary
  }
  // Editorial aliases from the trusted bundle and historical names survive
  // later revisions, even if an article only lists its most recent alias.
  const keep = new Set((base.keepAliases || []).filter(name => aliasList(old.aliases).includes(name)))
  if (renamed) keep.add(previousTitle)
  if (row.title !== incoming.title) keep.add(incoming.title)
  keep.delete(row.title)
  const includeNames = value => {
    const names = new Set([...aliasList(value), ...keep])
    names.delete(row.title)
    return [...names].join(',')
  }
  row.aliases = includeNames(row.aliases || (state && hash(old.aliases) === base.aliases ? old.aliases : ''))

  // Store the incoming value's fingerprint even on conflict. A future
  // refresh cannot silently overwrite the user's version after one pass.
  const next = fingerprint(row)
  for (const field of fields) {
    const current = old[field] || ''
    if (!row[field] && !(renamed && ['summary','usage'].includes(field))) {
      row[field] = current
      if (base[field]) next[field] = base[field]
      continue
    }
    if (current === row[field]) continue
    const modified = state ? hash(current) !== base[field] : current && !(field === 'usage' && current === example)
    if (modified) {
      if (next[field] !== base[field] || pending.has(field)) conflicts[field] = row[field]
      row[field] = current
    }
  }
  if (keep.size) next.keepAliases = [...keep]
  if (renamed || row.title !== incoming.title) row.aliases = includeNames(row.aliases)
  return {row, next, conflicts}
}

// Call in a write transaction after checking PRAGMA data_version. Inputs are
// prevalidated and refer to one read snapshot, so no network runs under lock.
export function applySync(db, ready) {
  schema(db)
  const result = {added:0, updated:0, renamed:0}
  const sources = []
  const get = db.prepare('SELECT * FROM memes WHERE title=?')
  const insert = db.prepare('INSERT INTO memes(title,slug,usage,origin,other,summary,tags,aliases) VALUES (?,?,?,?,?,?,?,?)')
  const update = db.prepare('UPDATE memes SET title=?,slug=?,usage=?,origin=?,other=?,summary=?,tags=?,aliases=? WHERE title=?')
  const track = db.prepare('INSERT OR REPLACE INTO meme_sync VALUES (?,?,?,?)')
  const addConflict = db.prepare('INSERT INTO meme_sync_conflicts VALUES (?,?,?,?,?)')
  const getBase = db.prepare('SELECT * FROM meme_sync WHERE slug=?')
  const previousConflicts = db.prepare('SELECT field FROM meme_sync_conflicts WHERE slug=?')
  const removeConflicts = db.prepare('DELETE FROM meme_sync_conflicts WHERE slug=?')
  const removeBase = db.prepare('DELETE FROM meme_sync WHERE slug=?')
  const existingSources = table(db, 'meme_sources')
  const deleteSource = existingSources && db.prepare('DELETE FROM meme_sources WHERE title=?')
  const getSource = existingSources && db.prepare('SELECT bvid,video AS title,author AS creator_name FROM meme_sources WHERE title=? AND slug=?')
  for (const {old:match, remote, item, source_video} of ready) {
    const old = match && get.get(match.title)
    if (match && (!old || old.slug !== match.slug)) throw Error('本地词条已变更，请重新同步')
    const video = source_video === undefined && old && getSource ? getSource.get(old.title,old.slug) : source_video
    const pending = new Set(old ? previousConflicts.all(old.slug).map(c => c.field) : [])
    const {row, next, conflicts} = old ? mergeFields(old, remote, getBase.get(old.slug), pending)
      : {row:remote, next:fingerprint(remote), conflicts:{}}
    const values = [row.title, row.slug, ...fields.map(k => row[k])]
    if (!old) {
      insert.run(...values)
      result.added++
    } else {
      if (old.title !== row.title || old.slug !== row.slug || fields.some(k => row[k] !== old[k])) {
        update.run(...values, old.title)
        result.updated++
      }
      if (old.title !== row.title) {
        if (deleteSource) deleteSource.run(old.title)
        result.renamed++
      }
      if (old.slug !== row.slug) removeBase.run(old.slug)
      removeConflicts.run(old.slug)
    }
    sources.push({title:row.title,slug:row.slug,source_video:video})
    track.run(item.slug, item.title, item.updated_at, JSON.stringify(next))
    for (const [field, remoteValue] of Object.entries(conflicts)) {
      addConflict.run(item.slug,row.title,field,remoteValue,item.updated_at)
    }
  }
  saveSources(db,sources)
  return result
}
