import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync, lstatSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const source = path => readFileSync(new URL('../adapters/'+path,import.meta.url),'utf8')
const hash = text => createHash('sha256').update(text).digest('hex')
const cli = new URL('../bin/goal-tools.mjs', import.meta.url)
const server = {command:process.execPath,args:[fileURLToPath(cli),'mcp']}
const mcp = {'goal-tools':server}
const skill = source('codex/SKILL.md')
const rule = skill.replace(/^---[\s\S]*?---\s*/, '')
const agents = ['codex','claude','cursor','gemini','antigravity','windsurf','cline','roo','opencode','dsh']

// Shell hooks receive only a base64url argument, never a raw checkout path.
// With node -e this argument occupies argv[1], like a script filename.
function hookCommand(client) {
  const entry = Buffer.from(cli.href).toString('base64url')
  return `node -e "import(Buffer.from(process.argv[1],'base64url').toString())" -- ${entry} hook ${client}`
}

function commands(client, events) {
  const command = hookCommand(client)
  return Object.fromEntries(events.map(event => [event,[{
    ...(event === 'SessionStart' ? {matcher:'compact|resume'} : {}),
    hooks:[{type:'command',command,timeout:client === 'gemini' ? 10000 : 10,
      ...(client === 'codex' ? {commandWindows:command} : {})}]
  }]]))
}

function merge(target, patch) {
  if (target === undefined) return patch
  if (Array.isArray(target) && Array.isArray(patch))
    return target.concat(patch.filter(x => !target.some(y => JSON.stringify(x) === JSON.stringify(y))))
  if (target && patch && typeof target === 'object' && typeof patch === 'object' &&
      !Array.isArray(target) && !Array.isArray(patch)) {
    for (const [key,value] of Object.entries(patch)) {
      if (key === 'goal-tools' && target[key] && JSON.stringify(target[key].args) !== JSON.stringify(value.args))
        throw Error('Review existing goal-tools MCP arguments')
      target[key] = merge(target[key],value)
    }
    return target
  }
  if (target !== patch) throw Error('Conflicting setting. Review the existing configuration first.')
  return target
}

function write(path, text) {
  mkdirSync(dirname(path),{recursive:true})
  const temp = path+'.'+randomUUID()
  writeFileSync(temp,text,{flag:'wx',mode:0o600})
  try { renameSync(temp,path) } catch (error) { unlinkSync(temp); throw error }
}

