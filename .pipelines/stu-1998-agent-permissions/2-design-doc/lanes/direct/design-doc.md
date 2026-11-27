# Design Doc: Approval before destructive agent actions

## Overview

Studio Code runs every tool the moment the model calls it. The only check before a tool runs is the runtime's safety check, which refuses oversized payloads and writes to WordPress core, and the confirmations that exist are instructions to the model. Several tools delete or overwrite the user's work: deleting a site or a preview site, pushing, pulling, importing a backup, destructive WP-CLI commands, and destructive WordPress.com requests.

The change puts one gate in the agent runtime's tool wrapper, where every tool call of a Studio Code conversation passes and where the safety check already runs. A classifier says, from the tool's name and its arguments alone, whether a call is gated. For a gated call whose tool the user has not set to "Always allow" (site deletion is never), the gate describes the request once (its question, consequences, answers, and the row it leaves), records it in the session, and hands it to the turn's approval channel, which whoever runs the turn supplies. The terminal shows a select prompt. The CLI that the Desktop app or a Studio server forks relays it as an event, and the conversation UI shows it as a card. The eval harness answers it from the case's script. With no channel, the call is blocked. The gate records the decision and either runs the tool or returns an ordinary "Not run" result that the agent handles conversationally. "Always allow" is one list in `config.json`, read at every gated call and shared by requests, Settings, and `/permissions`. The skills stop using `eval` for routine build steps, so `eval` can ask without exception.

## Architecture

### Flow of a gated call

1. The model calls a tool. pi validates the arguments and calls the runtime's tool definition (`packages/agent/node/runtime/index.ts`), whose wrapper runs the existing safety check and then the gate.
2. The gate classifies the call (design-doc-decision-2). A call that is not gated, or whose tool is set to "Always allow" (read from `config.json` at that moment), runs as today.
3. Otherwise the gate builds the request (design-doc-decision-3), appends it to the session as an entry, and calls the turn's approval channel (design-doc-decision-4). With no channel, the call returns a "blocked, no one to approve" result and nothing is recorded.
4. Each surface presents its pending requests one at a time, oldest first (design-doc-decision-5):
   - Terminal: `AiChatUI` shows a select prompt.
   - Desktop app, `studio ui`, Studio Cloud: the forked CLI's JSON adapter emits `approval.requested`. The shared run manager records it as pending and forwards it through the existing agent-event channel (IPC or SSE). The UI's run store adds it, the transcript shows the card in place of the call's row, the composer locks, and the needs-an-answer signals fire. The user's decision goes through the connector, then the Desktop IPC handler or the `apps/local` route, the run manager, and an `approval` IPC message to the child. There the JSON adapter resolves the channel's ask.
   - Eval harness: answers from the case's scripted answers.
5. The gate settles the request: it appends the decision entry and tells the channel (`approval.settled` on the wire). It then runs the tool (approve, always) or returns a declined result (deny). On "Always allow", it first stores the tool in the list and settles the other pending requests of that tool in the turn as approved.
6. Stopping the turn (Stop, Ctrl+C, closing the Desktop window) aborts the turn's signal. The gate settles every pending request as denied. A process killed before a decision leaves a request with no decision, which every surface shows as expired (design-doc-decision-6).

`studio mcp` calls a tool's raw handler and never reaches the runtime's wrapper, so external agent apps are not gated (spec-exclusion-2).

### Components

New:

- **Approval classifier**, in `@studio/agent/node`: says whether a call is gated, from the tool's name and its validated arguments, and whether "Always allow" is offered.
- **Request describer**, in `@studio/agent/node`: builds a request's translated copy from the call and local Studio data.
- **Gate**, in `@studio/agent/node`, used by the runtime's tool wrapper. It holds the turn's pending requests, records requests and decisions in the session, applies the "Always allow" cascade, and settles on abort.
- **Always-allow store**, in `@studio/agent/node`, beside global instructions: reads and writes the list in `config.json`.
- **Approval protocol**, in `@studio/agent/protocol` (browser-safe): request and decision types, session entry types, JSON event types, and the list of configurable tools with their labels.
- **Approval card**, in `apps/ui`'s conversation.
- **Permissions section**, in `apps/ui` settings.
- **`/permissions`**, in the terminal's slash commands.
- **Block-type list subcommand**, among the WP-CLI commands Studio's mu-plugin already registers (`packages/common/lib/mu-plugins.ts`).

Modified:

- Runtime turn config: it takes the approval channel.
- CLI `runCommand`: supplies the channel per mode.
- JSON adapter: relays requests and decisions over IPC.
- `AiChatUI`: shows prompts and lines, and withholds rows. Session replay changes to match.
- Shared run manager: tracks pending requests and forwards decisions.
- Desktop: run manager binding, IPC handlers, and preload.
- `apps/local`: the run-decision route and the always-allow routes.
- `apps/ui`:
  - Connectors: `ipc`, `local`, and the in-memory test connector.
  - Connector capability.
  - Run store and provider.
  - Transcript items.
  - Conversation.
  - Composer: gains a locked state.
  - Needs-input predicate.
  - Settings sections.
- Agent tool descriptions: `site_delete`, `preview_delete`, `site_push`, `site_pull`, `site_import`, `wp_cli`, `wpcom_request`, `validate_blocks`.
- Skills: `block-content`, `plugin-recommendations`, `edit-manage-site`, `edit-manage-remote-site`, `taxonomist`.
- Eval harness, eval runner, promptfoo cases, outcome checks.

Untouched but relevant:

- The runtime's existing safety check (`tool-safety.ts`): its "Not run:" refusal marker is shared.
- `onAskUser` and agent questions: unchanged. Requests are a separate path.
- `studio mcp` (`resolveExternalTools`): ungated.
- `generate_images`: runs its own WP-CLI `eval` through the host rather than through the `wp_cli` tool, so it is not gated (spec-exclusion-7).
- `getToolDisplayName`: tool rows keep their labels.

### Contracts the change widens or narrows

