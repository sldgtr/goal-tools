import { join, resolve } from 'node:path'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, rmdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { validateGoal } from './goal.mjs'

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
  run(action, args = {}) {
    let error
    const result = this.transact(goal => {
      if (goal?.phase === 'active' && goal.deadline && goal.deadline.at <= Date.now()) {
        goal = goal.deadline.action === 'clear' ? null : { ...goal, phase:'paused', reason:'deadline', deadline:null }
      }
      if (action === 'status') return goal
      if (action === 'set') return { ...validateGoal(args), phase:'active', round:0, checkpoints:[] }
      if (action === 'clear') return null
      if (action === 'stop' && goal?.phase !== 'active') return goal
      if (!goal) { error = 'No goal'; return null }
      if (action === 'complete') return { ...goal, phase:'complete', deadline:null, reason:null }
      if (action === 'resume' && goal.phase === 'paused' && goal.round < (goal.max_rounds ?? Infinity))
        return { ...goal, phase:'active', reason:null }
      if (goal.phase === 'active') {
        if (action === 'pause') return { ...goal, phase:'paused', deadline:null, reason:'manual' }
        if (['checkpoint','stop'].includes(action)) {
          if (goal.round >= goal.max_rounds) return { ...goal, phase:'paused', reason:'max_rounds', deadline:null }
          if (action === 'checkpoint') {
            if (!args.progress?.trim()) throw Error('Missing progress')
            goal.checkpoints.push({ progress:args.progress, evidence:args.evidence, at:Date.now() })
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
