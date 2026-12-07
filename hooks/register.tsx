import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Usage } from '../types'

const usage = atom({ plugin: 'usage-band', key: 'usage' } as const, null)
const isRewriting = atom(
  { plugin: 'usage-band', key: 'isRewriting' } as const,
  false,
)

// The only model call of the mod: a press of Master prompt makes one.
// It forks the session's own conversation (with the CLAUDE.md and memory it was sent with);
// a session with nothing to fork yet falls back to MODEL without that context.
const MODEL = 'sonnet'
const SYSTEM = `This is a Master prompt request from the usage-band mod, not a message from the person. You have no tools: answer straight away.
Rewrite the draft below, a prompt the person is about to send to Claude Code, into a stronger, more ambitious prompt: the goal and why it matters, the concrete deliverable, scope and constraints, what "done" looks like and how to verify it, and room to go beyond the minimum where that adds real value.
Where this conversation, CLAUDE.md or memory tell you about the project, the person's rules or the work so far, use it: name the real files, decisions and constraints that apply, and leave out what is already settled.
Keep every fact, name, path and requirement of the draft. Invent nothing: where something is unknown, have the agent find it out.
Write in the draft's language. Do not answer or carry out the draft.
Reply with the rewritten prompt only: no preamble, no quotes, no code fence.`

let tick: Timer | undefined

// Plain usage() is the status line's own figures: no breakdown, so no model or token-count call.
async function refresh($: EngineInterface) {
  const u = await $.session.usage()
  const limit = (kind: string) =>
    u.rateLimits.find(r => r.kind === kind)?.percentUsed ?? null
  const next: Usage = {
    context: u.context.percent ?? null,
    fiveHour: limit('five_hour'),
    sevenDay: limit('seven_day'),
    cacheExpiresAt: u.promptCache?.isWarm
      ? (u.promptCache.expiresAt ?? null)
      : null,
  }
  await update($, usage, () => next)
}

async function masterPrompt($: EngineInterface) {
  if (await read($, isRewriting)) return
  const { text: draft } = await $.prompt.read()
  if (!draft.trim()) {
    $.ui.toast('Master prompt: the prompt box is empty')
    return
  }
  await update($, isRewriting, () => true)
  try {
    const wrapped = `<draft>\n${draft}\n</draft>`
    let r = await $.model.fork({ prompt: `${SYSTEM}\n\n${wrapped}` })
    if (!r.isAnswered && r.reason === 'nothing-to-fork') {
      r = await $.model.complete({
        model: MODEL,
        system: SYSTEM,
        prompt: wrapped,
        maxTokens: 4096,
        timeoutMs: 120_000,
      })
    }
    if (!r.isAnswered) {
      $.ui.toast(`Master prompt failed: ${r.reason}`)
      return
    }
    if ((await $.prompt.read()).text !== draft) {
      $.ui.toast('Master prompt: the draft changed meanwhile, left as it was')
      return
    }
    const filled = await $.prompt.fill({ text: r.text.trim(), mode: 'replace' })
    if (!filled.isFilled) {
      $.ui.toast(`Master prompt: the box refused the text (${filled.refusal ?? 'refused'})`)
    }
  } finally {
    await update($, isRewriting, () => false)
  }
}

const clamp = (pct: number) => Math.min(100, Math.max(0, pct))
const show = (pct: number | null) => (pct === null ? '–' : `${Math.round(pct)}%`)
const tone = (pct: number | null) =>
  pct === null ? 'inactive' : pct < 70 ? 'success' : pct < 90 ? 'warning' : 'error'
const HEX = { inactive: '#8888', success: '#22c55e', warning: '#f59e0b', error: '#ef4444' }
const GLYPHS = ['○', '◔', '◑', '◕', '●']
const glyph = (pct: number | null) =>
  pct === null ? '○' : GLYPHS[Math.round(clamp(pct) / 25)] ?? '●'
const donut = (pct: number | null) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">` +
  `<circle cx="18" cy="18" r="14" fill="none" stroke="#8884" stroke-width="6"/>` +
  `<circle cx="18" cy="18" r="14" fill="none" stroke="${HEX[tone(pct)]}" stroke-width="6" pathLength="100" ` +
  `stroke-dasharray="${clamp(pct ?? 0)} 100" transform="rotate(-90 18 18)"/></svg>`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // State outlives a reload: a rewrite cut off by one must not leave the button stuck.
    await update($, isRewriting, () => false)
    await refresh($)
    tick?.cancel()
    // Redraws the cache minutes and catches figures between turns.
    tick = $.clock.every(60_000, () => void refresh($))
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await refresh($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const u = await read($, usage)
    const isBusy = await read($, isRewriting)
    const now = await $.clock.now()
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const Svg = 'Svg' in els ? els.Svg : undefined

    const left = u?.cacheExpiresAt ? u.cacheExpiresAt - now : 0
    const cache = left > 0 ? `warm · ${Math.ceil(left / 60_000)} min left` : 'cold'

    const ring = (label: string, pct: number | null) => (
      <Box flexDirection="row" alignItems="center" gap={1}>
        {Svg ? (
          <Svg source={donut(pct)} alt={`${label} ${show(pct)}`} width={16} height={16} />
        ) : (
          <Text color={tone(pct)}>{glyph(pct)}</Text>
        )}
        <Text dimColor>{label}</Text>
        <Text>{show(pct)}</Text>
      </Box>
    )

    return (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={2}>
        {ring('Context', u?.context ?? null)}
        {ring('5h', u?.fiveHour ?? null)}
        {ring('7d', u?.sevenDay ?? null)}
        <Box flexDirection="row" gap={1}>
          <Text dimColor>Cache</Text>
          <Text color={left > 0 ? 'warning' : 'suggestion'}>{cache}</Text>
        </Box>
        <Button
          key="master"
          hotkey="m"
          variant="primary"
          label={isBusy ? 'Rewriting…' : 'Master prompt'}
          onPress={() => masterPrompt($)}
        />
      </Box>
    )
  })
}
