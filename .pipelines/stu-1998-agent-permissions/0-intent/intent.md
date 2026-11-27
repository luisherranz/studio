---
issue: STU-1998
---

# Agent permission system: approval before destructive agent actions

## Goal

Studio Code never runs a destructive action, on a local site or a live one, without the user's explicit approval, given at one decision moment that names the action and its consequences, the same wherever the agent runs. When no one is there to approve, the action does not run. Users set the friction themselves by always allowing an action, except deleting a site, which always asks.

## Constraints

intent-constraint-1: A hard gate, enforced in code. A gated action does not run until the user approves it. The check lives inside tool execution, so the model can't route around it: the incident was a model judgment failure, and prompt instructions or self-reported "confirmed" flags are things a model can skip. A blocked or denied action returns to the agent as a normal tool result, which it handles conversationally.

intent-constraint-2: What's gated on local sites. Deleting a site, deleting a preview site, push, pull, and import always ask, unless the user chose "Always allow" for them (intent-constraint-5). WP-CLI is the agent's workhorse, so it is classified rather than gated as a whole: only destructive commands ask, such as database resets, permanent deletes, `search-replace`, and `eval`. Routine build work runs without friction, including post deletes that go to the trash. A command the classifier can't recognize asks: it errs toward asking, never toward missing.

intent-constraint-3: What's gated on live sites (from STU-2601). In live mode every change runs as soon as the agent sends it, and the only safeguard today is a prompt instruction. All live changes go through `wpcom_request`, and pushes through their own tool. Requests that need approval: any DELETE, plugin installs, activations, deactivations, and removals, theme switches, and pushes to the live site. Reads and ordinary content edits run without a prompt. A destructive live request never runs without explicit approval in the UI, even when the agent didn't ask first.

intent-constraint-4: Deleting a site always asks and never offers "Always allow": it permanently deletes the site's preview sites too, which is too asymmetric to hide behind a stored preference. The agent keeps the site's files on disk unless the user explicitly asked to trash them.

intent-constraint-5: "Always allow" is per tool: it runs the action now and stops asking for that tool from then on, persisted across sessions and surfaces. The user manages it in Settings and with `/permissions` in the terminal (`assets/settings-permissions.png`).

intent-constraint-6: When there's no one to ask, as in automated or headless runs, a gated action is blocked rather than allowed.

intent-constraint-7: The decision. Yes runs the tool, and its normal tool row appears with its result. No means the tool never runs: the agent acknowledges and asks what to do instead, and doesn't retry; if a model retries, the gate fires again. Denying is a decision, not an error. Any dismissal, such as an interrupt, Escape, or the session dying, is a no: the tool runs only on an explicit yes.

intent-constraint-8: One decision moment, everywhere: the same request renders as a card in Studio's conversation UIs and as a select prompt in the terminal, always naming the action and its consequences.

intent-constraint-9: Requests are not agent questions: a distinct event and rendering, with fixed decisions, dismissal meaning deny, and answers that never persist as chat messages.

intent-constraint-10: The wording. The card asks a concrete question, such as Delete site "My Fresh Website"?, with one or two plain future-tense sentences below: "This will remove the site from Studio. Its files will stay on your computer." Irreversible consequences say so: "2 preview sites will be permanently deleted — this cannot be undone." Pushes and pulls name the remote site and its environment (production or staging). Destructive WP-CLI commands get concrete questions too, such as Delete post ID 2 on "My Fresh Website"?, never raw command syntax. At most three answers: "Yes, go ahead", "Always allow" where offered, and "No, stop". They answer the title's question rather than using permission jargon such as "Allow once" (`assets/card-delete-site.png`, `assets/card-wp-cli-delete-post.png`).

intent-constraint-11: While a request is pending, the turn pauses and the card appears in the conversation. The composer locks, and the "waiting for your input" notification and the sidebar dot fire if the user is elsewhere. The card is the only representation of the action while it's pending: the tool-call row that normally precedes a tool's work is withheld, since "Delete site …" above an unanswered question reads as if it already happened.

intent-constraint-12: Focus and keyboard. When the card appears it scrolls into view and receives keyboard focus as a whole, so a screen reader announces the question and its consequences in one pass; Tab moves through the answers. Focus lands on the card, never on a button, so Enter can't trigger the destructive action until the user deliberately moves to it. Escape answers "No, stop". After deciding, focus returns to the composer. The card is deliberately not a modal, with no overlay and no focus trap: deciding well often means scrolling up to re-read what the agent was doing, and the rest of the app stays usable.

