export type Usage = {
  /** Percent of the context window in use; null before the first response. */
  context: number | null
  /** Percent of the 5-hour and 7-day limits used; null off a subscription. */
  fiveHour: number | null
  sevenDay: number | null
  /** When the prompt cache goes cold, in $.clock.now() ms; null when cold. */
  cacheExpiresAt: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { usage: Usage | null; isRewriting: boolean }
  }
}
