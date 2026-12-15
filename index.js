// t3-goal-tools — agent-facing controls for OpenCode's native /goal loop.
//
// OpenCode 2.2.5+ owns the goal loop (continued turns, judge, pause/resume/clear),
// but only the user can type `/goal`. This plugin adds tools so the model can set,
// reset, inspect and end that same native goal without copy/paste.
//
// It intentionally does not implement a second goal loop: every tool delegates to
// the built-in `goal` command, so T3 Code's goal indicator and OpenCode's judge
// continue to behave exactly as before.

const MAX_MINUTES = 7 * 24 * 60
const MAX_DEADLINE_MS = MAX_MINUTES * 60_000
const deadlines = new Map() // sessionID -> { timer, at, action }

function clearDeadline(sessionID) {
  const entry = deadlines.get(sessionID)
  if (entry !== undefined) {
    clearTimeout(entry.timer)
    deadlines.delete(sessionID)
  }
}

function deadlineFrom(input) {
  let ms
  if (input.ends_at !== undefined && input.ends_at !== "") {
    const at = Date.parse(input.ends_at)
    if (Number.isNaN(at)) {
      throw new Error("ends_at must be an ISO 8601 date/time, for example 2026-12-04T18:00:00+08:00")
    }
    ms = at - Date.now()
  }
  if (input.max_minutes !== undefined && input.max_minutes !== null) {
    const minutes = Number(input.max_minutes)
    if (!Number.isFinite(minutes) || minutes <= 0) {
      throw new Error("max_minutes must be a positive number")
    }
    if (minutes > MAX_MINUTES) {
      throw new Error(`max_minutes is limited to ${MAX_MINUTES} (7 days)`)
    }
    ms = minutes * 60_000
  }
  if (ms === undefined) return null
  if (ms <= 0) throw new Error("The goal deadline is already in the past")
  return Math.min(ms, MAX_DEADLINE_MS)
}

function errorText(error) {
  if (error instanceof Error && error.message) return error.message
  return String(error)
}

/** Reads the goal by exercising the built-in bare `/goal`, whose failure message is the status text. */
async function readGoalText(command, sessionID) {
  try {
    await command(sessionID, "")
    return "No goal is set."
  } catch (error) {
    const text = errorText(error)
      .split(/\r?\n/)
      .filter((line) => !line.startsWith("Usage: /goal"))
      .join("\n")
      .trim()
    if (text === "") return "No goal is set."
    return text
  }
}

function describeDeadline(sessionID) {
  const entry = deadlines.get(sessionID)
  if (entry === undefined) return null
  return `${new Date(entry.at).toISOString()} (${entry.action} at deadline)`
}

