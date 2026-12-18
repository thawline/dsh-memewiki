import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {existsSync,mkdirSync} from 'node:fs'
import {dirname} from 'node:path'

// No transcripts, session IDs, browsing history or inferred model activity.
// Daily timestamps, upserted at most twice a day per title. Never touch memes.db.
export function createActivity(file=':memory:') {
  let conn, read, put
  const hash=t=>createHash('sha256').update(t).digest('hex')
  function open(write=false){
    if (conn) return conn
    if (!write && (file===':memory:'||!existsSync(file))) return
    if(file!==':memory:') mkdirSync(dirname(file),{recursive:true})
    const db=new DatabaseSync(file)
    try {
      db.exec('PRAGMA busy_timeout=150; CREATE TABLE IF NOT EXISTS meme_days (key TEXT PRIMARY KEY,last INTEGER,played INTEGER,regular INTEGER DEFAULT 0,archived INTEGER DEFAULT 0) WITHOUT ROWID')
      read=db.prepare('SELECT last,played,regular,archived FROM meme_days WHERE key=?')
      put=db.prepare(`INSERT INTO meme_days(key,last,played) VALUES(?,?,?)
        ON CONFLICT(key) DO UPDATE SET last=excluded.last,
        regular=CASE WHEN excluded.played IS NULL OR excluded.played=played THEN regular
          WHEN excluded.played-played BETWEEN 1 AND 29 THEN 1 ELSE 0 END,
        played=coalesce(excluded.played,played) WHERE last IS NULL OR last<=excluded.last`)
      conn=db
      return conn
    } catch (err) { db.close(); throw err }
  }
  return {
    read(title){
      try { return open() ? read.get(hash(title)):null } catch { return null }
    },
    record(title,day,usage){
      try {
        open(true)
        const k=hash(title), prev=read.get(k)
        if(prev?.last!==day || (usage && prev.played!==day)) put.run(k,day,usage?day:null)
      } catch { /* Read-only hosts can still query the public index. */ }
    },
    archive(title,value) {
      if(value) open(true).prepare('INSERT INTO meme_days(key,archived) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET archived=1').run(hash(title))
      else if(open()) {
        conn.prepare('UPDATE meme_days SET archived=0 WHERE key=?').run(hash(title))
        conn.prepare('DELETE FROM meme_days WHERE key=? AND last IS NULL').run(hash(title))
      }
    },
    size(){ try {return open()?.prepare('SELECT count(*) n FROM meme_days').get().n??0} catch {return 0} },
    snapshot(){
      let rows
      try {rows=open()?.prepare('SELECT * FROM meme_days').all()??[]} catch {rows=[]}
      const memory=new Map(rows.map(r=>[r.key,r]))
      return title=>memory.size ? memory.get(hash(title)):null
    },
    reset(){ open()?.exec('DELETE FROM meme_days') },
    close(){ conn?.close(); conn=read=put=undefined }
  }
}
