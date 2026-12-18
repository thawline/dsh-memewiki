// Only an audited, same-sense cumulative usage count can establish a low total.
// A video, site, search page, generic corpus, or comment sample has no upper bound.
import {readFileSync} from 'node:fs'
export const MIN_USES=1000

function valid(row) {
  if (!row || typeof row.title!=='string' || !row.title.trim() ||
      !Number.isSafeInteger(row.count) || row.count<0 ||
      row.scope!=='cross-platform' || row.metric!=='meme-uses' ||
      row.cumulative!==true || row.senseChecked!==true ||
      !/^\d{4}-\d\d-\d\d$/.test(row.asOf) || typeof row.url!=='string')return false
  try {
    const url=new URL(row.url)
    return url.protocol==='https:' && !url.username && !url.password &&
      new Date(row.asOf).toISOString().slice(0,10)===row.asOf &&
      row.asOf <= new Date(Date.now()+8*3600000).toISOString().slice(0,10)
  }catch{return false}
}

export function usageTotals(records) {
  const totals=new Map()
  for (const row of Array.isArray(records)?records:[]) {
    if(!valid(row))continue
    const {title,count,url,asOf}=row
    const key=title.trim(), existing=totals.get(key)
    // Overlapping reports cannot be added. A higher historical total vetoes a demotion.
    if(!existing || count>existing.count || count===existing.count && asOf>existing.asOf)
      totals.set(key,Object.freeze({count,asOf,url}))
  }
  return totals
}

export function loadUsageTotals(file) {
  try {return usageTotals(JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,'')))}
  catch(err) {
    if(err.code!=='ENOENT')console.warn('[memewiki] 传播统计格式异常，未据此冷藏任何词条')
    return new Map()
  }
}
