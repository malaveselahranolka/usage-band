import { expect, mock, test } from 'claude-code/testing'
import type { On, SessionUsage } from 'claude-code'

const BAND = {
  plugin: 'usage-band',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const NOW = 1_000_000_000
const USAGE = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

// Stands for the engine: the figures, the box, the model; counts what the mod asks.
function engine(on: On, figures: Partial<SessionUsage>, draft = '', withClock = true, canFork = true) {
  const seen = { modelCalls: 0, forks: [] as string[], completes: 0, fills: [] as { text: string; mode: string }[] }
  if (withClock) mock.clock(on, { now: NOW })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], ...figures },
  }))
  on('prompt.read', () => ({ value: { text: draft, cursor: draft.length } }))
  on('model.fork', (_, e) => {
    seen.modelCalls += 1
    seen.forks.push(e.prompt)
    return canFork
      ? { value: { isAnswered: true as const, text: '  Stronger prompt  ', usage: USAGE } }
      : { value: { isAnswered: false as const, reason: 'nothing-to-fork' as const } }
  })
  on('model.complete', () => {
    seen.modelCalls += 1
    seen.completes += 1
    return { value: { isAnswered: true as const, text: '  Stronger prompt  ', usage: USAGE } }
  })
  on('prompt.fill', (_, e) => {
    seen.fills.push({ text: e.text, mode: e.mode })
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  return seen
}

test('rings, limits and a warm cache, with no model call', async ($, on) => {
  const seen = engine(on, {
    context: { window: 200_000, tokens: 68_000, percent: 34 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 52 },
      { kind: 'seven_day', percentUsed: 91.5 },
    ],
    promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 41.5 * 60_000 },
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /^34%$/ }))?.text).toBe('34%')
    expect((await ui.find({ type: 'Text', text: /^52%$/ }))?.text).toBe('52%')
    expect((await ui.find({ type: 'Text', text: /^92%$/ }))?.text).toBe('92%')
    expect((await ui.find({ type: 'Text', text: /warm/ }))?.text).toBe('warm · 42 min left')
    await ui.unmount()
  }
  expect(seen.modelCalls).toBe(0)
})

test('the cache countdown moves between turns and goes cold', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  engine(on, { promptCache: { isWarm: true, ttl: '1h', expiresAt: NOW + 42 * 60_000 } }, '', false)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /warm|cold/ }))?.text).toBe('warm · 42 min left')
  await clock.advance(10 * 60_000)
  expect((await ui.find({ type: 'Text', text: /warm|cold/ }))?.text).toBe('warm · 32 min left')
  await clock.advance(33 * 60_000)
  expect((await ui.find({ type: 'Text', text: /warm|cold/ }))?.text).toBe('cold')
  await ui.unmount()
})

test('cold cache and no figures yet draw dashes and "cold"', async ($, on) => {
  engine(on, {})
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /^cold$/ }))?.text).toBe('cold')
    expect((await ui.find({ type: 'Text', text: /^–$/ }))?.text).toBe('–')
    await ui.unmount()
  }
})

test('Master prompt forks the conversation once and puts the rewrite back in the box', async ($, on) => {
  const seen = engine(on, {}, 'fix the login bug')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    await ui.press({ key: 'master' })
    await ui.unmount()
  }
  expect(seen.forks.length).toBe(2)
  expect(seen.completes).toBe(0)
  expect(seen.forks[0]).toContain('<draft>\nfix the login bug\n</draft>')
  expect(seen.fills).toEqual([
    { text: 'Stronger prompt', mode: 'replace' },
    { text: 'Stronger prompt', mode: 'replace' },
  ])
})

test('with nothing to fork yet, Master prompt falls back to one plain call', async ($, on) => {
  const seen = engine(on, {}, 'fix the login bug', true, false)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'master' })
  await ui.unmount()
  expect(seen.forks.length).toBe(1)
  expect(seen.completes).toBe(1)
  expect(seen.fills).toEqual([{ text: 'Stronger prompt', mode: 'replace' }])
})

test('an empty draft makes no model call', async ($, on) => {
  const seen = engine(on, {}, '   ')
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'master' })
  await ui.unmount()
  expect(seen.modelCalls).toBe(0)
  expect(seen.fills).toEqual([])
})
