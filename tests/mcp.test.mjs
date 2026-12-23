import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const root = fileURLToPath(new URL(process.env.PACKAGED ? '../dist/' : '../adapters/',import.meta.url))
const req = (method,params={},id=1)=>({jsonrpc:'2.0',id,method,params})
function fixture(t,client='codex') {
  const cwd=mkdtempSync(join(tmpdir(),'goal space-'))
  t.after(()=>rmSync(cwd,{recursive:true}))
  function run(file,input) {
    const child=spawnSync(process.execPath,[join(root,client,file)],{cwd,input,encoding:'utf8',timeout:5000,killSignal:'SIGKILL',windowsHide:true,
      env:{...process.env,GOAL_WORKSPACE:cwd,CLAUDE_PROJECT_DIR:cwd,CLAUDE_SESSION_ID:'',GOAL_VERIFY_CMD:''}})
    assert.ifError(child.error)
    assert.equal(child.status,0,child.stderr)
    assert.equal(child.stderr,'')
    return child.stdout.trim()
  }
  const rpc=(...messages)=>run('mcp-server.mjs',messages.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+'\n')
    .split('\n').map(x=>JSON.parse(x))
  const call=(action,args={})=>rpc(req('tools/call',{name:'goal_'+action,arguments:{session_id:'a',...args}}))[0].result
  const goal=(...args)=>JSON.parse(call(...args).content[0].text).goal
  function stop(session_id='a',stop_hook_active=false) {
    const out=run('hooks/stop-hook.mjs',JSON.stringify({session_id,stop_hook_active,transcript_path:'unused'}))
    return out && JSON.parse(out)
  }
  return {rpc,call,goal,stop}
}
test('stdio negotiation, notifications, recovery and tool errors',t=>{
  const {rpc,call}=fixture(t)
  const replies=rpc('{','null',req('initialize',{protocolVersion:'2025-03-26'},0),
    {jsonrpc:'2.0',method:'notifications/initialized'},req('tools/list'),req('ping'),req('bad'),req('tools/call'))
  assert.equal(replies.length,7)
  assert.deepEqual(replies.map(r=>r.error?.code),[-32700,-32600,undefined,undefined,undefined,-32601,-32602])
  assert.equal(replies[2].id,0)
  assert.equal(replies[2].result.protocolVersion,'2025-03-26')
  assert.equal(replies[3].result.tools.length,7)
  assert.ok(call('set',{objective:'x',max_rounds:-1}).isError)
  assert.ok(call('status',{bad:true}).isError)
})
test('durable MCP lifecycle across server restarts',t=>{
  const {goal,call}=fixture(t)
  goal('set',{objective:'run',max_rounds:2})
  assert.equal(goal('checkpoint',{progress:'built',evidence:'log'}).round,1)
  assert.equal(goal('status').checkpoints[0].evidence,'log')
  assert.equal(goal('pause').phase,'paused')
  assert.equal(goal('resume').phase,'active')
  assert.equal(goal('checkpoint',{progress:'checked'}).reason,'max_rounds')
  assert.ok(call('resume').isError)
  assert.equal(goal('complete').phase,'complete')
  assert.equal(goal('clear'),null)
})
test('Claude Stop allows inactive sessions and limits repeated continuations',t=>{
  const {goal,stop}=fixture(t,'claude-code')
  assert.equal(stop(),'')
  goal('set',{objective:'verify',max_rounds:2})
  assert.equal(stop('b'),'')
  const block=stop()
  assert.equal(block.decision,'block')
  assert.match(block.reason,/verify/)
  assert.ok(block.systemMessage)
  assert.equal(stop('a',true).decision,'block')
  assert.equal(stop('a',true),'')
  assert.equal(goal('status').reason,'max_rounds')
  for (const action of ['pause','clear','complete']) {
    goal('set',{objective:'check'})
    goal(action)
    assert.equal(stop(),'')
  }
})
for (const client of ['claude-code','codex']) for (const action of ['clear','pause'])
  test(client+' expiry '+action,async t=>{
    const {goal,stop}=fixture(t,client)
    goal('set',{objective:'verify',max_minutes:0.0002,on_deadline:action})
    await wait(30)
    if (client==='claude-code') assert.equal(stop(),'')
    const current=goal('status')
    if (action==='clear') assert.equal(current,null)
    else assert.equal(current.reason,'deadline')
  })
