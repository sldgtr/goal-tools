import { join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, rmdirSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { validateGoal } from './goal.mjs'
import { spawnSync } from 'node:child_process'

// Only commands supplied by a trusted CLI or server environment can execute.
function digest(command) {
  if (!command?.trim()) throw Error('Empty verification command')
  return createHash('sha256').update(command).digest('hex')
}

function checkState(g) {
  if (g == null) return
  const positive = n => Number.isSafeInteger(n) && n > 0
  if (!['active','paused','complete'].includes(g.phase) ||
      typeof g.objective !== 'string' || !g.objective.trim() || g.objective.length > 4000 ||
      !Number.isSafeInteger(g.round) || g.round < 0 ||
      !Array.isArray(g.checkpoints) || g.checkpoints.some(c => typeof c?.progress !== 'string' || (c.evidence !== undefined && typeof c.evidence !== 'string')) ||
      (g.max_rounds !== undefined && !positive(g.max_rounds)) ||
      (g.deadline != null && (!positive(g.deadline.at) || !['clear','pause'].includes(g.deadline.action))) ||
      (g.max_stagnant_stops !== undefined && !positive(g.max_stagnant_stops)) ||
      (g.stagnant_stops !== undefined && (!Number.isSafeInteger(g.stagnant_stops) || g.stagnant_stops < 0)))
    throw Error('Invalid goal state')
}

export class GoalStateStore {
  constructor(workspace, sessionId) {
    if (typeof sessionId !== 'string' || !sessionId.trim()) throw Error('Missing session ID')
    this.dir = resolve(workspace, '.goal-tools')
    this.file = join(this.dir, 'state.json')
    this.key = 'session:' + sessionId
  }
  // Serialize independent hook and server processes across a short read-modify-write.
  transact(fn) {
    mkdirSync(this.dir, { recursive:true, mode:0o700 })
    const lock = this.file + '.lock'
    for (let i = 0; ; i++) {
      try { mkdirSync(lock); break }
      catch (err) {
        if (err.code !== 'EEXIST' || i >= 100) throw err
        Atomics.wait(new BigInt64Array(new SharedArrayBuffer(8)), 0, 0n, 10)
      }
    }
    const temp = this.file + '.' + randomUUID()
    try {
      let state = {}
      try { state = JSON.parse(readFileSync(this.file,'utf8')) }
      catch (err) { if (err.code !== 'ENOENT') throw err }
      if (!state || typeof state !== 'object' || Array.isArray(state)) throw Error('Invalid goal state')
      const previous = JSON.stringify(state[this.key])
      const goal = fn(state[this.key] ?? null)
      if (goal) state[this.key] = goal
      else delete state[this.key]
      if (JSON.stringify(state[this.key]) !== previous) {
        writeFileSync(temp, JSON.stringify(state), { flag:'wx', mode:0o600 })
        renameSync(temp, this.file)
      }
      return goal
    } finally {
      try { unlinkSync(temp) } catch {}
      rmdirSync(lock)
    }
  }
  run(action, args = {}, command = process.env.GOAL_VERIFY_CMD) {
    if (action === 'complete') {
      const snapshot = this.run('status')
      if (!snapshot) throw Error('No goal')
      if (command !== undefined && command !== '') digest(command)
      if (snapshot.verifier && (!command || digest(command) !== snapshot.verifier))
        throw Error('Supply the original --verify-cmd or GOAL_VERIFY_CMD')
      if (command) {
        const result = spawnSync(command, {
          shell:true, cwd:join(this.dir,'..'), stdio:'ignore', timeout:30000, killSignal:'SIGKILL', windowsHide:true
        })
        if (result.status !== 0) throw Error('Verification failed or timed out')
      }
      return this.transact(goal => {
        if (JSON.stringify(snapshot) !== JSON.stringify(goal) || (goal.deadline && goal.deadline.at <= Date.now()))
          throw Error('Goal changed or expired during verification')
        return { ...goal, phase:'complete', deadline:null, reason:null }
      })
    }
    let error
    const result = this.transact(goal => {
      if (action !== 'clear' && action !== 'set') checkState(goal)
      if (goal?.phase === 'active' && goal.deadline && goal.deadline.at <= Date.now()) {
        goal = goal.deadline.action === 'clear' ? null : { ...goal, phase:'paused', reason:'deadline', deadline:null }
      }
      if (action === 'status') return goal
      if (action === 'set') {
        const { max_stagnant_stops = 3 } = args
        if (!Number.isSafeInteger(max_stagnant_stops) || max_stagnant_stops < 1)
          throw Error('Expected positive integer max_stagnant_stops')
        return { ...validateGoal(args), phase:'active', round:0, checkpoints:[],
          max_stagnant_stops, stagnant_stops:0, verifier:command ? digest(command) : undefined }
      }
      if (action === 'clear') return null
      if (action === 'stop' && goal?.phase !== 'active') return goal
      if (!goal) { error = 'No goal'; return null }

      if (action === 'resume' && goal.phase === 'paused' && goal.round < (goal.max_rounds ?? Infinity))
        return { ...goal, phase:'active', reason:null, stagnant_stops:0 }
      if (goal.phase === 'active') {
        if (action === 'pause') return { ...goal, phase:'paused', deadline:null, reason:'manual' }
        if (['checkpoint','stop'].includes(action)) {
          if (goal.round >= goal.max_rounds) return { ...goal, phase:'paused', reason:'max_rounds', deadline:null }
          if (action === 'checkpoint') {
            if (!args.progress?.trim()) throw Error('Missing progress')
            if (!goal.checkpoints.some(c => c.progress.trim() === args.progress.trim())) goal.stagnant_stops = 0
            goal.checkpoints.push({ progress:args.progress, evidence:args.evidence, at:Date.now() })
          }
          if (action === 'stop') {
            goal.stagnant_stops = (goal.stagnant_stops ?? 0) + 1
            if (goal.stagnant_stops >= (goal.max_stagnant_stops ?? 3))
              return { ...goal, phase:'paused', reason:'stagnation', deadline:null }
          }
          goal.round++
          if (action === 'checkpoint' && goal.round >= goal.max_rounds)
            return { ...goal, phase:'paused', reason:'max_rounds', deadline:null }
          return goal
        }
      }
      error = 'Invalid transition or exhausted round limit'
      return goal
    })
    if (error) throw Error(error)
    return result
  }
}
