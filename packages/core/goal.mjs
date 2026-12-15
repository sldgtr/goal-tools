export const fields = {
  objective: { type: 'string', description: 'Concrete, verifiable objective (1–4000 characters)' },
  ends_at: { type: 'string', description: 'ISO timestamp with timezone, within seven days' },
  max_minutes: { type: 'number', description: 'Positive minutes up to 10080, instead of ends_at' },
  on_deadline: { type: 'string', enum: ['clear', 'pause'], default: 'clear' },
  max_rounds: { type: 'integer', description: 'Positive round limit' }
}
export function schema(properties = {}, required = []) {
  return { type: 'object', properties, required, additionalProperties: false }
}
export function validateObjective(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 4000)
    throw Error('objective must have 1–4000 characters')
  return value.trim()
}
export function parseDeadline({ ends_at, max_minutes, on_deadline = 'clear' }, now = Date.now()) {
  if (!['pause','clear'].includes(on_deadline)) throw Error('Invalid on_deadline')
  let at
  if (ends_at !== undefined) {
    if (max_minutes !== undefined) throw Error('Choose ends_at or max_minutes')
    const match = typeof ends_at === 'string' && /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.exec(ends_at)
    at = Date.parse(ends_at)
    if (!match || !Number.isFinite(at) || new Date(match[1]).toISOString().slice(0,10) !== match[1])
      throw Error('Expected ISO ends_at with timezone')
  } else if (max_minutes !== undefined) {
    if (!Number.isFinite(max_minutes) || max_minutes <= 0) throw Error('Expected positive max_minutes')
    at = now + Math.ceil(max_minutes * 60000)
  } else return null
  if (at <= now || at - now > 604800000) throw Error('Deadline must be within the next seven days')
  return { at, action: on_deadline }
}
export function validateGoal(input) {
  const { max_rounds } = input
  if (max_rounds !== undefined && (!Number.isSafeInteger(max_rounds) || max_rounds < 1))
    throw Error('Expected positive integer max_rounds')
  return { objective: validateObjective(input.objective), deadline: parseDeadline(input), max_rounds }
}

// Keep ownership until the asynchronous native status check finishes.
export class Deadlines {
  entries = new Map()
  cancel(key) {
    clearTimeout(this.entries.get(key)?.timer)
    this.entries.delete(key)
  }
  dispose() {
    for (const key of this.entries.keys()) this.cancel(key)
  }
  arm(key, deadline, identity, fire) {
    this.cancel(key)
    if (!deadline) return
    const entry = { deadline, identity }
    const current = () => this.entries.get(key) === entry
    const tick = async () => {
      if (!current()) return
      if (deadline.at > Date.now()) {
        entry.timer = setTimeout(tick, deadline.at - Date.now())
        entry.timer.unref?.()
        return
      }
      try { await fire(current) }
      catch (e) { console.warn('Goal deadline skipped:', e.message) }
      finally { if (current()) this.cancel(key) }
    }
    this.entries.set(key, entry)
    tick()
  }
}
