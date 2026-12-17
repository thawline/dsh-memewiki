import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { DatabaseSync } from 'node:sqlite'
import { applySync, clearDeleted, countConflicts, markDeleted, prepareSync, seedSync, syncTargets } from '../lib/sync.mjs'

function entry(version, fields = {}) {
  return {
    title:'原名', slug:'old', aliases:['别称'], updated_at:'2026-12-01T12:00:00.00000'+version+'Z',
    content_html:'<h2>来源</h2><p>来源'+version+'</p><h2>用法</h2><p>用法'+version+'</p>',
    summary:'释义'+version, source_video:{bvid:'BV1aNHSeuENh'}, tags:['标签'], ...fields
  }
}

function fixture(t, { example = false, seed = true } = {}) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('CREATE TABLE memes(title TEXT PRIMARY KEY,slug TEXT,tags TEXT,usage TEXT,origin TEXT,other TEXT,summary TEXT,aliases TEXT)')
  db.prepare('INSERT INTO memes VALUES(?,?,?,?,?,?,?,?)').run('原名','old','标签',
    example?'拟例　原名真有意思。\n\n用法1':'用法1','来源1','','原名的精简释义','别称')
  if (seed) {
    assert.equal(seedSync(db,[entry(1)]),1)
    assert.equal(seedSync(db,[entry(2)]),0)
  }
  const row = () => db.prepare('SELECT * FROM memes').get()
  const merge = (list, options) => {
    const plan = syncTargets(db,list,options)
    assert.deepEqual(plan.failures,[])
    return applySync(db,plan.targets.map(target => prepareSync(target,target.item)))
  }
  return {db,row,merge}
}

test('只比较逐条版本，支持微秒时间戳，已回流的版本不重复下载', t=>{
  const {db,row,merge}=fixture(t)
  assert.equal(syncTargets(db,[entry(1)]).targets.length,0)
  assert.equal(syncTargets(db,[entry(2)],{addOnly:true}).targets.length,0)
  assert.equal(merge([entry(2)]).updated,1)
  assert.equal(row().origin,'来源2')
  assert.equal(syncTargets(db,[entry(1)]).targets.length,0)
  assert.deepEqual(syncTargets(db,[entry(2)],{approved:true}).applied,['old'])
  assert.equal(countConflicts(db),0)
  const [change] = syncTargets(db,[entry(3)]).targets
  assert.throws(()=>prepareSync(change,entry(4)),/变更/)
})

test('字段级冲突保留手改和主动清空，下一次仍安全，采纳站点值后可继续同步',t=>{
  const {db,row,merge}=fixture(t)
  db.exec("UPDATE memes SET origin='手写来历',summary=''")
  merge([entry(2)])
  assert.equal(row().usage,'用法2')
  assert.equal(row().origin,'手写来历')
  assert.equal(row().summary,'')
  assert.equal(countConflicts(db),2)
  merge([entry(3)])
  assert.equal(row().origin,'手写来历')
  assert.equal(row().usage,'用法3')
  assert.equal(db.prepare("SELECT remote FROM meme_sync_conflicts WHERE field='origin'").get().remote,'来源3')
  db.exec("UPDATE memes SET origin='来源3', summary='释义3'")
  merge([entry(4)])
  assert.equal(row().origin,'来源4')
  assert.equal(countConflicts(db),0)
})

test('同名修订保留内置拟例，改名时更新释义、移走旧名和旧资料链接，保留用户编辑',t=>{
  const {db,row,merge}=fixture(t,{example:true})
  merge([entry(2)])
  assert.equal(row().usage,'拟例　原名真有意思。\n\n用法2')
  assert.equal(row().summary,'原名的精简释义')
  db.exec("UPDATE memes SET origin='手写出处'")
  const renamed=entry(3,{title:'新名',slug:'next',aliases:['原名'],summary:'用法 未完…'})
  assert.equal(syncTargets(db,[renamed],{addOnly:true}).targets.length,0)
  const applied=merge([renamed])
  assert.deepEqual(applied,{added:0,updated:1,renamed:1})
  assert.equal(row().title,'新名')
  assert.equal(row().slug,'next')
  assert.equal(row().origin,'手写出处')
  assert.equal(row().usage,'用法3')
  assert.equal(row().summary,'')
  assert.ok(row().aliases.split(',').includes('原名'))
  assert.equal(db.prepare("SELECT title FROM meme_sync_conflicts WHERE field='origin'").get().title,'新名')
  assert.deepEqual(db.prepare('SELECT * FROM meme_sources').all().map(x=>[x.title,x.slug,x.bvid]),[['新名','next','BV1aNHSeuENh']])
  assert.equal(syncTargets(db,[renamed]).targets.length,0)
})

