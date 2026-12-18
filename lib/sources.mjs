import {editorialLinks,contextualLinks} from './supplements.mjs'
// Only verified feed rows get a site link. A user-created slug alone is not evidence.
const validVideo = /^BV[a-zA-Z0-9]{10}$/
const clean = s => typeof s==='string' ? s.replace(/[\s\p{Cc}\p{Cf}]+/gu,' ').trim().slice(0,180) : ''
export function saveSources(db, items) {
  db.exec('CREATE TABLE IF NOT EXISTS meme_sources (title TEXT PRIMARY KEY, slug TEXT NOT NULL, bvid TEXT, video TEXT, author TEXT)')
  const put = db.prepare('INSERT OR REPLACE INTO meme_sources(title,slug,bvid,video,author) VALUES(?,?,?,?,?)')
  for(const item of items) {
    const video=item.source_video
    const ok=typeof video?.bvid==='string' && validVideo.test(video.bvid)
    put.run(item.title,item.slug,ok?video.bvid:'',ok?clean(video.title):'',ok?clean(video.creator_name):'')
  }
}

export function sourceReader(db) {
  // Older databases and local-only fixtures have no public metadata.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meme_sources'").get())return ()=>null
  const lookup=db.prepare('SELECT * FROM meme_sources WHERE title=? AND slug=?')
  return row=>{
    const extra=contextualLinks(row) || editorialLinks(row)
    if(extra)return extra
    const slug=row?.slug
    if (!slug || /^[.]{1,2}$|[\\/\p{Cc}]/u.test(slug) || !slug.isWellFormed())return null
    const match=lookup.get(row.title,slug)
    if (!match)return null
    const wiki='https://cnmeme.wiki/entry/'+encodeURIComponent(slug)
    const video=validVideo.test(match.bvid)?'https://www.bilibili.com/video/'+match.bvid+'/':''
    return {wiki,video,caption:video?clean(match.video):'',author:video?clean(match.author):''}
  }
}

// Origin is a separate, explicit request. Do not render the short list summary
// as evidence, and never promote a community explainer to the first occurrence.
export function originText(row, links, {linkOnly=false,hideLinks=false}={}) {
  const text=String(row.origin??'').trim()
  const lines=[]
  if(!linkOnly || !links || hideLinks) {
    if (!text) lines.push('出处 暂无可确认的原始出处，请勿推测首创者或时间。')
    else if (text.length<=6000) lines.push('出处 '+text)
    else {
      // Only for unusually large user imports. Keep whole sentences and point
      // the user to the unabridged entry, including for unlinked local data.
      const end=text.slice(0,6000).search(/[。！？\n][^。！？\n]*$/u)
      lines.push('出处 '+(end>=0?text.slice(0,end+1)+'\n':'')+'资料过长，全文请查看词条的出处栏。')
    }
  }
  if(links && !hideLinks){
    lines.push('资料链接 '+links.wiki)
    if(links.video)lines.push('相关视频（不代表首发） '+links.video)
  }
  return lines.join('\n')
}
