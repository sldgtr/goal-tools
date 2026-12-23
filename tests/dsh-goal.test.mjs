import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { apply, name, inject } from '../adapters/dsh/index.mjs'

function mock(t) {
  const agent = { id:'one' }, tools = {}, states = new Map()
  let dispose, serial = 0
  const goals = {
    get(a) { if (a.dead) throw Error('Agent no longer live'); return states.get(a) },
    create(a,spec) {
      assert.ok(!states.has(a))
      states.set(a,{id:String(++serial),revision:1,phase:'active',roundsStarted:0,maxGoalRounds:10,...spec})
    }
  }
  for (const [action,phase] of Object.entries({pause:'paused',resume:'active',complete:'complete',edit:'active',clear:null})) {
    goals[action] = (a,ref,spec) => {
      const g = states.get(a)
      assert.deepEqual(ref,{id:g.id,revision:g.revision})
      if (!phase) return states.delete(a)
      states.set(a,{...g,...spec,revision:g.revision+1,phase})
    }
  }
  apply({agents:{get:()=>agent},goals,tools:{register(t){ tools[t.name]=t }},effect(fn){ dispose=fn() }})
  const call = async (action,args={}) => JSON.parse((await tools['goal_'+action].execute(args,{agent})).message)
  t.after(dispose)
  return {call,tools,agent,states,dispose}
}
test('Cordis metadata, schemas and all native transitions',async t => {
  assert.equal(name,'dsh-goal-tools')
  assert.deepEqual(inject,['agents','goals','tools'])
  const {call,tools} = mock(t)
  assert.equal(Object.keys(tools).length,6)
  assert.doesNotMatch(JSON.stringify(tools),/minimum|anyOf|"type":\[/)
  assert.ok((await call('set',{objective:' ',max_rounds:0})).error)
  const a = await call('set',{objective:'first',max_rounds:5,max_minutes:1})
  assert.equal(a.goal.maxGoalRounds,5)
  assert.ok((await call('status')).deadline)
  const b = await call('set',{objective:'second'})
  assert.equal(b.goal.id,a.goal.id)
  assert.equal(b.goal.revision,2)
  assert.equal(b.deadline,null)
  assert.equal((await call('pause')).goal.phase,'paused')
  assert.equal((await call('resume')).goal.phase,'active')
  assert.equal((await call('complete')).goal.phase,'complete')
  const c = await call('set',{objective:'third'})
  assert.notEqual(c.goal.id,b.goal.id)
  await call('pause')
  assert.notEqual((await call('set',{objective:'fourth'})).goal.id,c.goal.id)
  assert.equal((await call('clear')).goal,null)
})
for (const mode of ['pause','clear','replace','edit','dispose','stale']) test('deadline '+mode,async t => {
  const {call,agent,states,dispose} = mock(t)
  await call('set',{objective:'first',max_minutes:0.0003,on_deadline:mode==='pause'?'pause':'clear'})
  if (mode==='replace') states.get(agent).id='new'
  if (mode==='edit') states.get(agent).revision++
  if (mode==='dispose') dispose()
  if (mode==='stale') agent.dead=true
  await wait(55)
  assert.equal(states.get(agent)?.phase,mode==='clear'?undefined:mode==='pause'?'paused':'active')
  if (agent.dead) assert.match((await call('status')).error,/live/)
})
