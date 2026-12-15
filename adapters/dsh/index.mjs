import { Deadlines, fields, schema, validateGoal } from '../../packages/core/goal.mjs'

export const name = 'dsh-goal-tools'
export const inject = ['agents', 'goals', 'tools']
const reference = ({ id, revision }) => ({ id, revision })
const matches = (goal, ref) => goal?.phase === 'active' && goal.id === ref?.id && goal.revision === ref.revision

export function apply(ctx) {
  const goals = ctx.goals
  if (!goals) throw Error('Enable @deepseek-ai/dsh-goal in this profile')
  const timers = new Deadlines()
  ctx.effect(() => () => timers.dispose())

  async function run(action, input, agent) {
    if (!agent) throw Error('A live agent is required')
    const key = agent.id ?? agent
    let goal = await goals.get(agent)
    if (action === 'set') {
      const { objective, deadline, max_rounds } = validateGoal(input)
      const spec = { objective }
      if (max_rounds !== undefined) spec.maxGoalRounds = max_rounds
      if (goal?.phase === 'active' && goal.roundsStarted < (max_rounds ?? goal.maxGoalRounds)) {
        await goals.edit(agent, reference(goal), spec)
      } else {
        if (goal) await goals.clear(agent, reference(goal))
        await goals.create(agent, spec)
      }
      goal = await goals.get(agent)
      const ref = reference(goal)
      timers.arm(key, deadline, ref, async current => {
        const live = await goals.get(agent)
        if (current() && matches(live, ref)) await goals[deadline.action](agent, reference(live))
      })
    } else if (action !== 'status') {
      if (!goal) throw Error('No current goal')
      await goals[action](agent, reference(goal))
      timers.cancel(key)
      goal = await goals.get(agent)
    }
    const entry = timers.entries.get(key)
    if (entry && !matches(goal,entry.identity)) timers.cancel(key)
    return { goal: goal ?? null, deadline: timers.entries.get(key)?.deadline ?? null }
  }

  for (const action of ['set','status','pause','resume','complete','clear']) {
    ctx.tools.register({
      name: 'goal_' + action,
      description: action === 'set' ? 'Set or replace a native goal with optional deadline and round limit.' :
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
