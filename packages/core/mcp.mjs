import { createInterface } from 'node:readline'
import { GoalStateStore } from './state.mjs'
import { fields, schema } from './goal.mjs'

export function serve(claude = false) {
  const definitions = {
    set:'Set or replace a durable workspace goal. MCP stores state across turns and cannot start turns itself.',
    status:'Check progress and apply elapsed deadlines. Check before continuing work.',
    checkpoint:'Record progress and optional evidence, consuming one round.',
    pause:'Pause and cancel the deadline.',
    resume:'Resume a paused goal with remaining rounds, without a deadline.',
    complete:'Mark verified work complete and cancel the deadline.',
    clear:'Remove the goal and its checkpoints.'
  }
  const tools = Object.entries(definitions).map(([action,description]) => {
    const properties = action === 'set' ? {...fields, max_stagnant_stops:{type:'integer',default:3}} : action === 'checkpoint'
      ? { progress:{type:'string'}, evidence:{type:'string'} } : {}
    properties.session_id = { type:'string', description:claude ? 'Current Claude session ID from the goal skill' : 'Omit for workspace hooks. Only set for a dedicated session or a subagent ID.' }
    const required = action === 'set' ? ['objective'] : action === 'checkpoint' ? ['progress'] : []
    if (claude && !process.env.CLAUDE_SESSION_ID) required.push('session_id')
    return {name:'goal_' + action, description, inputSchema:schema(properties,required)}
  })
  function handle(method, params) {
    switch (method) {
      case 'initialize': {
        const versions = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
        return {protocolVersion:versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
          capabilities:{ tools:{} }, serverInfo:{name:'goal-tools', version:'3.0.0'}}
      }
      case 'ping': return {}
      case 'tools/list': return {tools}
      case 'tools/call': {
        const tool = tools.find(t => t.name === params.name)
        const args = params.arguments === undefined ? {} : params.arguments
        if (!tool || !args || typeof args !== 'object' || Array.isArray(args))
          throw Object.assign(Error('Invalid tool or arguments'),{code:-32602})
        try {
          const {properties,required} = tool.inputSchema
          for (const key of required) if (!Object.hasOwn(args,key)) throw Error('Missing ' + key)
          for (const [key,value] of Object.entries(args)) {
            const type = properties[key]?.type
            if (!Object.hasOwn(properties,key) || !(type === 'integer' ? Number.isInteger(value) : typeof value === type))
              throw Error('Invalid ' + key)
          }
          const env = process.env
          const id = claude ? env.CLAUDE_SESSION_ID || args.session_id :
            args.session_id ?? env.GOAL_SESSION_ID ?? 'default'
          const workspace = (claude && env.CLAUDE_PROJECT_DIR) || env.GOAL_WORKSPACE || process.cwd()
          const goal = new GoalStateStore(workspace,id).run(tool.name.slice(5),args)
          return {content:[{type:'text',text:JSON.stringify({goal})}]}
        } catch (err) { return {isError:true,content:[{type:'text',text:err.message}]} }
      }
      default: throw Object.assign(Error('Method not found'),{code:-32601})
    }
  }
  const send = message => process.stdout.write(JSON.stringify({jsonrpc:'2.0', ...message}) + '\n')
  const lines = createInterface({input:process.stdin, crlfDelay:Infinity})
  const close = () => lines.close()
  lines.once('error', close)
  process.stdout.once('error', close)
  lines.once('close', () => {
    process.stdin.destroy()
  })
  return lines.on('line',line => {
    let msg
    try { msg = JSON.parse(line) }
    catch { return send({id:null,error:{code:-32700,message:'Parse error'}}) }
    if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string' ||
        (msg.id != null && !['number','string'].includes(typeof msg.id)))
      return send({id:null,error:{code:-32600,message:'Invalid request'}})
    if (!Object.hasOwn(msg,'id')) return
    const {id,method,params = {}} = msg
    if (!params || typeof params !== 'object' || Array.isArray(params))
      return send({id,error:{code:-32602,message:'Invalid params'}})
    try { send({id,result:handle(method,params)}) }
    catch (err) { send({id,error:{code:err.code ?? -32603,message:err.message}}) }
  })
}