- **`site_delete`'s `deleteFiles`** defaults to keeping the files. Its consumers are Studio Code's agent and agents calling through `studio mcp`. Both now keep files unless they pass `true`.
- **`wp_cli`, `wpcom_request`, and the five site tools** may answer a call with a non-error "Not run:" result instead of running it. Consumers of that result:
  - The model.
  - The eval outcome checks, which already treat a "Not run:" result as not run (`scripts/eval/outcome.mjs:289-293`).
  - Turn stats: they count `isError` results as failures, and these are not errors.
  - The `taxonomist` skill: its `eval` and `eval-file` steps now ask (the spec's "Considered and not required" accepts this).
- **The runtime turn config** gains an optional approval channel. Its only suppliers are the CLI's `runCommand` and the eval harness. Without it, gated calls that would ask are blocked.
- **The `JsonEvent` union** gains `approval.requested` and `approval.settled`. Only a forked CLI emits them: a CLI run from a shell has no channel, so NDJSON readers in a shell never see them. Other consumers:
  - The run manager tracks them.
  - The UI provider handles them.
  - The Desktop app and `apps/local` pass them through unchanged.
- **The child's IPC messages** gain `approval`, read by the JSON adapter.
- **`ActiveAgentRun`** gains optional `pendingApprovals`, read by the UI's hydration as optional, as the `local` connector requires for older servers.
- **Session entries** gain `studio.approval_request` and `studio.approval_decision`. Readers:
  - The transcript items.
  - Terminal replay.
  - Older builds ignore unknown `studio.*` entries and show the tool row with its "Not run" result.
- **The needs-input predicate** (`hasUnansweredQuestion`, `apps/ui/src/data/agent-runs/store.ts:165`) widens to a pending request too. Its consumers are the chat row and site row badges and chat actions.
- **The `Connector` interface** gains three operations:
  - Decide a run's request.
  - Read the always-allowed tools.
  - Set one tool.

  It also gains a capability. Implemented by `ipc`, `local`, and the in-memory test connector.

## Decisions

design-doc-decision-1: The gate is a check in the runtime's tool wrapper, and a gated call that doesn't run returns an ordinary "Not run" result

**Serves:** spec-requirement-1, spec-requirement-2, spec-requirement-3, spec-requirement-6, spec-requirement-13, spec-requirement-14, spec-acceptance-criterion-1, spec-acceptance-criterion-2, spec-acceptance-criterion-15, spec-acceptance-criterion-17, spec-acceptance-criterion-18

**Decision:**
- **Where:** every tool call of a Studio Code turn passes through the runtime's per-turn tool wrapper. The gate is a check there, after the existing safety check.
- **What runs:** a gated call runs only after an approve or always decision, or when its tool is in the always-allow list, which never applies to site deletion. No argument the model passes is read as permission.
- **What a call that doesn't run returns:** a normal tool result, not an error, which never runs the tool. Its text begins with the "Not run:" marker the safety check's refusals use and says one of two things:
  - **Declined:** the user declined the action. Do not call it again; acknowledge the decision and ask what to do instead.
  - **Blocked:** the action needs the user's approval and no one is there to give it. Tell the user what you wanted to do.
- **What the gate doesn't see:** `studio mcp` calls go to the tool's raw handler and never reach the wrapper.

**Alternatives:**
- **pi's `beforeToolCall` hook, or a `tool_call` extension as in PR #3975:** a block becomes an error result, while a denial must reach the agent as a decision. The runtime also loads no extensions.
- **A check in each gated tool's handler:** the handler also serves `studio mcp`'s raw calls, so external agents would be blocked, contrary to spec-exclusion-2. The check would also repeat in seven tools.
- **A check in the host's site operations:** the host belongs to the app, so the agent package couldn't own the policy. The host also never sees the `wp_cli` and `wpcom_request` arguments the classification needs.

**Trade-offs:**
- Anything that runs Studio's tools outside a conversation turn is ungated, by design: `studio mcp`, and the host-level WP-CLI calls of `generate_images`.
- The instruction not to retry rides in the result text, so a model that retries is asked again (spec-requirement-14 allows this).

**Claims:**
- observed: read `packages/agent/node/runtime/index.ts:529-557` (the wrapper runs `assertToolCallAllowed`, then the tool) and `:392` (`noExtensions: true`).
- observed: read `packages/agent/node/tool-safety.ts:151,157-169` (refusals say "Not run:" and are thrown).
- observed: read `node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js:499-523` (a `beforeToolCall` block returns `createErrorToolResult`, `isError: true`).
- observed: read `packages/agent/node/tools/define-tool.ts:169-195` and `packages/agent/node/tools/index.ts:184-221` (`studio mcp` dispatches `rawHandler`).
- observed: read `packages/agent/node/tools/generate-images.ts:54-64` (its `eval` goes through `host.sites.wpCli`).
- observed: the spec's probe ran `site_delete`, `wp_cli post delete 2 --force`, `eval`, and `search-replace` unasked (`.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`).

design-doc-decision-2: Classification is a pure function of the tool's name and the arguments it will execute

**Serves:** spec-requirement-2, spec-requirement-3, spec-requirement-4, spec-requirement-6, spec-requirement-7, spec-requirement-29, spec-acceptance-criterion-3, spec-acceptance-criterion-4, spec-acceptance-criterion-6, spec-acceptance-criterion-7, spec-acceptance-criterion-36

**Decision:** The classifier gives one of three answers for a call: not gated; gated with "Always allow" offered; gated without it.

- **`site_delete`:** gated, and "Always allow" is never offered.
- **`preview_delete`, `site_push`, `site_pull`, `site_import`:** gated, with "Always allow" offered.
- **`wp_cli`:** classified on the argument list the tool itself will hand to WP-CLI, through the tool's own command splitting, so quoting can't hide a flag from the classifier. The routine set is an allow-list, and only these commands run without a request:
  - the `list` or `get` subcommand of a command group (`list` and `get` count only as the subcommand, never as an argument);
  - the building commands spec-requirement-4 names;
  - `post delete` without `--force`.

  Everything else is gated with "Always allow" offered, among it:
  - `eval`, `eval-file`, `shell`, and any command carrying `--exec` or `--require`, whatever the command;
  - `db reset`, and `search-replace` in every form;
  - `post delete --force`;
  - any command the classifier doesn't recognize.
- **`wpcom_request`:** the target path is normalized across the tool's path forms: site-relative, `!`-absolute through `/sites/{site}`, any API namespace, a trailing slash, an inline query. The call is gated, with "Always allow" offered, when it is:
  - any `DELETE`;
  - a `POST` or `PUT` that installs a plugin (`/plugins/{slug}/install` in v1.1, `/plugins` in `wp/v2`);
  - one that removes a plugin (`/plugins/{slug}/delete`);
  - one that activates or deactivates a plugin (`/plugins/{slug}` setting `active` in v1.1, `/plugins/{plugin}` setting `status` in `wp/v2`);
  - one that switches the theme (`/themes/mine` setting `theme`).

  A body the classifier can't read, because it comes from a body file, counts as setting those fields. Every other request runs, in live and local chats alike.
- **Every other tool:** not gated.

**Alternatives:**
- **PR #3975's deny-list of destructive patterns, allowing everything else:** an unknown command would run, contrary to spec-requirement-3, which errs toward asking.
- **Classifying the raw command string:** it can disagree with the tool's own splitting about which tokens are flags.
- **Gating every `POST`/`PUT` under `/plugins`:** it would ask for plugin updates and auto-update toggles, which spec-requirement-6 says run without asking.

**Trade-offs:**
- A WP-CLI command that a future skill starts to use asks until it joins the routine set. The intent wants it that way.
- The `taxonomist` skill's `eval` steps ask.

**Claims:**
- observed: read `packages/agent/node/tools/wp-cli.ts:121-130,161`: the tool splits the command itself before running it.
- observed: read `packages/agent/node/tools/wpcom-request.ts:177-247`: methods, `!` paths, namespaces, and body files.
- observed: `wp cli cmd-dump` lists 66 commands ending in `list` or `get`, all reads (`.pipelines/stu-1998-agent-permissions/2-design-doc/lanes/direct/design-doc/build-steps-without-eval.md`).
- observed: the skills' WP-CLI commands are those spec-requirement-4 lists (reused from the spec's grep; the skills are unchanged at `41b5483cd`).