test('改名不吞并在线主词条，不接受多条指向同一旧名或错误回执',t=>{
  const {db,row}=fixture(t)
  const a = entry(2,{title:'甲',slug:'a',aliases:['原名']})
  const b = entry(3,{title:'乙',slug:'b',aliases:['原名']})
  assert.equal(syncTargets(db,[entry(1),a]).targets[0].old,undefined)
  const ambiguous = syncTargets(db,[a,b])
  assert.equal(ambiguous.targets.length,0)
  assert.equal(ambiguous.failures.length,2)
  db.exec("INSERT INTO memes(title,slug) VALUES('甲','different')")
  const collision = syncTargets(db,[{...a,previousSlug:'old'}],{approved:true})
  assert.equal(collision.targets.length,0)
  assert.equal(collision.failures.length,1)
  assert.equal(row().title,'原名')
})

test('回执的新旧 slug 足以迁移，更名后手动删除不再被同步复活',t=>{
  const {db,row,merge}=fixture(t)
  const approved = entry(2,{slug:'new',previousSlug:'old',title:'新名',aliases:[]})
  assert.equal(merge([approved],{approved:true}).renamed,1)
  assert.ok(row().aliases.split(',').includes('原名'))
  markDeleted(db,row())
  db.exec('DELETE FROM memes')
  assert.equal(syncTargets(db,[approved]).targets.length,0)
  assert.equal(syncTargets(db,[entry(3,{slug:'newer',title:'新名2',aliases:['新名']})]).targets.length,0)
  assert.deepEqual(syncTargets(db,[approved],{approved:true}).applied,['new'])
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM meme_sources').get().n,0)
  clearDeleted(db,approved)
  assert.equal(syncTargets(db,[approved]).targets.length,1)
})

test('手动改名后仍按原 slug 接收修订，旧库缺少基线和构建时间时不批量重拉',t=>{
  const {db,row,merge}=fixture(t)
  db.exec("UPDATE memes SET title='我喜欢的名字'")
  merge([entry(2)])
  assert.equal(row().title,'我喜欢的名字')
  assert.equal(row().origin,'来源2')
  assert.ok(row().aliases.split(',').includes('原名'))
  const old = fixture(t,{seed:false})
  assert.equal(syncTargets(old.db,[entry(2)]).targets.length,0)
  old.merge([entry(2)],{approved:true})
  assert.equal(old.row().summary,'原名的精简释义')
  assert.ok(countConflicts(old.db)>0)
})

test('旧标题长期可查，站方新增别名不丢失，未附视频字段时保留现有视频', t=>{
  const {db,row,merge}=fixture(t)
  merge([entry(2)])
  const edited={title:'新标题',slug:'next',aliases:['原名'],source_video:undefined}
  merge([entry(3,edited)])
  merge([entry(4,{...edited,aliases:['新昵称']})])
  assert.deepEqual(new Set(row().aliases.split(',')),new Set(['原名','新昵称']))
  assert.equal(db.prepare('SELECT bvid FROM meme_sources').get().bvid,'BV1aNHSeuENh')
  assert.equal(countConflicts(db),0)
})

test('未注册来源的私有词条不因站点出现同名别名而被重命名', t=>{
  const {db,row}=fixture(t,{seed:false})
  const plan=syncTargets(db,[entry(4,{title:'另一个梗',slug:'another',aliases:['原名']})])
  assert.equal(plan.failures.length,1)
  assert.equal(plan.targets.length,0)
  assert.equal(row().title,'原名')
})
