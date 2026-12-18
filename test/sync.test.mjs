import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// Run the real CLI against a disposable database and an offline API stub.
function fixture(t) {
  const base=resolve(tmpdir())
  const dir=mkdtempSync(join(base,'meme-sync-'))
  t.after(()=>{
    assert.equal(dirname(dir),base)
    assert.match(basename(dir),/^meme-sync-[\w-]+$/)
    rmSync(dir,{recursive:true,force:true})
  })
  for(const path of ['data','lib','scripts'])mkdirSync(join(dir,path))
  for(const path of ['scripts/sync-cnmeme.mjs','lib/import.mjs','lib/entry.mjs','lib/sources.mjs','lib/supplements.mjs','lib/additions.mjs','lib/sync.mjs']) {
    copyFileSync(join(import.meta.dirname,'..',path),join(dir,path))
  }
  const file=join(dir,'data/memes.db')
  const db=new DatabaseSync(file)
  db.exec(`CREATE TABLE memes(title TEXT PRIMARY KEY,slug TEXT,tags TEXT,usage TEXT,origin TEXT,other TEXT,summary TEXT,aliases TEXT);
    INSERT INTO memes VALUES('旧词','old','','拟例　这是自己的例句。','原有出处','','本地解释','私有别名');
    CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT);
    INSERT INTO meta VALUES('built_at','2025-03-01T00:00:00Z')`)
  db.close()
  writeFileSync(join(dir,'mock.mjs'),`
    import {DatabaseSync} from 'node:sqlite'
    const scenario=process.env.MEME_STUB
    const old={title:'旧词',slug:'old',updated_at:'2025-03-03T00:00:00Z'}
    const fresh={title:'新词',slug:'fresh',updated_at:'2025-03-02T00:00:00Z',source_video:{bvid:'BV1aNHSeuENh'}}
    const items=scenario==='duplicate'?[old,old]:scenario==='conflict'?[{...old,title:'改名'}]:[old,fresh]
    globalThis.fetch=async url=>{
      const u=new URL(url)
      if(u.origin!=='https://cnmeme.wiki')throw Error('Unexpected endpoint')
      if(scenario==='approved'){
        if(u.search || !u.pathname.endsWith('/new'))throw Error('预期只访问审核通过的公开详情')
        return Response.json({item:{...old,title:'正确标题',slug:'new',aliases:[],content_html:'<h2>来源</h2><p>网站修订</p>'}})
      }
      if (u.search)return Response.json({items,has_more:false})
      const x=items.find(v=>u.pathname.endsWith('/'+v.slug))
      if(scenario==='race'){
        const other=new DatabaseSync('data/memes.db')
        other.exec("UPDATE memes SET summary='下载期间手改' WHERE slug='old'")
        other.close()
      }
      const body='<h2>用法</h2><p>该梗主要用于表示遇到开心的事情。</p>'
      const item={...x,aliases:['新别名'],summary:'来源 旧摘录…',content_html:scenario==='partial'&&x.slug==='old'?'':body}
      return Response.json(x.slug==='old'?item:{schema_version:'1',item})
    }
  `)
  const run=(scenario,...args)=>spawnSync(process.execPath,['--import','./mock.mjs','scripts/sync-cnmeme.mjs',...args],{
    cwd:dir,encoding:'utf8',timeout:12000,env:{...process.env,MEME_STUB:scenario},
    input:JSON.stringify([{slug:'old',entry_slug:'new',title:'旧词'}])
  })
  function state(path=file) {
    const db=new DatabaseSync(path,{readOnly:true})
    const old=db.prepare("SELECT * FROM memes WHERE title='旧词'").get()
    const fresh=db.prepare("SELECT * FROM memes WHERE title='新词'").get()
    const built=db.prepare("SELECT value FROM meta WHERE key='built_at'").get().value
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    db.close()
    return {old,fresh,built}
  }
  const backups=()=>readdirSync(join(dir,'data')).filter(s=>s.startsWith('memes.db.bak-')).map(s=>join(dir,'data',s))
  return {state,run,backups,file}
}

test('试运行、只增新条、全量增量同步均保留本地别名，记录服务端时间并备份',t=>{
  const {state,run,backups,file}=fixture(t)
  const before=state(), bytes=readFileSync(file)
  const preview=run('regular','--dry-run')
  assert.equal(preview.status,0,preview.stderr)
  assert.deepEqual(readFileSync(file),bytes)
  assert.equal(backups().length,0)
  const add=run('regular','--no-existing')
  assert.equal(add.status,0,add.stderr)
  assert.deepEqual(state(backups()[0]),before)
  assert.equal(state().built,before.built)
  assert.deepEqual(state().old,before.old)
  assert.equal(state().fresh.summary,'“新词”常用来表示遇到开心的事情。')
  const check=new DatabaseSync(file,{readOnly:true})
  assert.equal(check.prepare("select bvid from meme_sources where title='新词'").get().bvid,'BV1aNHSeuENh')
  check.close()
  assert.match(run('regular','--no-existing').stdout,/完成：2 → 2 条（新增 0，更新 0）/)
  const full=run('regular')
  assert.equal(full.status,0,full.stderr)
  const {old,built}=state()
  assert.equal(old.aliases,'私有别名')
  assert.equal(old.origin,'原有出处')
  assert.equal(old.summary,'本地解释')
  assert.equal(old.usage,'拟例　这是自己的例句。\n\n该梗主要用于表示遇到开心的事情。')
  assert.equal(built,'2025-03-03T00:00:00.000Z')
  assert.equal(backups().length,2)
})

test('部分下载失败仍可重试，标识冲突及重复翻页不会覆盖本地内容', t=>{
  const {state,run,backups}=fixture(t)
  const before=state()
  assert.equal(run('duplicate').status,1)
  assert.equal(backups().length,0)
  assert.equal(run('conflict').status,2)
  assert.deepEqual(state(),before)
  assert.equal(run('partial').status,2)
  assert.deepEqual(state().old,before.old)
  assert.equal(state().built,before.built)
  assert.equal(state().fresh.title,'新词')
  assert.equal(run('regular').status,0)
  assert.notEqual(state().built,before.built)
})

test('下载期间数据库被另一连接编辑时停止合并',t=>{
  const {run,state,backups}=fixture(t)
  assert.equal(run('race','--no-existing').status,2)
  assert.equal(state().old.summary,'下载期间手改')
  assert.equal(state().fresh,undefined)
  assert.equal(backups().length,0)
})

test('审核回流只请求新地址，保持全站同步时间，可幂等重试',t=>{
  const {run,file,state,backups}=fixture(t)
  const before=state()
  for(let i=0;i<2;i++){
    const r=run('approved','--approved-only')
    assert.equal(r.status,0,r.stderr)
    const result=JSON.parse(r.stdout.match(/^SYNC_RESULT (.*)$/m)[1])
    assert.deepEqual(result.applied,['new'])
    assert.equal(result.renamed,1-i)
    assert.equal(result.updated,1-i)
    assert.equal(result.added,0)
    assert.equal(result.total,1)
    assert.equal(state().built,before.built)
  }
  const check=new DatabaseSync(file,{readOnly:true})
  const row=check.prepare("select * from memes where title='正确标题'").get()
  assert.equal(row.slug,'new')
  assert.ok(row.aliases.split(',').includes('旧词'))
  assert.equal(row.origin,'原有出处')
  assert.equal(check.prepare("select remote from meme_sync_conflicts where field='origin'").get().remote,'网站修订')
  check.close()
  assert.equal(backups().length,1)
})
