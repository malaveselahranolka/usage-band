# usage-band

A Claude Code mod that adds one bar above the prompt box:

- **Rings** for how full the context window is and how much of the 5-hour and 7-day usage limits is used (green under 70 %, amber under 90 %, red above; `–` while Claude Code has no reading, e.g. before the first reply or without a subscription).
- **Prompt cache**: `warm · N min left` until it expires, or `cold`. The time comes from Claude Code itself and counts down between turns.
- **Master prompt** button: rewrites the draft in your prompt box into a stronger, more ambitious prompt and puts it back in the box, so you can read it before you send it. It never sends anything.

The bar only reads Claude Code's own numbers and makes no model calls. Only a press of Master prompt calls the model: it forks the session's own conversation (with the CLAUDE.md and memory it was sent with) on the session's model, so the rewrite names your real files, rules and decisions. With the cache warm the conversation is read from cache and a press is cheap; with it cold the whole conversation is processed again. In a fresh session with nothing to fork yet it falls back to `sonnet` without context.

Works in the terminal and in the Claude Desktop app. Needs a recent Claude Code (validated on 2.1.335): an older CLI rejects the mod's hooks with `"session.measure" is not an event`.

## Install

At the prompt of a terminal session:

```
/plugin install usage-band --marketplace malaveselahranolka/usage-band
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session, the Desktop app's included).

From a shell:

```
claude plugin install usage-band --marketplace malaveselahranolka/usage-band
```

In the Desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `malaveselahranolka/usage-band`, then Add plugin.

## Use

- Desktop: click **Master prompt**.
- Terminal: click it, or press ctrl+x tab to focus the bar, then `m`.
- Collapse the bar with ctrl+x ctrl+a or its `[-]`.

## Develop

```
claude plugin validate .
claude plugin test .
```
