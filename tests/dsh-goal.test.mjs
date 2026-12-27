import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { apply, name, inject } from '../adapters/dsh/index.mjs'

function mock(t) {
  const agent = { id:'one' }, tools = {}, states = new Map()
  let dispose, serial = 0
  const goals = {
    get(a) { if (a.dead) throw Error('Agent no longer live'); return structuredClone(states.get(a)) },
    create(a,spec) {
      assert.ok(!states.has(a) || states.get(a).phase === 'complete')
      states.set(a,{id:String(++serial),revision:1,phase:'active',roundsStarted:0,maxGoalRounds:10,...spec})
      return goals.get(a)
    }
  }
  for (const [action,phase] of Object.entries({pause:'paused',resume:'active',complete:'complete',edit:'active',clear:null})) {
    goals[action] = (a,ref,spec) => {
      const g = states.get(a)
      assert.deepEqual(ref,{id:g.id,revision:g.revision})
      if (!phase) { states.delete(a); return {id:g.id,revision:g.revision+1} }
      states.set(a,{...g,...spec,revision:g.revision+1,phase})
      return goals.get(a)
    }
  }
  apply({agents:{get:()=>agent},goals,tools:{register(t){ tools[t.name]=t }},effect(fn){ dispose=fn() }})
  const call = async (action,args={}) => JSON.parse((await tools['goal_'+action].execute(args,{agent})).message)
  t.after(dispose)
  return {call,tools,agent,states,dispose,goals}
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
  assert.match((await call('set',{objective:'fourth'})).error,/goal_resume/)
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

for (const expire of [false, true]) test('deadline survives concurrent status or expired old timer: '+expire, async t => {
  const {call,goals} = mock(t)
  await call('set',{objective:'old',max_minutes:expire ? 0.0003 : 1})
  const get = goals.get
  let ready, release, reads = 0
  const blocked = new Promise(resolve => { ready = resolve })
  const gate = new Promise(resolve => { release = resolve })
  goals.get = a => {
    const result = get(a)
    // Initial read, native edit result, then post-write verification.
    if (++reads !== 3) return result
    ready()
    return gate.then(() => result)
  }
  const pending = call('set',{objective:'new',max_minutes:2})
  await Promise.race([blocked,pending.then(() => assert.fail('read did not pause'))])
  if (expire) await wait(60)
  else assert.equal((await call('status')).deadline,null)
  release()
  const result = await pending
  assert.ok(result.deadline,result.error)
  assert.equal(result.goal.objective,'new')
  assert.deepEqual(await call('status'),result)
})

for (const operation of ['edit','create']) for (const timed of [false,true]) {
  test('late '+operation+' cannot change next deadline (timed='+timed+')',async t => {
    const {call,goals} = mock(t)
    if (operation === 'edit') await call('set',{objective:'initial'})
    const mutate = goals[operation]
    let committed, release
    const ready = new Promise(resolve => { committed = resolve })
    const gate = new Promise(resolve => { release = resolve })
    goals[operation] = async (...args) => {
      const view = mutate(...args)
      goals[operation] = mutate
      committed()
      await gate
      return view
    }
    const first = call('set',{objective:'same',max_minutes:0.0003})
    await Promise.race([ready,first.then(() => assert.fail('mutation did not start'))])
    const second = await call('set',{objective:'same',...(timed ? {max_minutes:2} : {})})
    release()
    await first
    assert.ok(second.goal)
    assert.equal(Boolean(second.deadline),timed)
    assert.deepEqual(await call('status'),second)
    await wait(55)
    assert.deepEqual(await call('status'),second)
  })
}

for (const phase of ['complete','paused','blocked','active']) {
  test('failed replacement preserves '+phase+' goal',async t => {
    const {call,goals,states,agent} = mock(t)
    await call('set',{objective:'original',max_rounds:5,max_minutes:1})
    Object.assign(states.get(agent),{phase,roundsStarted:5})
    const before = await call('status')
    let creates = 0, clears = 0
    goals.create = () => { creates++; throw Error('write failed') }
    goals.clear = () => { clears++; states.delete(agent) }
    const result = await call('set',{objective:'new'})
    assert.match(result.error,phase === 'complete' ? /write failed/ : phase === 'active' ? /max_rounds/ : /goal_clear/)
    assert.equal(clears,0)
    assert.equal(creates,phase === 'complete' ? 1 : 0)
    assert.deepEqual(await call('status'),before)
    if (phase === 'active') {
      const next = await call('set',{objective:'new',max_rounds:6})
      assert.equal(next.goal.id,before.goal.id)
      assert.equal(next.goal.roundsStarted,5)
    }
  })
}