design-doc-decision-3: The CLI process describes each request once, and every surface shows the same words

**Serves:** spec-requirement-8, spec-requirement-16, spec-requirement-18, spec-requirement-24, spec-requirement-25, spec-acceptance-criterion-9, spec-acceptance-criterion-21, spec-acceptance-criterion-23, spec-acceptance-criterion-24, spec-acceptance-criterion-25, spec-acceptance-criterion-32

**Decision:** The describer builds the request for each gated call that asks.

- **What a request carries** (schema under Interfaces):
  - a unique id and the tool call's id;
  - the tool's name;
  - the question;
  - one or two consequence sentences;
  - whether "Always allow" is offered;
  - the approved and denied row phrasing.
- **Translation:** the copy is translated where it is built, in the CLI process, which runs in the user's locale. The card, the terminal prompt, its replay, and the rows show the recorded words without computing them again.
- **Data it reads, all local:**
  - The site's record, for its name.
  - The site's preview sites as Studio stores them for the signed-in user. They are counted only when signed in, because only then does deleting the site delete them.
  - The site's stored remote-site connections, for the name, provider, and environment of a push or pull target.
  - The chat's active site or the stored connections, for the name of a WordPress.com site ID.

  Only a WordPress.com push, pull, or request target that Studio has no record of is looked up in the account's site list.
- **Failures:** a lookup that fails falls back to naming what the call named. It never prevents the request.
- **WP-CLI copy:** requests never show command syntax. Known destructive commands get concrete questions. For `eval`, `eval-file`, `shell`, `--exec`, `--require`, and unrecognized commands, the question names the site and the consequences say Studio can't tell what the command will change.
- **Push and pull rows** name the target's provider.
- **No raw arguments:** a request carries none.

**Alternatives:**
- **Each surface builds its copy from the tool name and arguments, as tool rows do:** two copies of the wording, which spec-requirement-16 needs to match, and lookups (site records, preview sites) that the browser can't make.
- **Filling the target in from the provider account, as `host.sync.connectedSites` does:** a network round trip for every push or pull request, while the stored connection already holds the name and environment.

**Trade-offs:** A session recorded in one language keeps its request copy when read in another, as agent questions do.

