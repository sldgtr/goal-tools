import { Deadlines, fields, schema, validateGoal } from '../../packages/core/goal.mjs'

const { max_rounds, ...nativeFields } = fields
const descriptions = {
  set:'Set or replace the native /goal objective with an optional deadline.',
  status:'Read native /goal status and the scheduled deadline.',
  pause:'Pause the native goal and cancel the timer.',
  resume:'Resume the native goal without a timer.',
  clear:'Clear the native goal and cancel the timer.'
}
export default {
  id:'goal-tools',
  async setup(ctx) {
    const timers = new Deadlines()
    const command = (sessionID,text) => ctx.session.command({sessionID,name:'goal',text})
    async function status(id) {
      try { return (await command(id,'')) || 'No goal is set.' }
      catch (error) {
        const message = String(error.message ?? error).split(/\r?\n/).filter(x => !x.startsWith('Usage: /goal')).join('\n').trim()
        if (message && !/^(Goal |No goal)/.test(message)) throw error
        return message || 'No goal is set.'
      }
    }
    const same = (raw,objective) => raw === 'Goal active: ' + objective || raw.startsWith('Goal active: ' + objective + '\n')
    await ctx.tool.transform(editor => {
      for (const [action,description] of Object.entries(descriptions)) editor.add({
        name:'goal_' + action, description, options:{codemode:true},
        input:action === 'set' ? schema(nativeFields,['objective']) : schema(),
        async execute(input,{sessionID:id}) {
          let text
          if (action === 'set') {
            const {objective,deadline} = validateGoal(input)
            if (/^(clear|pause|resume)$/i.test(objective)) throw Error('Reserved goal command')
            await command(id,objective)
            timers.arm(id,deadline,objective,async current => {
              const raw = await status(id)
              if (current() && same(raw,objective)) await command(id,deadline.action)
            })
            text = 'Goal set: ' + objective
          } else if (action === 'status') {
            text = await status(id)
            const entry = timers.entries.get(id)
            if (entry && !same(text,entry.identity)) timers.cancel(id)
          } else {
            await command(id,action)
            timers.cancel(id)
            text = 'Goal command applied: ' + action
          }
          const d = timers.entries.get(id)?.deadline
          if (d) text += '\ndeadline: ' + new Date(d.at).toISOString() + ' (' + d.action + ')'
          return {content:[{type:'text',text}]}
        }
      })
    })
    return () => timers.dispose()
  }
}
