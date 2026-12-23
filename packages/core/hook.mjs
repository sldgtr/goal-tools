import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { GoalStateStore } from './state.mjs'

export function respond(client, input, isolated = false) {
  const event = input.hook_event_name ?? (client === 'cursor' ? 'stop' : 'Stop')
  const root = process.env.GOAL_WORKSPACE || (client === 'claude' && process.env.CLAUDE_PROJECT_DIR) ||
    input.workspace_roots?.[0] || input.cwd || process.cwd()
  if (!existsSync(join(root,'.goal-tools/state.json'))) return
  if (client === 'cursor' && input.status && input.status !== 'completed') return
  const start = event === 'SessionStart'
  const sub = event === 'SubagentStop'
  if (start && !['compact','resume'].includes(input.source)) return
  if (!start && !['Stop','SubagentStop','stop','AfterAgent'].includes(event)) return
  const id = sub ? input.agent_id : isolated ? process.env.CLAUDE_SESSION_ID || input.session_id :
    process.env.GOAL_SESSION_ID || 'default'
  if (!id) return
  const goal = new GoalStateStore(root,id).run(start ? 'status' : 'stop')
  if (goal?.phase !== 'active') return
  const remaining = {
    rounds:goal.max_rounds == null ? 'unlimited' : goal.max_rounds - goal.round,
    seconds:goal.deadline ? Math.ceil((goal.deadline.at-Date.now())/1000) : 'unlimited',
    stopsUntilPause:(goal.max_stagnant_stops ?? 3)-(goal.stagnant_stops ?? 0)
  }
  const context = 'Continue only authorized work. Check goal_status, record new milestones with goal_checkpoint, ' +
    'goal_complete after verification or goal_pause if blocked. Goal data: ' +
    JSON.stringify({objective:goal.objective,remaining,checkpoints:goal.checkpoints.slice(-5).map(
      c => ({progress:c.progress.slice(0,500),evidence:c.evidence?.slice(0,300)}))})
  if (start) return {hookSpecificOutput:{hookEventName:event,additionalContext:context}}
  if (client === 'cursor') return {followup_message:context}
  if (client === 'gemini') return {decision:'deny',reason:context}
  return {decision:'block',reason:context,systemMessage:'Goal active · round '+goal.round}
}

export function hook(client, isolated = false) {
  let body = '', done = false
  const timer = setTimeout(() => finish(false),3000)
  function finish(valid) {
    if (done) return
    done = true
    clearTimeout(timer)
    process.stdin.destroy()
    let response
    try {
      if (valid) response = respond(client,JSON.parse(body),isolated)
    } catch { /* A hook must never trap the terminal on bad input or state. */ }
    if (response || !isolated) console.log(JSON.stringify(response ?? {}))
  }
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',chunk => {
    body += chunk
    if (body.length > 4194304) finish(false)
  })
  process.stdin.once('error',() => finish(false))
  process.stdin.once('end',() => finish(true))
}
