import { Deadlines, fields, schema, validateGoal } from '../../packages/core/goal.mjs'

export const name = 'dsh-goal-tools'
export const inject = ['agents', 'goals', 'tools']
const reference = ({ id, revision }) => ({ id, revision })
const matches = (goal, ref) => goal?.phase === 'active' && goal.id === ref?.id && goal.revision === ref.revision

export function apply(ctx) {
  const goals = ctx.goals
  if (!goals) throw Error('Enable @deepseek-ai/dsh-goal in this profile')
  const timers = new Deadlines()
  let disposed = false
  ctx.effect(() => () => {
    disposed = true
    timers.dispose()
  })

  async function run(action, input, agent) {
    if (!agent) throw Error('A live agent is required')
    const key = agent.id ?? agent
    const previous = timers.entries.get(key)
    let goal = await goals.get(agent)
    if (action === 'set') {
      const { objective, deadline, max_rounds } = validateGoal(input)
      const spec = { objective }
      if (max_rounds !== undefined) spec.maxGoalRounds = max_rounds
      let written
      if (!goal || goal.phase === 'complete') {
        // Native create can replace a completed goal in one durable change.
        written = await goals.create(agent, spec)
      } else if (goal.phase !== 'active') {
        throw Error('Goal is ' + goal.phase + '. Use goal_resume to continue it, or goal_clear then goal_set only if discarding it is intended.')
      } else if (goal.roundsStarted >= (max_rounds ?? goal.maxGoalRounds)) {
        throw Error('Retry goal_set with max_rounds greater than ' + goal.roundsStarted + ' to preserve rounds, or explicitly goal_clear before starting over.')
      } else {
        written = await goals.edit(agent, reference(goal), spec)
      }

      // Only the mutation result identifies our write. A later read may be another set.
      const ref = reference(written)
      let observed = timers.entries.get(key)
      goal = await goals.get(agent)
      // The old deadline may have expired during this read. Confirm the native
      // revision again before replacing any timer whose ownership changed.
      if (!disposed && observed !== timers.entries.get(key)) {
        observed = timers.entries.get(key)
        goal = await goals.get(agent)
      }
      if (disposed || !matches(goal, ref) || observed !== timers.entries.get(key))
        throw Error('Goal changed or plugin unloaded during goal_set. Check goal_status before retrying.')
      timers.arm(key, deadline, ref, async current => {
        const live = await goals.get(agent)
        if (current() && matches(live, ref)) await goals[deadline.action](agent, reference(live))
      })
    } else if (action !== 'status') {
      if (!goal) throw Error('No current goal')
      await goals[action](agent, reference(goal))
      if (previous === timers.entries.get(key)) timers.cancel(key)
      goal = await goals.get(agent)
    }
    const entry = timers.entries.get(key)
    const valid = entry && matches(goal, entry.identity)
    return { goal: goal ?? null, deadline: valid ? entry.deadline : null }
  }

  for (const action of ['set','status','pause','resume','complete','clear']) {
    ctx.tools.register({
      name: 'goal_' + action,
      description: action === 'set' ? 'Create a goal or edit an active one with optional deadline and round limit. Only completed goals can be replaced directly.' :
        action + ' the current native goal. Status includes its scheduled deadline.',
      parameters: action === 'set' ? schema(fields,['objective']) : schema(),
      output: {
        schema: schema({ message:{type:'string'} }, ['message']),
        render: (_, value) => [{type:'text',text:value.message}]
      },
      async execute(input, exec) {
        try { return { message:JSON.stringify(await run(action,input,exec.agent)) } }
        catch (err) { return { message:JSON.stringify({ error:err.message }) } }
      }
    })
  }
}