export function setup({agent,global,project,apply,uninstall}) {
  agent = ({'claude-code':'claude','gemini-cli':'gemini','roo-code':'roo'})[agent] ?? agent
  if (global && project) throw Error('Choose one scope')
  if (agent !== 'all' && !agents.includes(agent)) throw Error('Choose --agent '+agents.join('|')+'|all')
  const base = global ? homedir() : process.cwd()
  const plan = []
  function add(path, patch) {
    let file = base
    for (const segment of path.split('/')) {
      file = join(file,segment)
      if (lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Refusing symlink '+file)
    }
    const marker = file+'.goal-tools-install'
    if (lstatSync(marker,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Invalid marker')
    const saved = existsSync(marker) && JSON.parse(readFileSync(marker,'utf8'))
    const old = existsSync(file) ? readFileSync(file,'utf8') : null
    if (saved && (old === null || hash(old) !== saved.hash))
      throw Error('Changed since installation. Preserve edits and review '+file)
    let next
    if (uninstall) {
      if (!saved) return
      if (saved.stamp && !/^\d+-[a-f0-9-]+$/.test(saved.stamp)) throw Error('Invalid backup name')
      next = saved.stamp ? readFileSync(file+'.'+saved.stamp+'.bak','utf8') : null
      if (next !== null && hash(next) !== saved.original) throw Error('Backup modified: '+file)
    } else if (typeof patch === 'function') next = patch(old ?? '')
    else if (typeof patch === 'string') {
      if (old && old !== patch && !saved) throw Error('Existing file: '+file)
      next = patch
    } else {
      const obj = old === null ? {} : JSON.parse(old.replace(/^\uFEFF/,''))
      const before = JSON.stringify(obj)
      next = JSON.stringify(merge(obj,patch),null,2)+'\n'
      if (before === JSON.stringify(obj)) return
    }
    if (old === next) return
    plan.push(() => {
      const stamp = old === null ? null : Date.now()+'-'+randomUUID()
      const backup = stamp && file+'.'+stamp+'.bak'
      console.log((uninstall ? 'restore ' : old === null ? 'create ' : 'update ')+file)
      if (!apply) return
      if ((existsSync(file) ? readFileSync(file,'utf8') : null) !== old) throw Error('Concurrent edit: '+file)
      if (backup) writeFileSync(backup,old,{flag:'wx',mode:0o600})
      if (next === null) unlinkSync(file)
      else write(file,next)
      if (uninstall) unlinkSync(marker)
      else write(marker,JSON.stringify({stamp:saved ? saved.stamp : stamp,
        original:saved ? saved.original : old === null ? null : hash(old),hash:hash(next)}))
    })
  }
  for (const name of agent === 'all' ? agents : [agent]) {
    switch (name) {
      case 'codex':
        add('.codex/hooks.json',{hooks:commands(name,['Stop','SubagentStop','SessionStart'])})
        add('.codex/config.toml', old => {
          const toml = value => JSON.stringify(value).replaceAll('\x7f','\\u007f')
          const block = `[mcp_servers.goal-tools]\ncommand = ${toml(server.command)}\nargs = ${toml(server.args)}`
          if (old.includes(block)) return old
          if (/^\s*\[\s*mcp_servers\s*\.\s*["']?goal-tools/m.test(old)) throw Error('Review existing Codex MCP table')
          return old.trimEnd()+(old ? '\n\n' : '')+block+'\n'
        })
        add('.agents/skills/goal/SKILL.md',skill)
        break
      case 'claude':
        add('.claude/settings.json',{hooks:commands(name,['Stop','SessionStart'])})
        add(global ? '.claude.json' : '.mcp.json',{mcpServers:mcp})
        add('.claude/skills/goal/SKILL.md',skill)
        break
      case 'cursor':
        add('.cursor/mcp.json',{mcpServers:mcp})
        add('.cursor/hooks.json',{version:1,hooks:{stop:[{command:hookCommand(name)}]}})
        add('.cursor/rules/goal-tools.mdc','---\nalwaysApply: true\n---\n'+rule)
        break
      case 'gemini':
        add('.gemini/settings.json',{mcpServers:mcp,hooks:commands(name,['AfterAgent','SessionStart'])})
        add('.gemini/skills/goal/SKILL.md',skill)
        break
      case 'antigravity':
        add(global ? '.gemini/config/mcp_config.json' : '.agents/mcp_config.json',{mcpServers:mcp})
        break
      case 'windsurf':
        add((global ? '.codeium/windsurf/' : '.windsurf/')+'mcp_config.json',{mcpServers:mcp})
        add(global ? '.codeium/windsurf/memories/global_rules.md' : '.windsurf/rules/goal-tools.md',
          old => old.includes(rule) ? old : old+'\n'+rule)
        break
      case 'cline':
        add(global ? '.cline/data/settings/cline_mcp_settings.json' : '.cline/cline_mcp_settings.json',{mcpServers:mcp})
        const legacy = join(base,'.clinerules')
        if (!global && lstatSync(legacy,{throwIfNoEntry:false})?.isFile())
          add('.clinerules',old => old.includes(rule) ? old : old+'\n'+rule)
        else add(global ? 'Documents/Cline/Rules/goal-tools.md' : '.clinerules/goal-tools.md',rule)
        break
      case 'roo':
        add('.roo/mcp.json',{mcpServers:mcp})
        add('.roo/rules/goal-tools.md',rule)
        break
      case 'opencode': {
        const dir = global ? '.config/opencode/' : '.opencode/'
        const entry = dir+'goal-tools/index.mjs'
        add(entry,source('opencode/index.mjs').replace('../../packages/core/','./'))
        add(dir+'goal-tools/goal.mjs',source('../packages/core/goal.mjs'))
        add(global ? dir+'opencode.json' : 'opencode.json',{plugin:[pathToFileURL(resolve(base,entry)).href]})
        break
      }
      case 'dsh':
        for (const file of ['index.mjs','package.json','cordis.patch.yml','icon.svg','locale/en.json','locale/zh.json'])
          add('.dsh/plugins/dsh-goal-tools/'+file,source('dsh/'+file).replace('../../packages/core/','./packages/core/'))
        add('.dsh/plugins/dsh-goal-tools/packages/core/goal.mjs',source('../packages/core/goal.mjs'))
        break
    }
  }
  if (!apply) console.log('Preview only. Add --apply to write.')
  for (const step of plan) step()
  console.log(plan.length+' changes')
}
