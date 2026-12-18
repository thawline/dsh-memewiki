// Folding is for retrieval only. A match after dropping punctuation need not
// be a literal mention, so callers get both flags and the original spelling.
const fold = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

function grams(name) {
  const chars = [...name]
  const n = chars.length
  for (let i = 1; i < n; i++) chars.push(chars[i-1] + chars[i])
  return chars
}

const lexical = (a, b) => a === b ? 0 : a < b ? -1 : 1
const compare = (a, b) => b.score - a.score || b.exact - a.exact ||
  b.normalized - a.normalized || b.coverage - a.coverage ||
  (b.form === b.key) - (a.form === a.key) ||
  lexical(a.key, b.key) || lexical(a.form, b.form)

// One document per folded form. A unique title beats aliases. If two titles
// (or two aliases without a title) collide, neither can own the document.
function collectNames(rows) {
  const names = new Map()
  for (const {title, aliases} of rows) {
    for (const [index, raw] of [title, ...(aliases || '').split(',')].entries()) {
      const primary = index === 0
      const form = primary ? title : raw.trim()
      const name = fold(form)
      if (!name) continue
      const doc = names.get(name)
      if (!doc || (primary && !doc.primary)) {
        names.set(name, {key:title, primary, forms:[form]})
      } else if (doc.key === title) {
        if (!doc.forms.includes(form)) doc.forms.push(form)
      } else if (primary === doc.primary) {
        doc.key = null
      }
    }
  }
  return names
}

export function makeNameRanker(rows) {
  const docs = [], postings = new Map()
  let total = 0
  for (const [name, {key, forms}] of collectNames(rows)) {
    if (!key) continue
    forms.sort((a,b) => (b === key) - (a === key) || lexical(a,b))
    const tokens = grams(name)
    const freq = new Map()
    for (const token of tokens) freq.set(token, (freq.get(token) || 0) + 1)
    const id = docs.length
    docs.push({key, name, forms, length:tokens.length, distinct:freq.size})
    total += tokens.length
    for (const [token, count] of freq) {
      const list = postings.get(token)
      if (list) list.push(id, count)
      else postings.set(token, [id, count])
    }
  }

  // Flat [document id, term frequency, ...] lists. Replace frequencies with
  // BM25 weights once, leaving only additions in the query loop.
  const k1 = 1.2, b = .75, avg = total / (docs.length || 1)
  for (const list of postings.values()) {
    const df = list.length / 2
    const idf = Math.log(1 + (docs.length - df + .5) / (df + .5))
    for (let i = 0; i < list.length; i += 2) {
      const tf = list[i+1], length = docs[list[i]].length
      list[i+1] = idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * length / avg))
    }
  }

  const scores = new Float64Array(docs.length)
  const hits = new Uint32Array(docs.length)
  const touched = new Uint32Array(docs.length)
  return function rank(text, limit = 3) {
    limit = Math.trunc(limit)
    if (typeof text !== 'string' || text.length > 512 || !(limit > 0)) return []
    const query = fold(text)
    let count = 0
    for (const token of new Set(grams(query))) {
      const list = postings.get(token)
      if (!list) continue
      for (let i = 0; i < list.length; i += 2) {
        const id = list[i]
        if (hits[id]++ === 0) touched[count++] = id
        scores[id] += list[i+1]
      }
    }

    // Keep the strongest spelling per title. Periodically trim to the top
    // results so low-scoring documents can skip string checks and sorting.
    const best = new Map()
    let floor = 0
    for (let i = 0; i < count; i++) {
      const id = touched[i], score = scores[id], matched = hits[id]
      scores[id] = hits[id] = 0
      if (score < floor) continue
      const {key, name, forms, distinct} = docs[id]
      const match = forms.find(f => text.includes(f))
      const candidate = {key, form:match || forms[0], score,
        coverage:matched / distinct, exact:!!match, normalized:query.includes(name)}
      if (!best.has(key) || compare(candidate, best.get(key)) < 0) best.set(key, candidate)
      if (best.size >= 2 * limit) {
        const sorted = [...best.values()].sort(compare)
        floor = sorted[limit - 1].score
        for (let j = limit; j < sorted.length; j++) best.delete(sorted[j].key)
      }
    }
    return [...best.values()].sort(compare).slice(0, limit)
  }
}
