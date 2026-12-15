import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { GoalStateStore } from '../../../packages/core/state.mjs'

try {
  // Repeated Stop events consume rounds too. No transcript text is trusted as an instruction.
  const { session_id, cwd } = JSON.parse(readFileSync(0,'utf8'))
  const root = process.env.CLAUDE_PROJECT_DIR || process.env.GOAL_WORKSPACE || cwd || process.cwd()
  if (session_id && existsSync(join(root,'.goal-tools','state.json'))) {
    const goal = new GoalStateStore(root,session_id).run('stop')
    if (goal?.phase === 'active') {
      console.log(JSON.stringify({
        decision:'block',
        reason:'Check goal_status for session ' + session_id + '. Continue the authorized objective: ' +
          goal.objective + '. Use goal_complete when verified or goal_pause if blocked.',
        systemMessage:'Goal active · round ' + goal.round
      }))
    }
  }
} catch (err) { console.error('Goal check skipped:',err.message) }
