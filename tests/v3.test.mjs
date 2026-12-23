import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { realpathSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GoalStateStore } from '../packages/core/state.mjs'

function fixture(t) {
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(),'goals & spaces-')))
  t.after(() => rmSync(cwd,{recursive:true,force:true}))
  const cli = fileURLToPath(new URL('../bin/goal-tools.mjs',import.meta.url))
  function run(args,input,code=0) {
    const child = spawnSync(process.execPath,[cli,...args],{cwd,input:JSON.stringify(input) ?? '',
      timeout:5000,killSignal:'SIGKILL',windowsHide:true,encoding:'utf8',
      env:{...process.env,HOME:cwd,USERPROFILE:cwd,GOAL_WORKSPACE:cwd,GOAL_SESSION_ID:'default',GOAL_VERIFY_CMD:''}})
    assert.ifError(child.error)
    assert.equal(child.status,code,child.stderr)
    return child.stdout
  }
  const hook = (client,event,extra={}) => JSON.parse(run(['hook',client],{hook_event_name:event,...extra}))
  return {cwd,run,hook,state:new GoalStateStore(cwd,'default')}
}

test('compact, subagent isolation and repeated stops across hosts',t => {
  const {state,run,hook,cwd} = fixture(t)
  run(['set','build','--max-rounds','12','--max-minutes','10'])
  assert.equal(hook('codex','Stop').decision,'block')
  assert.deepEqual(hook('codex','SubagentStop',{agent_id:'child'}),{})
  new GoalStateStore(cwd,'child').run('set',{objective:'child'})
  assert.match(hook('codex','SubagentStop',{agent_id:'child'}).reason,/child/)
  assert.equal(hook('claude','Stop').decision,'block')
  state.run('checkpoint',{progress:'compiled'})
  const start = hook('codex','SessionStart',{source:'compact'}).hookSpecificOutput
  assert.equal(start.hookEventName,'SessionStart')
  assert.match(start.additionalContext,/build.*rounds":9.*seconds.*compiled/)
  assert.ok(hook('cursor','stop',{status:'completed'}).followup_message)
  state.run('checkpoint',{progress:'compiled'})
  assert.equal(hook('gemini','AfterAgent').decision,'deny')
  assert.deepEqual(hook('codex','Stop'),{})
  assert.equal(state.run('status').reason,'stagnation')
  run(['resume'])
  run(['pause'])
  run(['doctor'])
  run(['clear'])
  assert.equal(JSON.parse(run(['status'])),null)
  writeFileSync(state.file,'{"session:default":{"phase":"active"}}')
  assert.deepEqual(hook('codex','Stop'),{})
  writeFileSync(state.file,'{')
  assert.deepEqual(hook('claude','Stop'),{})
  writeFileSync(state.file,'{}')
  mkdirSync(state.file+'.lock')
  assert.deepEqual(hook('codex','Stop'),{})
})
test('verification is trusted, bounded and required for completion', t => {
  const {state,run} = fixture(t)
  run(['set','test','--verify-cmd','node --version'])
  run(['complete'],undefined,1)
  run(['complete','--verify-cmd','echo wrong'],undefined,1)
  assert.equal(JSON.parse(run(['complete','--verify-cmd','node --version'])).phase,'complete')
  state.run('set',{objective:'fail'},'node -e "process.exit(1)"')
  assert.throws(()=>state.run('complete',{},'node -e "process.exit(1)"'),/failed/)
  assert.equal(state.run('status').phase,'active')
  assert.throws(()=>state.run('set',{objective:'x',max_stagnant_stops:0}))
  state.run('set',{objective:'x',max_stagnant_stops:1})
  assert.equal(state.run('stop').phase,'paused')
})
for (const scope of ['--project','--global']) test('setup all '+scope,t => {
  const {cwd,run} = fixture(t)
  const args=['setup','--agent','all',scope]
  const dir=join(cwd,'.codex'), file=join(dir,'hooks.json')
  mkdirSync(dir)
  const old='{"hooks":{"Stop":[{"hooks":[{"command":"mine"}]}]}}'
  writeFileSync(file,old)
  assert.match(run(args),/Preview/)
  assert.deepEqual(readdirSync(cwd),['.codex'])
  run([...args,'--apply'])
  const read = path => readFileSync(join(cwd,path),'utf8')
  const h=JSON.parse(read('.codex/hooks.json')).hooks
  assert.equal(h.Stop.length,2)
  assert.ok(h.SubagentStop[0].hooks[0].commandWindows)
  assert.equal(h.SessionStart[0].matcher,'compact|resume')
  assert.ok(readdirSync(dir).some(x=>x.endsWith('.bak')))
  assert.match(read('.gemini/settings.json'),/AfterAgent/)
  assert.match(read('.cursor/hooks.json'),/hook cursor/)
  assert.match(read('.claude/settings.json'),/SessionStart/)
  assert.match(read('.roo/mcp.json'),/goal-tools/)
  assert.match(read('.dsh/plugins/dsh-goal-tools/index.mjs'),/goals/)
  assert.match(run([...args,'--apply']),/0 changes/)
  const installed = read('.codex/hooks.json')
  writeFileSync(file,installed+' ')
  run([...args,'--apply','--uninstall'],undefined,1)
  assert.equal(read('.codex/hooks.json'),installed+' ')
  writeFileSync(file,installed)
  run([...args,'--apply','--uninstall'])
  assert.equal(read('.codex/hooks.json'),old)
  assert.throws(()=>read('.cursor/hooks.json'))
})

test('a hook releases an open stdin pipe without waiting forever', {timeout:8000}, async t => {
  const cli = fileURLToPath(new URL('../bin/goal-tools.mjs',import.meta.url))
  const child = spawn(process.execPath,[cli,'hook','codex'],{
    timeout:6000,killSignal:'SIGKILL',windowsHide:true,stdio:['pipe','pipe','pipe']
  })
  t.after(() => {
    child.stdin.destroy()
    child.stdout.destroy()
    child.stderr.destroy()
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk })
  child.stderr.resume()
  child.stdin.write('{')
  const [code] = await once(child,'close')
  assert.equal(code,0)
  assert.deepEqual(JSON.parse(output),{})
})

test('generated MCP and hooks run local code from a shell-sensitive checkout', t => {
  const {cwd,state} = fixture(t)
  const root = join(cwd,"工具 & $(echo injected) ' %PATH% ! #")
  // On Windows, Node 22 cpSync can corrupt a non-ASCII destination.
  function copyTree(src, dest) {
    mkdirSync(dest,{recursive:true})
    for (const entry of readdirSync(src,{withFileTypes:true})) {
      const from = join(src,entry.name), to = join(dest,entry.name)
      if (entry.isDirectory()) copyTree(from,to)
      else writeFileSync(to,readFileSync(from))
    }
  }
  for (const dir of ['bin','packages','adapters'])
    copyTree(fileURLToPath(new URL('../'+dir+'/',import.meta.url)),join(root,dir))
  const cli = join(root,'bin','goal-tools.mjs')
  const options = {cwd,encoding:'utf8',timeout:5000,windowsHide:true,
    env:{...process.env,HOME:cwd,USERPROFILE:cwd,GOAL_WORKSPACE:cwd,GOAL_SESSION_ID:'default'}}
  function output(child) {
    assert.ifError(child.error)
    assert.equal(child.status,0,child.stderr)
    return child.stdout
  }
  output(spawnSync(process.execPath,[cli,'setup','--agent','all','--apply'],options))
  const read = file => readFileSync(join(cwd,file),'utf8')
  const json = file => JSON.parse(read(file))
  const server = json('.mcp.json').mcpServers['goal-tools']
  assert.deepEqual(server,{command:process.execPath,args:[cli,'mcp']})
  for (const file of ['.cursor/mcp.json','.gemini/settings.json','.agents/mcp_config.json',
    '.windsurf/mcp_config.json','.cline/cline_mcp_settings.json','.roo/mcp.json'])
    assert.deepEqual(json(file).mcpServers['goal-tools'],server)
  const toml = read('.codex/config.toml')
  assert.ok(toml.includes('command = '+JSON.stringify(server.command)))
  assert.ok(toml.includes('args = '+JSON.stringify(server.args)))
  const input = JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n'
  const response = output(spawnSync(server.command,server.args,{...options,input}))
  assert.ok(JSON.parse(response).result.tools.some(tool => tool.name === 'goal_status'))
  for (const [file,event,key] of [
    ['.codex/hooks.json','Stop','decision'],['.claude/settings.json','Stop','decision'],
    ['.gemini/settings.json','AfterAgent','decision'],['.cursor/hooks.json','stop','followup_message']
  ]) {
    state.run('set',{objective:'local test'})
    const entry = json(file).hooks[event][0]
    const hook = entry.hooks?.[0] ?? entry
    const command = process.platform === 'win32' ? hook.commandWindows ?? hook.command : hook.command
    assert.doesNotMatch(command,/npx|echo injected|%PATH%/)
    const result = output(spawnSync(command,{...options,shell:true,input:JSON.stringify({hook_event_name:event})}))
    assert.ok(JSON.parse(result)[key])
  }
})
