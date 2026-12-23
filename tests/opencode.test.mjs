import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import plugin from '../index.js'

test('native command delegation, lifecycle, exact replacement and cleanup',async t=>{
  assert.equal(plugin.id,'goal-tools')
  const tools={},calls=[]
  let objective
  const dispose=await plugin.setup({tool:{transform:fn=>fn({add:t=>tools[t.name]=t})},
    session:{command({name,sessionID,text}){
      assert.equal(name,'goal')
      assert.equal(sessionID,'s')
      if (!text) throw Error('Goal active: '+objective+'\nUsage: /goal')
      calls.push(text)
      objective=text
    }}})
  t.after(dispose)
  const call=(action,args={})=>tools['goal_'+action].execute(args,{sessionID:'s'})
  await assert.rejects(call('set',{objective:'clear'}))
  await call('set',{objective:'alpha',max_minutes:0.0004,on_deadline:'pause'})
  assert.match((await call('status')).content[0].text,/deadline/)
  await wait(60)
  await call('resume')
  await call('pause')
  await call('clear')
  await call('set',{objective:'beta',max_minutes:0.0003})
  objective='beta plus'
  await wait(50)
  await call('set',{objective:'gamma',max_minutes:0.0003})
  dispose()
  await wait(50)
  assert.deepEqual(calls,['alpha','pause','resume','pause','clear','beta','gamma'])
})