**Claims:**
- observed: read `apps/cli/ai/host.ts:54-72`: connections come from the account when filled in, as stored otherwise.
- observed: read `apps/cli/ai/host.ts:185-193`: the preview list is read from the config and throws when signed out.
- observed: read `scripts/eval/promptfoo.config.yaml:217-227`: stored WordPress.com connections carry `isStaging` and `environmentType`.
- observed: read `apps/cli/commands/site/delete.ts:414-417` (the spec's observation): previews go with the site when signed in.
- observed: read `packages/agent/node/tools/push-site.ts:8`: push targets other providers too.
- assumed: the copy reads as the intent's examples do; confirmed by the describer test and the Desktop and terminal end-to-end flow.

design-doc-decision-4: One approval channel per turn, supplied by whoever runs it; none means no one can approve

**Serves:** spec-requirement-1, spec-requirement-13, spec-requirement-14, spec-requirement-16, spec-requirement-17, spec-acceptance-criterion-15, spec-acceptance-criterion-16, spec-acceptance-criterion-18

**Decision:** The turn config gains an optional approval channel beside `onAskUser`, with two operations:

- **`ask(request, signal)`** resolves with the user's decision: approve, always, or deny. The gate aborts the signal when it no longer needs the answer: the turn was stopped, or "Always allow" settled the request. A rejected ask counts as deny.
- **`settled(request, decision)`** is told every request's final decision, however it was reached.

Without a channel, a gated call that would ask is blocked, and nothing is recorded. Suppliers:

| Runner | Channel |
| --- | --- |
| Terminal `studio code` | `AiChatUI` |
| CLI forked by the Desktop app or a Studio server (`--json` with an IPC parent) | The JSON adapter relays it (design-doc-decision-7) |
| `studio code --json` from a shell | None: blocked |
| Eval harness | Only when the case scripts answers (design-doc-decision-13) |

**Alternatives:**
- **Reusing `onAskUser`, with one fixed-option question per request:**
  - its answers are stored as user prompts and keyed by question text;
  - the question UI offers Skip, Back, and typed answers;
  - stopping answers it as skipped.

  All of these are contrary to spec-requirement-17.
- **A host capability instead of a turn callback:** the channel belongs to the run (the parent IPC, the eval script), as `onAskUser` does, while the host is shared by the process.
- **Pausing headless runs as questions do, and resuming them with `--permission-response`:** no caller passes the flag, and spec-requirement-13 asks for a blocked result.

**Trade-offs:** A headless run never waits for approval. A script that needs a gated action sets "Always allow" for its tool first. Site deletion can't run headless.

**Claims:**
- observed: read `packages/agent/node/runtime/index.ts:173-184` and `packages/agent/node/tools/index.ts:141-167`: `onAskUser` is per turn, and its tool exists only with it.
- observed: read `apps/cli/ai/output-adapter.ts:168-212`: a forked run waits for the parent's answer over IPC; a shell run emits `turn.completed paused` and halts.
- observed: read `apps/cli/commands/ai/index.ts:954-986` (the spec's grep): nothing passes `--permission-response`.
- observed: read `apps/cli/ai/eval-harnesses/studio.ts:183-198`: the harness answers questions only when the case scripts answers.

design-doc-decision-5: Every gated call of a turn asks at once, surfaces present the oldest first, and "Always allow" settles the rest of its tool

**Serves:** spec-requirement-7, spec-requirement-15, spec-requirement-19, spec-acceptance-criterion-19, spec-acceptance-criterion-20, spec-acceptance-criterion-26

**Decision:**
- **Asking:** pi runs a message's tool calls in parallel, so each gated call reaches the gate and asks on its own, immediately.
- **Answers:** each request is answered on its own and applies only to its call.
- **Presenting:** every surface presents one request at a time, oldest first. The UI shows the oldest pending request as the card. The terminal queues its prompts.
- **"Always allow":** the gate stores the tool, then settles every other request of that tool still pending in the turn as approved and aborts their asks. Site deletion requests always wait for their own answers.
- **Stopping:** stopping the turn settles every pending request as denied.
- **Outcomes:** a surface learns every outcome from `settled`, and never infers one.

**Alternatives:**
- **The gate asks one call at a time:** the queued calls have no request yet, so their rows show as running beside the card, such as "Delete site B" above an unanswered "Delete site A?". Intent-constraint-11 forbids exactly that reading.
- **One batch request for a message's gated calls:** spec-requirement-15 wants a request and an answer per call.
- **Surfaces apply the "Always allow" cascade themselves:** the rule would live in the UI and the terminal, and could disagree with the gate.
- **Marking gated tools as sequential:** rows are still drawn from the message before the tools run, and unrelated calls would wait.

**Trade-offs:**
- Requests of different tools pending at once each wait for their own answer.
- The cascade reaches only the turn that chose "Always allow". A request already pending in another chat keeps waiting.

**Claims:**
- observed: read `node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js:372-447`: calls run in parallel unless a tool or the config says sequential, and every call's execution starts before any finishes. The spec grepped `packages/agent/node`: no Studio tool sets either.
- observed: read `apps/ui/src/features/chats/session-view/conversation/transcript-items.ts:248-261` and `apps/cli/ai/ui.ts:1902-1907`: rows are drawn from the model's message.

design-doc-decision-6: The runtime records requests and decisions in the session, and both conversation surfaces derive the rows from them

**Serves:** spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-requirement-24, spec-requirement-26, spec-requirement-27, spec-acceptance-criterion-22, spec-acceptance-criterion-31, spec-acceptance-criterion-33, spec-acceptance-criterion-34

**Decision:** The gate writes two session entries, through the session the turn already holds:

- a request entry, before it asks;
- a decision entry (approve, always, or deny), when it settles.

Nothing is written as a user message. One rendering rule holds for the conversation UI and the terminal, live and replayed. A tool call with a request entry shows no tool row unless its decision approved it:

| State | Shown |
| --- | --- |
| Approved | The approved row, then the call's ordinary tool row and result |
| Denied | The denied row only: no tool row, no output |
| No decision, while the run that asked still waits on it | The card, or the prompt |
| No decision, otherwise | "Permission request expired", never answerable |

A blocked call has no entries, and shows as an ordinary tool row with its "Not run" result.

**Alternatives:**
- **Persisting from the CLI layer, as agent questions are:** three runners would each need it (terminal, forked CLI, eval harness). The runtime holds the session for all three.
- **Writing an explicit "expired" entry:** the crashed process can't write it, so the next process to open the session would have to. The conversation UI reads sessions without writing them, and a missing decision already says the same, for crashes and forced kills alike.
- **Deriving rows from the tool result:** a denied call's result exists only once the tool returns. The request must show while it is pending and after a crash.

**Trade-offs:**
- Whether an undecided request is pending or expired depends on the live run's pending list.
- A surface that opens a session whose run is alive in another app, such as a terminal resume, shows a waiting request as expired there.

**Claims:**
- observed: read `node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js:795-814,913-923`: a custom entry is written to disk as it is appended, once the session has a conversation.
- observed: read `apps/cli/commands/ai/index.ts:564-597`: questions and their answers are written by the CLI, the answers as `studio.user_prompt`.
- observed: read `apps/cli/ai/sessions/replay.ts:12-101` and `apps/cli/ai/ui.ts:1672-1697`: replay walks the entries, and draws a row for any tool result it has no call for.

design-doc-decision-7: Requests and decisions travel as their own events and messages, and the run manager keeps the pending ones

**Serves:** spec-requirement-1, spec-requirement-16, spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-acceptance-criterion-1, spec-acceptance-criterion-27

**Decision:**
- **On the wire:** the forked CLI emits `approval.requested` and `approval.settled` JSON events. The parent answers with an `approval` IPC message carrying the request's id and the decision.
- **Run manager:** it tracks each run's pending requests from these events: it adds them on `approval.requested` and removes them on `approval.settled`. It lists them with the active run for hydration, and forwards decisions to the child. A decision for an unknown or settled id is ignored.
- **Hosts:** the Desktop main process (IPC handler and preload) and `apps/local` (an HTTP route) expose "decide a run's request" as thin wrappers, and both connectors call them. The events reach the UI through the existing agent-event channels, untouched.

**Alternatives:** Reusing `question.asked` and the `answer` message:
- answers are keyed by question text, so two identical requests would collide;
- any answer clears all of a run's pending questions;
- intent-constraint-9 asks for a distinct event.

**Trade-offs:** Studio Cloud machines on an older Studio never emit these events, so the UI never sends them a decision (spec-exclusion-9).

**Claims:**
- observed: read `packages/agent/node/run-manager.ts:138-152,297-351`: pending questions are tracked from events and cleared by any answer.
- observed: read `apps/cli/ai/output-adapter.ts:56-80`: the child listens for the parent's messages.
- observed: read `apps/ui/src/data/agent-runs/provider.tsx:116-171`: active runs are hydrated on load and on reconnect.
- observed: read `apps/local/src/index.ts:2797-2811`, `apps/studio/src/ipc-handlers.ts:443-449`, and `apps/studio/src/preload.ts:200-211`: the run routes and handlers.

design-doc-decision-8: The conversation UI shows a card in the transcript, locks the composer, and reuses the needs-an-answer signals

**Serves:** spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-requirement-21, spec-requirement-23, spec-requirement-24, spec-requirement-25, spec-requirement-26, spec-acceptance-criterion-17, spec-acceptance-criterion-18, spec-acceptance-criterion-19, spec-acceptance-criterion-22, spec-acceptance-criterion-26, spec-acceptance-criterion-27, spec-acceptance-criterion-28, spec-acceptance-criterion-30, spec-acceptance-criterion-31, spec-acceptance-criterion-32, spec-acceptance-criterion-33

**Decision:**
- **Run store:** it keeps each session's pending requests, from events and hydration. It clears them when the turn completes, when the user stops it, and when the run ends.
- **Waiting signals:** while any request is pending, the session counts as needing the user. The chat row and site row badges and the chat actions read the same predicate they read for questions. The turn's activity line reads "Waiting" and collapses, as it does for questions.
- **Transcript:** the approval item sits at the gated call's position (design-doc-decision-6). It is a persistent item, so it stays visible while the activity is collapsed.
- **The card:**
  - It is shown for the oldest pending request only, and offers only its fixed answers.
  - When it appears, it scrolls into view and takes focus as a whole, labelled by its question and described by its consequences. No answer has focus.
  - Tab moves through the answers, Escape answers "No, stop", and after an answer, focus returns to the composer.
  - It is not modal.
  - It is styled with `@studio/ds` buttons in the theme's error tokens (solid, then outline) and a neutral minimal button, on a neutral surface, in both color schemes (spec-requirement-23).
- **Answering:** an answer hides the card at once and sends the decision through the connector. The decision row appears when `approval.settled` arrives, or on the next fetch.
- **Composer:** it gains a locked state, held while any request is pending: no typing or sending, so nothing is queued, and Stop stays.
- **"Always allow"** makes the Settings data refresh.

**Alternatives:**
- **Reusing the question batch:** it offers Back, Skip, and typed answers, focuses an option, and takes answers from the composer, contrary to spec-requirement-17 and spec-requirement-21.
- **An `AlertDialog`:** intent-constraint-12 says the card is not a modal.
- **A composer that queues messages while a request waits, as it does during questions:** spec-requirement-19 locks the composer.

**Trade-offs:** While a request waits, the user can't stage the next message.

**Claims:**
- observed: read `apps/ui/src/features/chats/session-view/conversation/agent-question/agent-question.tsx:189-206`.
- observed: read `apps/ui/src/features/composer/composer.tsx:407-428,516-528,572-633`.
- observed: read `apps/ui/src/data/agent-runs/use-agent-run.ts:143-179` and `apps/ui/src/data/agent-runs/store.ts:165-169`.
- observed: read `apps/ui/src/features/sidebar/site-list/chat-row.tsx:73,113-122` and `site-section.tsx:77,156-165`.
- observed: read `apps/ui/src/features/chats/session-view/conversation/trace/index.tsx:119-125,159-212` and `conversation/index.tsx:188-216`: persistent items, and the collapse while waiting.

design-doc-decision-9: The terminal shows one select prompt at a time, leaves lines for decisions, and replays them

**Serves:** spec-requirement-14, spec-requirement-15, spec-requirement-16, spec-requirement-19, spec-requirement-22, spec-requirement-27, spec-acceptance-criterion-19, spec-acceptance-criterion-21, spec-acceptance-criterion-29, spec-acceptance-criterion-33, spec-acceptance-criterion-34

**Decision:** `AiChatUI` is the terminal's approval channel.

- **A request** withholds its call's row and shows a select prompt: the question, the consequences, and the fixed answers.
- **Keys:** the prompt opens with no answer chosen, so Enter does nothing until the user moves to one. Escape answers "No, stop". Ctrl+C stops the turn, which denies.
- **Queueing:** requests queue and show one at a time. One whose ask is aborted before it shows is skipped.
- **On settling:** a line with the row's phrasing stays where the prompt was. An approved call's row then shows, with its result. A denied call's result is never drawn.
- **Replay** draws the same lines from the entries, and "Permission request expired" for a request with no decision.

**Alternatives:** Reusing the question picker:
- it opens on its first option, so Enter would approve;
- it adds "Other (type my own)";
- its answers are stored as user prompts.

**Trade-offs:** The terminal's editor is hidden while a prompt shows, as it is for questions.

**Claims:**
- observed: read `apps/cli/ai/ui.ts:1748-1800` (the question picker) and `node_modules/@earendil-works/pi-tui/dist/components/select-list.js:12` (a select list starts on its first item).
- observed: read `apps/cli/ai/ui.ts:1902-1907,1918-1946`: rows are created at `message_end` and filled at `tool_execution_end`.

design-doc-decision-10: "Always allow" is one stored list, read at every gated call and managed by the gate, Settings, and `/permissions`

**Serves:** spec-requirement-7, spec-requirement-9, spec-requirement-10, spec-requirement-11, spec-requirement-12, spec-acceptance-criterion-8, spec-acceptance-criterion-10, spec-acceptance-criterion-11, spec-acceptance-criterion-12, spec-acceptance-criterion-13, spec-acceptance-criterion-14, spec-acceptance-criterion-16

**Decision:**
- **Storage:** an optional field of `config.json`'s `preferences` section lists the tools set to "Always allow". Being optional, it needs no `CONFIG_VERSION` bump. It is read and written only through the store module, with `readConfig` and `updateConfig`.
- **Gate:** it reads the list at every gated call that would ask, so a change applies from the next gated action, in running chats and headless runs alike. It adds the tool when the user answers "Always allow". `site_delete` and unknown names are ignored on read and never written.
- **The configurable tools** are one browser-safe list with their labels, read by Settings, `/permissions`, and the gate: deleting preview sites, pushing, pulling, importing backups, destructive WP-CLI commands, and destructive changes to live WordPress.com sites.
- **Settings:** a Permissions section among the Studio settings, laid out as `assets/settings-permissions.png`, plus the live WordPress.com row.
  - Its text says risky agent actions ask for approval, and that deleting a site always asks and can't be changed there.
  - One row per tool offers Ask and Always allow.
  - It reads through the connector when shown, and writes through it.
- **Hosts:** Desktop IPC handlers and `apps/local` routes are thin wrappers around the store module. Both connectors and the in-memory test connector implement reading and setting.
- **Studio Cloud:** a connector capability says whether the host supports the setting. It is on in the Desktop app and `studio ui`. On Studio Cloud it comes from the server's version, on from the first release that ships this change, as user skills are gated. Settings hides the section without it.
- **`/permissions`** in the terminal lists the tools with their setting, says deleting a site always asks, and switches a tool between Ask and Always allow with select prompts.

**Alternatives:**
- **In-memory session grants, as in PR #3975:** the terminal's process outlives its turns, so setting a tool back to Ask would not reach its running chat (spec-requirement-10).
- **A field of `UserPreferences`, fanned out by `@studio/common`'s user preferences:** those are app preferences. The gated tools belong to the agent package, as the global instructions switch does.
- **A per-tool record of ask and allow values:** there is only one non-default value and no deny setting (spec-exclusion-5), so a list holds exactly what is needed.

**Trade-offs:** Every gated call that would ask costs one read of `config.json`.

**Claims:**
- observed: read `packages/agent/node/global-instructions.ts:9-17`, `apps/local/src/index.ts:783-800`, and `apps/studio/src/ipc-handlers.ts:542-550`: the precedent.
- observed: read `packages/common/lib/config/schema.ts:63-72` and `packages/common/lib/config/README.md`: "Adding an optional field therefore needs nothing more".
- observed: read `apps/ui/src/data/settings-sections.ts:600-633`: sections are filtered by capability.
- observed: read `apps/ui/src/data/core/connectors/local/index.ts:241-253` and `apps/ui/src/data/core/connectors/local/server-version.ts:25-31`: user skills are gated on the server's version.

design-doc-decision-11: Site deletion keeps files unless the user asked otherwise, and the agent stops asking its own confirmation

**Serves:** spec-requirement-8, spec-requirement-28, spec-acceptance-criterion-9, spec-acceptance-criterion-35

**Decision:**
- **`site_delete`:** `deleteFiles` defaults to keeping the files, and the description says to pass `true` only when the user asked for them to go to the trash. The request says which will happen.
- **Gated tools' descriptions** say Studio asks the user to approve the call before it runs, so the agent doesn't confirm it first.
- **The yes/no confirmation instructions go:**
  - `site_push` loses its confirmation of a single connected site with "Yes" and "No". It keeps asking which site when there are several, and asking for a URL or ID when there are none.
  - `site_pull` loses its "never call it without explicit user confirmation".
  - `edit-manage-remote-site` loses its "always confirm destructive operations".
  - `edit-manage-site` loses its pointer to how push confirms.
  - `taxonomist` loses its confirmation after the preview. Its plan approval stays.
- **System prompt:** unchanged.

**Alternatives:**
- **A Permissions section in the system prompt, as in PR #3975:** `AGENTS.md` puts facts about one tool in its description, and a prompt change needs the whole eval suite. The declined result already tells the agent what to do, at the moment it needs it.
- **Keeping the default that trashes files, and having the request say so:** spec-requirement-8 wants files kept unless the user asked.

**Trade-offs:** The new default also reaches external agents through `studio mcp`. Their site deletions keep the files unless they pass `true`.

**Claims:**
- observed: read `packages/agent/node/tools/delete-site.ts:10-14,21`, `push-site.ts:11-14`, and `pull-site.ts:13`.
- observed: read `packages/agent/node/skills/edit-manage-remote-site/SKILL.md:117`, `edit-manage-site/SKILL.md:27`, and `taxonomist/SKILL.md:195-202,233`.
- assumed: spec-assumption-2, spec-assumption-4, design-doc-assumption-2.

design-doc-decision-12: Routine build steps stop using `eval`

**Serves:** spec-requirement-3, spec-requirement-5, spec-acceptance-criterion-5

**Decision:**
- **`block-content`** applies a page's validated content with `post update <id> <file>`, the scratch file given relative to the site, instead of `eval`.
- **`edit-manage-site`** reads the Global Styles copy saved in the Site Editor with routine `post list` and `post get` of its post type.
- **`plugin-recommendations`** lists registered block types with a new read-only `list` subcommand, registered by the WP-CLI commands of Studio's mu-plugin. It prints block names, narrowable to one namespace and to the blocks the inserter offers. The classifier's `list` rule covers it.
- **`validate_blocks`'s description** stops pointing at `eval` for applying scratch files.

**Alternatives:**
- **The classifier recognizes the skills' `eval` snippets:** the model writes the PHP itself, with varying names, quotes, and filters; the block-type snippet already exists in three variants. The classifier would carry a copy of the skill text, and every variation would ask in the middle of a build.
- **Analyzing the PHP for read-only calls:** a PHP analyzer in the agent, for three steps.
- **Letting the steps ask:** spec-requirement-5 rules it out.

**Trade-offs:** Discovering block types depends on Studio's mu-plugin, which is written before every `wp_cli` call.

**Claims:**
- observed: `post update 4 tmp/page-home.html` through the `wp_cli` tool saved the file's content exactly (`.pipelines/stu-1998-agent-permissions/2-design-doc/lanes/direct/design-doc/build-steps-without-eval.md`).
- observed: in the same probe, `post list --post_type=wp_global_styles` listed the Site Editor copy, while the skill's `eval` returned `[]` for it.
- observed: in the same probe, no WP-CLI command lists block types.
- observed: read `packages/common/lib/mu-plugins.ts:302-354` and `apps/cli/lib/run-wp-cli-command.ts:216`: Studio's WP-CLI commands, and the mu-plugins written before every run.
- observed: read commit `010ab279b`: the `eval` apply worked around PHP-WASM.
- assumed: design-doc-assumption-1.

design-doc-decision-13: The eval harness answers requests from the case's scripted answers and reports them

**Serves:** spec-requirement-5, spec-requirement-13, spec-requirement-28, spec-requirement-30, spec-acceptance-criterion-5, spec-acceptance-criterion-15, spec-acceptance-criterion-35, spec-acceptance-criterion-37

**Decision:**
- **Answers:** in the Studio harness, a case's scripted answers answer questions and requests alike, in the order the agent raises them.
  - A request takes the next label when it is one of its answers.
  - A label that isn't, or no label left, dismisses the request as "No, stop", just as questions are cancelled when the answers run out.
  - A case that scripts no answers gives the turn no channel, so its requests are blocked.
- **Transcript:** it reports each request (tool, question, consequences, answer) for the outcome checks.
- **Claude Code harness:** it still reports `answers` as unsupported.

**Alternatives:**
- **A separate script for approvals:** the answers already order the user's replies, so a second list adds a concept.
- **Blocking a request whose label ran out, the other reading of spec-requirement-13's "eval runs that script no answer for the request":** rejected for consistency with the harness's cancel-when-out rule. Either way the action doesn't run.

**Trade-offs:** A scripted "Always allow" doesn't spare later labels: the harness answers each request as it comes.

**Claims:**
- observed: read `apps/cli/ai/eval-harnesses/studio.ts:183-198,316-324` and `apps/cli/ai/eval-runner.ts:110-117`.
- observed: read `scripts/eval/outcome.mjs:278-305`: the push checks read the questions, the tool results, and the reply.
- observed: read `apps/cli/ai/eval-harnesses/claude-code.ts:152`.

## Interfaces

### Approval request (`@studio/agent/protocol`)

```ts
interface ApprovalRequest {
	id: string;                 // unique per request
	toolCallId: string;         // the call it gates; surfaces show it in that call's place
	toolName: string;
	title: string;              // the question, translated: Delete site “My Fresh Website”?
	consequences: string[];     // one or two sentences, translated
	canAlwaysAllow: boolean;    // false for site_delete
	approvedLabel: string;      // row phrasing, translated: Site deletion approved
	deniedLabel: string;        // Site deletion denied; Push to Spacefast denied
}
type ApprovalDecision = 'approve' | 'always' | 'deny';
```

### Turn config (`@studio/agent/node` runtime)

```ts
approvals?: {
	// The user's decision. `signal` aborts when the gate no longer needs it; a rejection counts as deny.
	ask( request: ApprovalRequest, signal: AbortSignal ): Promise< ApprovalDecision >;
	// Every request's final decision, however it was reached.
	settled( request: ApprovalRequest, decision: ApprovalDecision ): void;
};
```

An `always` decision for a request that doesn't offer it counts as approve. Absent: every gated call that would ask is blocked.

### Session entries

- `studio.approval_request`: data is an `ApprovalRequest`. Appended before the request is asked.
- `studio.approval_decision`: data is `{ id: string; decision: ApprovalDecision }`. Appended when the request settles.

### JSON events (CLI to app) and IPC message (app to CLI)

```ts
| { type: 'approval.requested'; timestamp: string; request: ApprovalRequest }
| { type: 'approval.settled'; timestamp: string; id: string; decision: ApprovalDecision }
// parent → child, beside { type: 'interrupt' } and { type: 'answer' }:
{ type: 'approval'; id: string; decision: ApprovalDecision }
```

`ActiveAgentRun` gains `pendingApprovals?: ApprovalRequest[]`, oldest first.

### Tool results of calls that don't run

A text result with `isError` false, beginning with "Not run:". It says either that the user declined the action, with what to do next, or that no one is there to approve it.

### Host operations

- **Run manager:** decide a run's pending request, by run id, request id, and decision. Unknown or settled ids are ignored.
- **Desktop main and `apps/local`:**
  - Decide a run's request.
  - Read the tools set to "Always allow".
  - Set one configurable tool to Ask or Always allow.

  The same operations are on the `Connector`, with a capability for the setting.
- **Always-allow store:**
  - Read the always-allowed tools: `site_delete` and unknown names are left out.
  - Set one configurable tool.

### Studio WP-CLI command

A read-only `list` subcommand among Studio's mu-plugin commands. It prints the names of the registered block types, one per line. It can be narrowed to one namespace, and to the blocks the inserter offers.

## Dependencies

- `@earendil-works/pi-agent-core`: parallel tool execution, and the abort signal passed to a tool's execution. Both already in use.
- `@studio/common`:
  - `config/store`, for reading and writing the list;
  - stored remote-site connections and preview records, for request copy;
  - Studio's mu-plugin, for the WP-CLI command.
- `@studio/providers`: provider labels and remote-site parsing, for push and pull copy.
- `@wordpress/i18n`: request copy is translated in the CLI process. Nothing is translated at module level.
- `@studio/ds`: `Button` and the theme tokens, for the card and the Settings rows.

No new dependency.

## Failure modes and observability

- **No one to ask** (`studio code --json` from a shell, eval cases without answers): gated calls that would ask return the blocked result, visible in the NDJSON output and the session. The agent explains it in its reply.
- **The channel fails** (IPC to the parent lost, ask rejected): the request is settled as denied and recorded, and the tool doesn't run.
- **The process dies or is killed while a request waits** (second Stop, forced kill after the grace period, crash): no decision is recorded, and every surface that opens the session shows "Permission request expired".
- **The list can't be read** (the `preferences` section doesn't parse): the config store reports it to Sentry and the section reads as empty, so every gated tool asks.
- **"Always allow" can't be stored:** the approved action still runs, because the user approved it. The failure is logged, and the tool keeps asking until a later choice is stored.
- **A lookup for request copy fails:** the request names what the call named and still asks.
- **A decision for a request that has already settled** (two tabs on one chat): ignored, so the first decision wins.
- **A Studio Cloud machine on an older Studio:** no Permissions section, and its agent runs ungated until it updates (spec-exclusion-9).

## Verification

- new test at the classifier's boundary — design-doc-decision-2, spec-requirement-2, spec-requirement-3, spec-requirement-4, spec-requirement-6, spec-requirement-29, spec-acceptance-criterion-3, spec-acceptance-criterion-4, spec-acceptance-criterion-6, spec-acceptance-criterion-7, spec-acceptance-criterion-36 — each kind of `wp_cli` command and `wpcom_request` request the spec names, in each path form, asks or runs as specified, and `site_delete` never offers "Always allow".
- new test at the runtime's tool definitions as pi calls them — design-doc-decision-1, design-doc-decision-4, design-doc-decision-5, design-doc-decision-6, design-doc-decision-10, spec-requirement-1, spec-requirement-2, spec-requirement-7, spec-requirement-9, spec-requirement-13, spec-requirement-14, spec-requirement-15, spec-acceptance-criterion-2, spec-acceptance-criterion-11, spec-acceptance-criterion-16, spec-acceptance-criterion-18, spec-acceptance-criterion-19, spec-acceptance-criterion-20 — a call to each gated tool doesn't reach the tool until approved. Deny returns the declined non-error result. No channel returns the blocked result, with nothing recorded. "Always allow" stores the tool and settles the turn's other pending requests of it, but not site deletions. A stored tool runs without asking in a later turn, and asks again from the next call once removed from the list. Site deletion ignores the list. Stopping denies every pending request. Request and decision entries are recorded.
- new test at the describer's boundary — design-doc-decision-3, spec-requirement-8, spec-requirement-18, spec-requirement-25, spec-acceptance-criterion-23, spec-acceptance-criterion-24, spec-acceptance-criterion-25, spec-acceptance-criterion-32 — the request names the site, the files staying or going, and the count of preview sites when signed in. WP-CLI requests ask concrete questions without command syntax, and say Studio can't tell what `eval` or an unknown command changes. Push and pull requests name the remote site and its environment, and their rows name the provider.
- new test at the shared run manager's boundary — design-doc-decision-7, spec-requirement-20 — pending requests are listed with the active run from `approval.requested` until `approval.settled`, and decisions reach the child.
- new test at the JSON adapter's boundary — design-doc-decision-4, design-doc-decision-7 — forked, a request is emitted, resolves only on a decision for its own id, and its settlement is emitted.
- new test at `AiChatUI`'s boundary — design-doc-decision-9, spec-requirement-22, spec-acceptance-criterion-29 — the prompt opens with no answer chosen. Enter at once doesn't approve, and Escape denies. Requests show one at a time. The call's row is withheld until approval, and the decision line stays.
- new test at session replay's boundary — design-doc-decision-6, design-doc-decision-9, spec-requirement-27, spec-acceptance-criterion-33, spec-acceptance-criterion-34 — replay draws decision lines, "Permission request expired" for an undecided request, and no row for a denied call.
- new test at the slash commands' boundary — design-doc-decision-10, spec-requirement-11, spec-acceptance-criterion-8, spec-acceptance-criterion-13 — `/permissions` lists the configurable tools with their setting, says deleting a site always asks, and a switch is stored in the shared list.
- new test at the transcript items' boundary — design-doc-decision-6, spec-requirement-24, spec-acceptance-criterion-31, spec-acceptance-criterion-33 — calls with requests render as card, approved row followed by the tool row, denied row alone, or expired row. Calls without requests are unchanged.
- new test at the chat session view over the in-memory connector — design-doc-decision-8, spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-requirement-21, spec-acceptance-criterion-17, spec-acceptance-criterion-18, spec-acceptance-criterion-19, spec-acceptance-criterion-22, spec-acceptance-criterion-26, spec-acceptance-criterion-27, spec-acceptance-criterion-28 — the card:
  - replaces the call's row and offers only the fixed answers;
  - takes focus as a whole, with Enter doing nothing, Tab reaching the answers, and Escape denying and returning focus to the composer;
  - sends the decision.

  Around it, the composer is locked with Stop available, one card shows at a time, a hydrated pending request shows its card, and the chat's sidebar row shows the needs-an-answer badge.
- new test at `site_delete`'s handler — design-doc-decision-11, spec-requirement-8, spec-acceptance-criterion-9 — without `deleteFiles`, the site is deleted with its files kept.
- new test at the Settings section's boundary — design-doc-decision-10, spec-requirement-10, spec-requirement-12, spec-acceptance-criterion-8, spec-acceptance-criterion-12, spec-acceptance-criterion-14 — the section lists the six configurable tools with Ask and Always allow, says deleting a site always asks, writes through the connector, and is absent without the capability. The `local` connector turns the capability on only for servers new enough.
- type system — design-doc-decision-7, design-doc-decision-10 — both connectors and the in-memory connector implement the new operations, and the event and entry types are one definition.
- new eval case of a declined site deletion — design-doc-decision-13, spec-requirement-30, spec-acceptance-criterion-17, spec-acceptance-criterion-37, spec-assumption-1, spec-assumption-4, design-doc-assumption-2 — a declined deletion leaves the site in place. Its request was the first thing the user answered, and said the files stay. The agent's reply acknowledges the decision and asks what to do instead.
- new eval case of a declined deletion that asked to trash the files — spec-requirement-8, spec-acceptance-criterion-9, spec-assumption-4 — the request says the files go to the trash.
- new eval case of a deletion with no one to approve it — spec-requirement-13, spec-acceptance-criterion-15, spec-assumption-3 — the site stays, the agent receives the blocked result, and its reply names the deletion it couldn't make.
- existing eval cases "push request asks before pushing" and "push to a Spacefast Space asks before publishing", with their checks extended to the request — design-doc-decision-11, spec-requirement-28, spec-acceptance-criterion-35, spec-assumption-2 — a declined push reaches nothing, its request names the target, and no yes/no question of the agent's precedes it.
- existing eval cases "single-page build leaves a working site in its own theme, built from DESIGN.md", "shop request leaves WooCommerce with products", "slideshow request puts a Jetpack slideshow on the home page", and "background change reaches Global Styles saved in the Site Editor", with a new no-request check — design-doc-decision-12, spec-requirement-5, spec-acceptance-criterion-5, design-doc-assumption-1 — applying page content, discovering WooCommerce and Jetpack blocks, and reading saved Global Styles complete with no request raised or blocked.
- end-to-end flow in the Desktop app, `studio ui`, and the terminal — spec-requirement-1, spec-requirement-16, spec-acceptance-criterion-1, spec-acceptance-criterion-2, spec-acceptance-criterion-10, spec-acceptance-criterion-11, spec-acceptance-criterion-21 — a deletion and a push ask on each surface, with the same words. "Always allow" chosen on one surface applies on the others and in Settings, and setting it back to Ask applies in a running chat.
- inspection of the card in the running app, in light and dark — spec-requirement-23, spec-acceptance-criterion-30 — the surface, the button styles, the width matching the composer, no focus ring on the card, and a ring on the button tabbed to.

## Risks

- **A row can show before its request exists:** while the model is still writing the call, and until the request arrives, the call's row is drawn as for any tool. The request takes local reads only, except for a WordPress.com target Studio has no record of. Consequence: a "Delete site …" row with a spinner can show for a moment before the card replaces it.
- **A question and a request in the same model message:** the conversation UI shows both. In the terminal, both want the one prompt, and their order is not designed. No skill or tool description has the agent ask and act in one message.
- **A session open in two places:** a session opened in another app while its run waits there shows the waiting request as expired (design-doc-decision-6). It is answerable only where the run is.
- **The cascade stays in its turn:** "Always allow" in one chat doesn't settle a request of the same tool already pending in another chat. That request waits for its own answer.
- **External agents:** agents calling through `studio mcp` stay ungated (spec-exclusion-2), and now keep a deleted site's files unless they pass `deleteFiles: true`.
- **The routine set:** WP-CLI commands outside it ask, such as the `taxonomist` skill's several `eval` steps during a reorganization the user started.
- **The reworded build steps:** they assume the agent follows the new commands (design-doc-assumption-1). Where it doesn't, it falls back to `eval`, which asks in the middle of a build: blocked in headless runs, a request in interactive ones.

## Left out

What the guardrails keep out that the work would otherwise have included:

- **A "Permissions" section in the system prompt, as in PR #3975:** it would remind the model of the gate in every turn. Left out by least-machinery and `AGENTS.md`'s split: each gated tool's description and the declined result carry it where it applies.
- **In-memory "Always allow" grants per process, as in PR #3975:** they would spare a config read per gated call. Left out: the stored list is read anyway, and a cache would keep a tool allowed after the user set it back to Ask.
- **An "expired" entry written by the next process to open the session:** it would make expiry explicit in the file. Left out (least-machinery): the conversation UI reads sessions without writing them, and a missing decision already says the same.
- **The raw arguments in the request, as in PR #3975's `params`:** they would let an expert inspect the command. Left out: the intent forbids raw syntax, and no surface reads them (present-need).
- **A classifier for the skills' `eval` snippets, or a PHP analyzer:** it would keep `eval` for build steps. Left out for routine commands that need no special case (least-machinery).
- **Tracks events for request decisions:** they would measure the friction. Left out: no intent item asks for them (present-need).
- **A Desktop Playwright spec for the card:** it would drive the real Electron app. Left out (test-value):
  - the chat spec replaces the run with a recorder (`apps/studio/e2e/chat.test.ts:21-45`), so it would prove only the thin IPC wrapper;
  - the chat session view test over the in-memory connector proves the card;
  - the type system proves the wrapper's signature.
- **Pausing headless runs for approval and resuming them with `--permission-response`:** it would let a script approve. Left out: no caller passes the flag (present-need; the spec's "Considered and not required").

## Open assumptions

spec-assumption-1: After "No, stop", the agent acknowledges the decision, asks what to do instead, and does not call the action again. — assumed: the declined site deletion eval case passing.

spec-assumption-2: Once nothing tells it to confirm first, the agent calls the push to a site's one connected remote site without asking its own yes-or-no question first. — assumed: the push eval cases, answered "No, stop", showing the request as the first thing the user answered.

spec-assumption-3: When an action is blocked because no one can approve it, the agent tells the user what it wanted to do. — assumed: the eval case of a deletion with no one to approve it, whose final reply names the deletion it couldn't make.

spec-assumption-4: The agent asks for a site's files to go to the trash only when the user asked for it. — assumed: the two declined deletion eval cases, whose requests say the files stay, and that they go to the trash, respectively.

design-doc-assumption-1: With the skills reworded, the agent applies page content with `post update <id> <file>`, lists block types with Studio's `list` subcommand, and reads Global Styles with `post list` and `post get`, and builds a site and a shop with no request raised. — assumed: the build eval cases passing their new no-request check.

design-doc-assumption-2: Told by `site_delete`'s description that Studio asks the user, the agent calls it without asking its own yes-or-no question first. — assumed: the declined site deletion eval case, where the request is the first thing the user answers.
