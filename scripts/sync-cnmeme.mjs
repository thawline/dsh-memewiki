#!/usr/bin/env node
// Run against data/memes.db. The full feed detects renames, but downloads
// details only for changed records. --no-existing preserves legacy add-only
// behaviour. --approved-only reads [{slug,entry_slug}] from standard input.
// --dry-run is read-only and never creates a backup.
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { syncTargets, checkItem, prepareSync, applySync, countConflicts } from '../lib/sync.mjs'

const 根目录 = dirname(dirname(fileURLToPath(import.meta.url)))
const 词库文件 = join(根目录, 'data', 'memes.db')
const API = 'https://cnmeme.wiki/api/v1/public/memes'

const 参数 = new Set(process.argv.slice(2))
const 试运行 = 参数.has('--dry-run')
const 只加新条 = 参数.has('--no-existing')
const 审核回流 = 参数.has('--approved-only')
if (审核回流 && 只加新条) throw Error('不支持同时指定 --approved-only 和 --no-existing')

// ---------- 网络 ----------

const 等待 = (ms) => new Promise((r) => setTimeout(r, ms))

async function 取JSON(路径, 重试 = 4) {
  for (let i = 0; i < 重试; i++) {
    try {
      const res = await fetch(API + 路径, {
        headers: { 'user-agent': 'dsh-memewiki-sync' },
        signal: AbortSignal.timeout(20000),
      })
      if (res.status === 429 || res.status >= 500) {
        const 等 = Math.min(15000, 1500 * 2 ** i)
        console.log(`  ${res.status}，${(等 / 1000).toFixed(1)} 秒后重试（${i + 1}/${重试}）`)
        await 等待(等)
        continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      if (i === 重试 - 1 || /^HTTP 4\d\d$/.test(e.message)) throw e
      await 等待(1500 * (i + 1))
    }
  }
  throw new Error('重试次数用尽')
}

/** 翻完全部公开词条列表 */
async function 扫列表() {
  const 全部 = []
  const 标题集 = new Set(), 标识集 = new Set()
  let offset = 0
  let 页 = 0
  const 开始 = Date.now()
  for (;;) {
    const 数据 = await 取JSON(`?limit=30&offset=${offset}`)
    const 条 = 数据.items
    if (!Array.isArray(条) || (!条.length && 数据.has_more)) throw Error('词条列表格式不完整')
    if (!条.length) break
    for (const item of 条) {
      checkItem(item)
      const {title,slug,updated_at,source_video,aliases} = item
      if (标题集.has(title) || 标识集.has(slug)) throw Error('翻页期间列表发生重复，请稍后重试，未写库')
      标题集.add(title)
      标识集.add(slug)
      全部.push({ slug, title, updated_at, source_video, aliases })
    }
    offset += 条.length
    页++
    if (页 % 25 === 0) {
      console.log(`  已翻 ${页} 页 / ${全部.length} 条（${((Date.now() - 开始) / 1000).toFixed(0)}s）`)
    }
    if (!数据.has_more) break
    await 等待(120)
  }
  if (!全部.length) throw Error('站点未返回词条，未写库')
  return 全部
}

// Read only public fields. Never pass a token, host settings or submission
// body to this process. The caller decides which requests were approved.
async function 回执列表() {
  let raw = ''
  process.stdin.setEncoding('utf8')
  for await (const part of process.stdin) {
    raw += part
    if (raw.length > 131072) throw Error('回执列表过长')
  }
  let entries
  try { entries = JSON.parse(raw) } catch { throw Error('回执格式无效') }
  if (!Array.isArray(entries) || !entries.length || entries.length > 100) throw Error('回执数量无效')
  const slugs = new Set()
  const valid = s => typeof s === 'string' && s.trim() && s.length <= 1024 && !/^(?:\.|\.\.)$|[\\/\p{Cc}]/u.test(s)
  return entries.map(x => {
    if (!valid(x?.slug) || !valid(x.entry_slug) || slugs.has(x.entry_slug)) throw Error('回执中的词条标识无效或重复')
    slugs.add(x.entry_slug)
    return {slug:x.entry_slug, previousSlug:x.slug}
  })
}

async function 拉详情(slug, listed) {
  const data = await 取JSON('/' + encodeURIComponent(slug))
  const detail = data?.item ?? data
  checkItem({ ...detail, updated_at:detail?.updated_at ?? listed?.updated_at })
  if (detail.slug !== slug) throw Error('站点已改名，请重新获取状态')
  return detail
}

async function 同步(db) {
  db.exec('PRAGMA busy_timeout = 8000')
  const 版本 = db.prepare('PRAGMA data_version')
  const 起始版本 = 版本.get().data_version
  const 数量 = db.prepare('SELECT COUNT(*) AS n FROM memes')
  const 本地数 = 数量.get().n
  const report = {added:0, updated:0, renamed:0, conflicts:countConflicts(db), failed:0, total:本地数, applied:[]}
  function 完成() {
    const {total, added, updated, renamed, conflicts, failed} = report
    console.log('完成：'+本地数+' → '+total+' 条（新增 '+added+'，更新 '+updated+(failed?'，失败 '+failed:'')+'）')
    if (renamed) console.log('其中改名 '+renamed+' 条')
    if (conflicts) console.log('已保留本地修改，待核对字段 '+conflicts+' 个')
    console.log('SYNC_RESULT '+JSON.stringify(report))
    if (failed) process.exitCode = 2
  }
  function 失败(title,error) {
    report.failed++
    console.log('  失败：'+title+'（'+error+'）')
  }
  console.log('本地词库 '+本地数+' 条')
  let feed
  if (审核回流) {
    const receipts = await 回执列表()
    feed = []
    for (const [index,{slug,previousSlug}] of receipts.entries()) {
      try {
        const item = await 拉详情(slug)
        feed.push({...item,previousSlug})
      } catch (error) { 失败(slug,error.message) }
      if ((index+1)%10 === 0) console.log('  审核回流 '+(index+1)+'/'+receipts.length)
      await 等待(250)
    }
  } else {
    console.log('扫描 cnmeme.wiki 公开词条列表…')
    feed = await 扫列表()
    console.log('站点公开词条 '+feed.length+' 条')
  }
  const {targets, failures, applied} = syncTargets(db,feed,{approved:审核回流,addOnly:只加新条})
  failures.forEach(x => 失败(x.title,x.error))
  const insert = targets.filter(t => !t.old).length
  console.log('新增 '+insert+' 条，需更新 '+(targets.length-insert)+' 条')
  const ready = []
  for (const [index,target] of targets.entries()) {
    const {item} = target
    try {
      const detail = 审核回流 ? item : await 拉详情(item.slug,item)
      ready.push(prepareSync(target, detail))
    } catch (error) { 失败(item.title,error.message) }
    if ((index+1)%10 === 0) console.log('  详情 '+(index+1)+'/'+targets.length)
    if (!审核回流) await 等待(250)
  }
  if (试运行) {
    for (const {old,item} of ready) console.log('[试运行] '+(old?'更新 ':'新增 ')+item.title)
    if (report.failed) process.exitCode = 2
    return
  }
  if (版本.get().data_version !== 起始版本) {
    console.error('下载期间本地词库发生变化，请重新同步。')
    process.exitCode = 2
    return
  }

  if (ready.length) {
    const 备份 = 词库文件+'.bak-'+new Date().toISOString().replace(/\D/g,'')
    db.prepare('VACUUM INTO ?').run(备份)
    db.exec('BEGIN IMMEDIATE')
    try {
      if (版本.get().data_version !== 起始版本) throw Error('备份期间词库发生变化，请重新同步。')
      Object.assign(report,applySync(db, ready))
      report.total = 数量.get().n
      report.conflicts = countConflicts(db)
      db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)')
      const set = db.prepare('INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)')
      if (!只加新条 && !审核回流 && !report.failed) {
        const latest = feed.reduce((time,x) => Math.max(time,Date.parse(x.updated_at)),0)
        const prior = Date.parse(db.prepare("SELECT value FROM meta WHERE key='built_at'").get()?.value)
        if (latest > prior) set.run('built_at',new Date(latest).toISOString())
      }
      set.run('count',String(report.total))
      set.run('source','cnmeme.wiki /api/v1/public/memes')
      db.exec('COMMIT')
      console.log('备份：'+备份)
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  if (审核回流) report.applied = [...applied, ...ready.map(x => x.item.slug)]
  完成()
}

if (!existsSync(词库文件)) throw Error('没找到词库：' + 词库文件)
const db = new DatabaseSync(词库文件, { readOnly:试运行 })
try {
  await 同步(db)
} catch (error) {
  console.error('同步失败：'+error.message)
  process.exitCode = 1
} finally {
  db.close()
}
