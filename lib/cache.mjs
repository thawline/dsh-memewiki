// 两层共用一条预编译查询。调用方检测到词库变化时调用 clear()。
export function createRowCache(db, { hot = 16, warm = 128 } = {}) {
  for (const limit of [hot, warm]) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('缓存容量须为非负整数')
  }
  const byTitle = db.prepare('SELECT * FROM memes WHERE title=?')
  const active = new Map()
  const reserve = new Map()
  let hits = 0
  let misses = 0

  function read(title) {
    const row = byTitle.get(title)
    return row ? Object.freeze(row) : null
  }

  // Map 按插入顺序迭代，删除后再写入将该项移到最近使用的一端。
  function keepWarm(title, row) {
    if (!warm) return
    reserve.delete(title)
    reserve.set(title, row)
    if (reserve.size > warm) reserve.delete(reserve.keys().next().value)
  }

  function prefetch(title) {
    // 预取不改变热层的使用顺序，也不计入真实请求的命中率。
    if (active.has(title)) return active.get(title)
    const row = reserve.get(title) ?? read(title)
    if (row) keepWarm(title, row)
    return row
  }

  function get(title) {
    let row = active.get(title) ?? reserve.get(title)
    if (row) {
      hits++
      active.delete(title)
      reserve.delete(title)
    } else {
      misses++
      row = read(title)
      if (!row) return null
    }
    active.set(title, row)
    if (active.size > hot) {
      const [oldest, demoted] = active.entries().next().value
      active.delete(oldest)
      keepWarm(oldest, demoted)
    }
    return row
  }

  function clear() {
    active.clear()
    reserve.clear()
    hits = misses = 0
  }

  return { get, prefetch, clear, stats: () => ({ hot: active.size, warm: reserve.size, hits, misses }) }
}