export default {
  id: "t3-goal-tools",
  async setup(ctx) {
    const command = (sessionID, text) =>
      ctx.session.command({ sessionID, name: "goal", text })

    const scheduleDeadline = (sessionID, ms, action, objective) => {
      clearDeadline(sessionID)
      if (ms === null) return null
      const at = Date.now() + ms
      const timer = setTimeout(async () => {
        const entry = deadlines.get(sessionID)
        deadlines.delete(sessionID)
        if (entry === undefined) return
        let status
        try {
          status = await readGoalText(command, sessionID)
        } catch {
          return
        }
        // Never clear a goal the user or the model replaced after this deadline was armed.
        if (!status.startsWith("Goal active: ") || !status.includes(entry.objective)) return
        try {
          // Delegate to the same native command a user would type.
          await command(sessionID, action === "pause" ? "pause" : "clear")
        } catch {
          // The goal may have completed or been cleared first.
        }
      }, ms)
      if (typeof timer.unref === "function") timer.unref()
      deadlines.set(sessionID, { timer, at, action, objective })
      return at
    }

    await ctx.tool.transform((editor) => {
      editor.add({
        name: "goal_set",
        description:
          "Set or replace the session's autonomous goal using OpenCode's native /goal loop. " +
          "Use this whenever the user asks you to keep working until a condition is met, or to set/reset your own goal; " +
          "do not ask the user to type /goal for you. " +
          "Write a concrete, evidence-checkable objective (what to do and how completion is proven). " +
          "Optionally add a deadline with ends_at or max_minutes; the goal then ends by itself at that time. " +
          "Calling this again replaces the current goal, which doubles as a clean reset.",
        input: {
          type: "object",
          properties: {
            objective: {
              type: "string",
              description:
                "What to achieve and how completion is proven, for example: 'Ship X; done when the tests pass and the diff is reviewed'. Max 4000 characters.",
            },
            ends_at: {
              type: "string",
              description:
                "Optional ISO 8601 deadline, for example 2026-12-04T18:00:00+08:00. The goal ends at this time.",
            },
            max_minutes: {
              type: "number",
              description: `Optional relative deadline in minutes (max ${MAX_MINUTES}). Ignored when ends_at is set.`,
            },
            on_deadline: {
              type: "string",
              enum: ["clear", "pause"],
              description: "What to do at the deadline: clear the goal (default) or pause it so it can be resumed.",
            },
          },
          required: ["objective"],
          additionalProperties: false,
        },
        options: { codemode: true },
        async execute(input, toolCtx) {
          const objective = String(input.objective ?? "").trim()
          if (!objective) throw new Error("objective is required")
          if (objective.length > 4000) throw new Error("objective is limited to 4000 characters")
          if (["pause", "resume", "clear"].includes(objective.toLowerCase())) {
            throw new Error("objective cannot be exactly pause/resume/clear; add the actual objective text")
          }

          const ms = deadlineFrom(input)
          const action = input.on_deadline === "pause" ? "pause" : "clear"

          try {
            await command(toolCtx.sessionID, objective)
          } catch (error) {
            throw new Error(`Could not set the goal: ${errorText(error)}`)
          }

          const at = scheduleDeadline(toolCtx.sessionID, ms, action, objective)
          const text = [
            "Goal set.",
            `objective: ${objective}`,
            at === null ? "deadline: none" : `deadline: ${new Date(at).toISOString()} (${action} at deadline)`,
            "The native goal loop now continues this session until the judge marks it complete, the deadline passes, or the goal is paused/cleared.",
          ].join("\n")
          return { content: [{ type: "text", text }] }
        },
      })

      editor.add({
        name: "goal_status",
        description:
          "Read the session's current native goal: status, objective, rounds, reason and any deadline this plugin scheduled.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { codemode: true },
        async execute(_input, toolCtx) {
          const raw = await readGoalText(command, toolCtx.sessionID)
          const status = raw
            .split("\n")
            .filter((line) => !line.startsWith("Usage: /goal"))
            .join("\n")
            .trim()
          if (!status.startsWith("Goal ")) clearDeadline(toolCtx.sessionID)
          const deadline = describeDeadline(toolCtx.sessionID)
          return {
            content: [{ type: "text", text: deadline === null ? status : `${status}\ndeadline: ${deadline}` }],
          }
        },
      })

      editor.add({
        name: "goal_pause",
        description:
          "Pause the session's native goal. It stops continuing turns but keeps the objective so it can be resumed.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { codemode: true },
        async execute(_input, toolCtx) {
          try {
            await command(toolCtx.sessionID, "pause")
          } catch (error) {
            throw new Error(`Could not pause the goal: ${errorText(error)}`)
          }
          clearDeadline(toolCtx.sessionID)
          return { content: [{ type: "text", text: "Goal paused. Use goal_resume to continue it." }] }
        },
      })

      editor.add({
        name: "goal_resume",
        description: "Resume a paused native goal. The loop continues until the goal is complete, paused, or cleared.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { codemode: true },
        async execute(_input, toolCtx) {
          try {
            await command(toolCtx.sessionID, "resume")
          } catch (error) {
            throw new Error(`Could not resume the goal: ${errorText(error)}`)
          }
          return { content: [{ type: "text", text: "Goal resumed." }] }
        },
      })

      editor.add({
        name: "goal_clear",
        description:
          "Clear the session's native goal. This is the explicit reset: the loop stops and the goal is removed.",
        input: { type: "object", properties: {}, additionalProperties: false },
        options: { codemode: true },
        async execute(_input, toolCtx) {
          try {
            await command(toolCtx.sessionID, "clear")
          } catch (error) {
            throw new Error(`Could not clear the goal: ${errorText(error)}`)
          }
          clearDeadline(toolCtx.sessionID)
          return { content: [{ type: "text", text: "Goal cleared." }] }
        },
      })
    })

    return () => {
      for (const sessionID of [...deadlines.keys()]) clearDeadline(sessionID)
    }
  },
}
