#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { GoalStateStore } from '../packages/core/state.mjs'
import { hook } from '../packages/core/hook.mjs'
import { serve } from '../packages/core/mcp.mjs'
import { setup } from '../packages/setup.mjs'

const [action,...args] = process.argv.slice(2)
const strings = names => Object.fromEntries(names.map(key => [key,{type:'string'}]))
const flag = {type:'boolean'}
try {
  if (action === 'mcp') serve()
  else if (action === 'hook') hook(args[0])
  else if (action === 'setup') {
    const {values} = parseArgs({args,options:{agent:{type:'string'},global:flag,project:flag,apply:flag,uninstall:flag}})
    setup(values)
  } else if (!action || ['--help','-h','help'].includes(action)) {
    console.log(`goal-tools setup --agent all|codex|claude|cursor|gemini|antigravity|windsurf|cline|roo|opencode|dsh [--global|--project] [--apply] [--uninstall]
goal-tools set "objective" [--max-rounds N] [--max-stagnant-stops N] [--max-minutes N | --ends-at ISO] [--on-deadline pause|clear] [--verify-cmd COMMAND]
goal-tools status | pause | resume | clear | doctor | complete [--verify-cmd COMMAND] | mcp`)
  } else {
    const options = action === 'set' ? strings(['max-minutes','max-rounds','ends-at','on-deadline','max-stagnant-stops','verify-cmd']) :
      action === 'complete' ? strings(['verify-cmd']) : {}
    const {values,positionals} = parseArgs({args,options,allowPositionals:action === 'set'})
    if (positionals.length > 1) throw Error('Quote the objective')
    if (values['verify-cmd'] !== undefined && !values['verify-cmd'].trim()) throw Error('Empty verification command')
    const store = new GoalStateStore(process.env.GOAL_WORKSPACE || process.cwd(),process.env.GOAL_SESSION_ID || 'default')
    if (action === 'doctor') {
      store.run('status')
      console.log('Node '+process.version+' · state readable and lock acquired · '+store.file)
    } else {
      const input = {objective:positionals[0]}
      for (const [key,value] of Object.entries(values))
        if (key !== 'verify-cmd') input[key.replaceAll('-','_')] = key.startsWith('max-') ? Number(value) : value
      console.log(JSON.stringify(store.run(action,input,values['verify-cmd']),null,2))
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