intent-constraint-13: Afterwards the card collapses to a row that matches tool-call rows (icon, mono label), with per-tool phrasing: × "Site deletion denied", ✓ "Site deletion approved", "Push to WordPress.com denied". Denied and expired requests leave only this row: no tool row, no error output. A request orphaned by a crash replays as "Permission request expired", never re-answerable (`assets/denied-rows.png`).

intent-constraint-14: File edits by the agent's Write, Edit, and Bash tools are not gated: the overwritten-CSS half of the incident needs checkpointing (STU-2011), not a prompt per write.

intent-constraint-15: Unit tests cover the classification, and an eval covers a declined approval.

## Context

intent-context-1: The incident (STU-1993). Asked to "undo that" while it was building a site, Studio Code called `site_delete` with `deleteFiles: true` and deleted the whole site, with no confirmation (`assets/incident-chat.png`, `assets/incident-transcript.png`). Nothing could have stopped it: the agent's tools execute the moment the model calls them, and several are destructive: deleting a site, which also deletes any preview sites created from it, pushing over a live site, pulling over local work, importing a backup, and destructive WP-CLI commands.

intent-context-2: The first fix, PR #4090, added a second confirmation before the agent deleted a site. PR #4640 reverted it because it broke batch deletion: asked to delete all sites, the terminal stacked one question per site that could not be answered, even when told not to ask (`assets/pr-4090-batch-delete.png`). Its author noted that a fix must handle both deleting several sites and not reading an undo request as a deletion.

intent-context-3: The issue's discussion. Trusting the agent requires transparency, without asking every time or for every action: what WordPress revisions and trash make easily reversible needs no permission, but deleting a site should never happen without explicit approval, and a WP-CLI deletion skips the trash, so it does need it. For actions other than deleting a site, settings make sense. After the Agentic UI walkthrough, where permissions were among the most agreed-on feedback: the destructive tools behave the same on every surface, so the risk already exists everywhere, and the Agentic UI puts it at the center of the app for most users. On 2026-11-22 STU-2601 (live sites) and STU-1993 were merged into this issue, as one approval gate for every destructive agent action, local and live.

intent-context-4: Related issues. STU-2011 (site checkpoints) complements this gate: trash-recoverable deletes run without a prompt by design, and checkpoints backstop what the gate lets through. STU-2604 explores the WordPress.com MCP server's task-specific tools as an alternative to raw REST requests for live sites, which may make destructive actions easier to spot.

intent-context-5: Prior art, to read as reference rather than prescription. A reference implementation is in PR #3975 (closed; fetch it with `git fetch origin pull/3975/head`), in commits `cf0487433` (gated tool permissions), `28ca3e450` (permission levels in settings), and `5c6779f49` (WP-CLI commands described in plain language), built on the code of July 2026: the design spec `docs/design-docs/agent-tool-permissions.md`, the enforcement extension `apps/cli/ai/extensions/tool-permissions.ts` with its policy, copy, and classifier modules in `apps/cli/ai/permissions/`, the shared request and decision types in `packages/common/ai/tool-permissions.ts`, the card in each conversation view, and `/permissions` in `apps/cli/ai/slash-commands.ts`. It had 40 unit tests, and the full suite, typecheck, and lint passed. The issue suggests splitting it into three PRs: the enforcement core and CLI, the desktop wiring and UI cards, and the preferences.

## Proposals

intent-proposal-1: The card's visual design. A soft neutral surface with rounded corners; the red confirm button carries the destructive signal. The title is bold at body size with a compact line height; the consequence text is in the small secondary style, tight under the title, with a full spacing step above the actions. The card spans the composer's full width, slightly wider than the conversation's reading column, while its text stays aligned to that column, so the two read as parts of the same fixture. Confirm is the design system's solid Button in the theme's error tokens, as in the irreversible-action AlertDialog. "Always allow" relaxes a destructive gate, so it reads as destructive too: an outline button in the error tokens. "No, stop" is a neutral minimal button; all are compact. The card itself shows no focus ring: the focus treatment belongs to the buttons as the user tabs to them.

intent-proposal-2: Content edits that overwrite a lot, such as replacing a page's whole content, may also need approval (an open question from STU-2601).
