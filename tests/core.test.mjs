import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateGoal, parseDeadline } from '../packages/core/goal.mjs'
import { GoalStateStore } from '../packages/core/state.mjs'

test('strict limits, timezone and exclusivity',()=>{
  const now = Date.parse('2030-01-01T00:00Z')
  assert.deepEqual(parseDeadline({ends_at:'2030-01-01T08:01+08:00'},now),{at:now+60000,action:'clear'})
  assert.equal(parseDeadline({max_minutes:10080},now).at,now+604800000)
  for (const input of [{objective:''},{objective:'a'.repeat(4001)},{max_minutes:0},{max_minutes:10081},
    {max_rounds:1.1},{on_deadline:'end'},{ends_at:'2020-01-01T00:00Z'},{ends_at:'bad'},{ends_at:'x',max_minutes:1}])
    assert.throws(()=>validateGoal({objective:'x',...input}))
})
test('durable workspace and session isolation, corrupt files stay intact',t=>{
  const dir=mkdtempSync(join(tmpdir(),'goals-'))
  t.after(()=>rmSync(dir,{recursive:true}))
  const a=new GoalStateStore(dir,'a'), b=new GoalStateStore(dir,'b')
  a.run('set',{objective:'a'})
  b.run('set',{objective:'b'})
  assert.equal(new GoalStateStore(dir,'a').run('status').objective,'a')
  assert.equal(new GoalStateStore(join(dir,'other'),'a').run('status'),null)
  assert.throws(()=>a.run('set',{objective:''}))
  a.run('clear')
  assert.equal(b.run('status').objective,'b')
  writeFileSync(a.file,'bad')
  assert.throws(()=>a.run('status'))
  assert.equal(readFileSync(a.file,'utf8'),'bad')
})
