// Local feedback receipts only. No prompts, messages or credentials go to the sync worker.
const validSlug = value => typeof value === 'string' && value.trim() &&
  value.length <= 1024 && value.isWellFormed() && !/^[.]{1,2}$|[\\/\p{Cc}]/u.test(value)

function records(profile) {
  return Array.isArray(profile?.提交记录) ? profile.提交记录.filter(r => r?.请求id) : []
}

function outstanding(profile) {
  return records(profile).filter(r => !r.回流于 && r.状态 !== 'rejected')
}

function connected(profile) {
  const expires = Date.parse(profile.凭证?.expires_at)
  return !!profile.凭证?.token && (!Number.isFinite(expires) || expires > Date.now())
}

// Old clients recorded 'approved' but discarded the canonical slug. Ask again
// before trying to fetch the old URL, which could now point to a different page.
const needsLookup = r => r.状态 !== 'approved' || !validSlug(r.新slug)

export function reviewCounts(profile) {
  const rows = outstanding(profile)
  return {
    待查: rows.filter(needsLookup).length,
    待回流: rows.filter(r => r.状态 === 'approved').length,
  }
}

function approved(profile) {
  return outstanding(profile)
    .filter(r => !needsLookup(r) && validSlug(r.slug))
    .map(r => ({ request_id: r.请求id, slug: r.slug, entry_slug: r.新slug }))
}

export function markApplied(profile, batch, slugs, time) {
  const done = new Set(slugs)
  const tasks = new Map(batch.filter(x => done.has(x.entry_slug)).map(x => [String(x.request_id), x]))
  let n = 0
  for (const row of outstanding(profile)) {
    const item = tasks.get(String(row.请求id))
    if (!item || row.状态 !== 'approved' || item.slug !== row.slug || item.entry_slug !== row.新slug) continue
    row.回流于 = time
    n++
  }
  return n
}

// Batch lookup avoids starving older receipts when the latest ten await manual review.
async function getResults(ids, request) {
  const found = new Map()
  let before = null
  while (ids.size) {
    const page = await request('/requests?limit=100' + (before ? '&before_id=' + before : ''))
    if (page.状态 !== 200 || !Array.isArray(page.数据?.items)) {
      throw new Error('梗维基审核记录暂时不可用（HTTP ' + page.状态 + '）')
    }
    for (const item of page.数据.items) {
      const id = String(item?.request_id)
      if (typeof item?.status === 'string' && item.status && ids.delete(id)) found.set(id, item)
    }
    const next = page.数据.next_before_id
    if (!Number.isSafeInteger(next) || next < 1 || (before && next >= before)) break
    if (![...ids].some(id => Number(id) < next)) break
    before = next
  }
  return found
}

// One poller per plugin instance. Timers only run while there are outstanding
// submissions. A cold start and a manual refresh share the same in-flight GET.
export function createReviewRunner({ read, write, request, start, automatic = true }) {
  const controller = new AbortController()
  let timer, running, deadline, lastLookup = -Infinity
  function schedule(delay = 15_000) {
    if (!automatic || controller.signal.aborted) return
    const due = Date.now() + delay
    if (timer && deadline <= due) return
    clearTimeout(timer)
    deadline = due
    timer = setTimeout(() => {
      timer = null
      refresh().catch(() => {}) // transient failures are retried at the next scheduled check
    }, delay)
    timer.unref?.()
  }
  async function run() {
    let profile = read()
    const token = profile.凭证?.token
    if (!token) return { ok: false, error: '还没领凭证' }
    if (!connected(profile)) return { ok: false, error: '凭证已过期，请重新连接梗维基' }
    const ids = new Set(outstanding(profile).filter(needsLookup).map(row => String(row.请求id)))
    let updated = 0
    if (ids.size && Date.now() - lastLookup >= 10_000) {
      lastLookup = Date.now()
      const results = await getResults(ids, path => request(path, {
        method: 'GET', headers: { authorization: 'Bearer ' + token }, signal: controller.signal,
      }))
      // A user can submit or replace a credential while the GET is in flight.
      profile = read()
      if (controller.signal.aborted || token !== profile.凭证?.token) {
        return { ok: false, error: '审核检查已取消，请重试' }
      }
      for (const row of outstanding(profile)) {
        const item = results.get(String(row.请求id))
        if (!item) continue
        const slug = item.status === 'approved' && validSlug(item.entry_slug) ? item.entry_slug : ''
        const note = String(item.review_note || '')
        if (row.状态 === item.status && (row.审核 || '') === note && (row.新slug || '') === slug) continue
        row.状态 = item.status
        row.审核 = note
        row.新slug = slug
        updated++
      }
      if (updated && write(profile) === false) return { ok: false, error: '审核记录保存失败，请稍后刷新重试' }
    }
    const batch = approved(profile)
    if (batch.length && !controller.signal.aborted) {
      const result = start(batch)
      if (!result.ok && !result.busy) return result
      return { ok: true, 更新: updated, 回流: result.ok ? batch.length : 0 }
    }
    return { ok: true, 更新: updated, 回流: 0 }
  }
  function refresh() {
    if (controller.signal.aborted) return Promise.resolve({ ok: false, error: '插件已停止' })
    if (running) return running
    clearTimeout(timer)
    timer = null
    running = run().catch(() => ({ ok: false, error: '审核记录读取失败，请检查连接和凭证后重试' })).finally(() => {
      running = null
      if (controller.signal.aborted || !automatic) return
      const profile = read()
      if (connected(profile) && outstanding(profile).length) schedule(30 * 60_000)
    })
    return running
  }
  return {
    refresh, schedule,
    dispose() {
      clearTimeout(timer)
      controller.abort()
    },
  }
}
