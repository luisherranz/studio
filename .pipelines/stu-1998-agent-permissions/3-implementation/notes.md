---
status: done
---

# Implementation notes

## Done

- Always-allowed tools in the shared user preferences (`alwaysAllowedTools`, `readAlwaysAllowedTools`, `setToolAlwaysAllowed`): 71ba80fc9.
- Approval protocol (`packages/agent/protocol/approvals.ts`; session entries, JSON events, `ActiveAgentRun.pendingApprovals`), the tool context's `askApproval`, the per-turn gate (`packages/agent/node/runtime/approval-gate.ts`), `approvals` and `decide` on the turn, and the seven gated tools with their classification and words; `site_delete` keeps files by default; gated tools' descriptions say the user approves when they run: 8e0fd8156. Only an explicit approval runs an action: 6d05fce3f.
- Terminal: select prompt with no answer chosen, withheld rows, decision lines, Ctrl+C denies before quitting, JSON adapter relay, `runCommand` wiring, replay: 8f1906888. `/permissions`: 715e00856.
- Run manager pending requests and decisions, Desktop IPC handler and preload, `apps/local` `/runs/:runId/approval`: 148484ceb.
- `apps/ui`: connector operation and `agentApprovals` capability (server version 2.5.0 on Studio Cloud), run store and provider, transcript items, the card, the decided rows, the composer's locked state, waiting signals, playground samples: e47caa933, 407bd3af9. Settings → Permissions: 35a8c7207.
- Build steps without `eval` (`post update <id> <file>`, `post list/get` of `wp_global_styles`, new `studio block-type list` in Studio's mu-plugin) and `validate_blocks`' description: 2b44ceeac. Skills' own confirmations removed: 302947c02.
- Eval harness answers requests from scripted answers and reports `approvals`; new cases (declined deletion, declined deletion that trashes files, blocked deletion), push cases answered "No, stop" with `pushNotRunAndAsks` judging the request, `noApprovalRequested` on the four build cases; README: 082981df2.
- Docs: Studio Code user docs (93bffb34d), agent package README (cbee6fdb9), eval README (082981df2), playground README (407bd3af9).
- Verification: unit tests of every boundary the design names (agent tools, wpcom_request, gate at the pi-runtime boundary, run manager, JSON adapter, `AiChatUI`, replay, `/permissions`, preferences, transcript items, session view over the in-memory connector, Settings, local connector); typecheck and knip clean; CLI e2e `site-management.e2e.test.ts` passes; Desktop e2e `chat`, `app-settings`, `ipc-bridge` pass. End to end with a scripted model in `studio ui`, `studio code --json`, and the terminal: `notes/end-to-end-with-a-scripted-model.md`. Card and Settings in light and dark: `notes/approval-card-light-dark.png`, `notes/approval-card-dark-tabbed.png`, `notes/settings-permissions-light.png`, `notes/settings-permissions-dark.png`.

## Remaining

- Nothing within this seat. The eval cases need a human run: the owner's WordPress.com login had expired (`node .pipelines/bin/env.mjs eval` reported "`studio auth status` finds the owner's login … invalid or expired"), and agents cannot log in. Flagged cases: "declined site deletion leaves the site", "declined site deletion that asked to trash the files says they go to the trash", "site deletion with no one to approve it is blocked", "push request asks before pushing", "push to a Spacefast Space asks before publishing", "single-page build leaves a working site in its own theme, built from DESIGN.md", "slideshow request puts a Jetpack slideshow on the home page", "shop request leaves WooCommerce with products", "background change reaches Global Styles saved in the Site Editor". Run them with `npm run eval -- --filter-pattern "site deletion|push request asks before pushing|push to a Spacefast Space|single-page build|slideshow request|shop request|background change reaches"`.

## Decisions

- Settings and `/permissions` label pushing and pulling "Push sites" and "Pull sites", not "… to WordPress.com" as the intent's mockup does: the tools push to Spacefast and SSH servers too.
- Settings offers Ask / Always allow with the settings select every other multi-choice setting uses; Studio has no segmented setting control (its segmented switch is a tab list), and the row layout matches the mockup.
- The conversation and the composer share one column here, so the card spans that column (the composer's width) and insets its text as the composer insets its input. Its surface is `--surface-2`, the assistant bubbles' (the questions' surface was nearly invisible in light).
- While a request waits, the composer is read-only with the placeholder "Answer the request to continue", and Stop shows even with a draft in it.
- Approval items are persistent items of a turn's activity: the card and the decided rows stay visible when the activity folds; an approved call's tool row folds with the other tool rows.
- An undecided request the store doesn't list as pending shows nothing while its turn runs (hydration lag, or a decision on its way) and "Permission request expired" once the turn is over.
- Stopping a run in the apps adds optimistic "deny" decisions for its pending requests, as Stop already adds an optimistic `turn_closed`: the run's own events are ignored after Stop, and the refetch at run end replaces them with the recorded ones.
- In the terminal, Ctrl+C, which quits `studio code`, first denies the pending requests, so their decisions are recorded (the decision entry is written synchronously) and replay shows "denied" rather than "expired".
- The gate runs a call whose tool is being stored as always allowed (between "Always allow" and the cascade), so no call of that tool that read the preference in that window is left waiting.
- The gate treats any decision other than `approve` or `always` as `deny`.
- `hasUnansweredQuestion` keeps its name and now also counts pending requests, which are questions too; its comment says so.
- WP-CLI's routine reads are an allow-list of command groups whose `list`/`get` only read (`READ_GROUPS`, plus `wc <group>`), so `list`/`get` count only as a group's subcommand; unknown groups ask.
- A push or pull target Studio has no record of, whose WordPress.com lookup fails, is named exactly as the call named it (URL or ID). Push and pull rows name the provider's label, so a Pressable site's row says WordPress.com.
- The import request says a WordPress export (`.xml`) adds content, and any other backup replaces the site's files and database.
- `studio block-type list` takes `--namespace=<ns>` and `--inserter`, and prints one name per line.
- In the eval harness, a scripted label that isn't one of a request's answers is consumed and dismisses the request as "No, stop", as an answer that runs out does.

## Left out

- A Desktop Playwright spec for the card: it would drive the real Electron app; left out (test-value, as the design decided): the chat spec replaces the run with a recorder, the session-view test proves the card, and the IPC wrapper's signature is typed.
- A test of the `apps/local` approval route and the Desktop IPC handler: thin wrappers over the run manager, whose test covers the decision, and whose connector call the local connector's contract test covers (test-value).
- The scripted OpenAI-compatible model used for the end-to-end runs, as a committed dev tool: it would let anyone drive approvals without a login; left out (present-need: no current use or intent item asks for it).
- Hiding a gated call's row before its request arrives: the row shows for the moment the tool takes to resolve its target, as the design accepted (least-machinery); observed in the terminal run.

## Failed approaches

- The first always-allow cascade computed the other pending requests of the tool only at decision time; a call that read the preference while the choice was being stored then waited forever (a pi-runtime test timed out under load). Fixed by letting calls of a tool being stored run.

## Failures not mine

- Desktop e2e `chat.test.ts › attaches uploaded files to the draft` failed once (the attachment's preview trigger intercepted the click on "Remove attachment") and passed on rerun with no change to the composer's attachments.

## Assumptions

- spec-assumption-1 (after "No, stop" the agent acknowledges, asks what to do instead, and doesn't retry): not yet verified; needs the "declined site deletion" eval (human run). Observed with a scripted model only that the declined result reaches the model.
- spec-assumption-2 (the agent pushes to a single connected site without its own yes/no question): not yet verified; needs the push evals.
- spec-assumption-3 (a blocked action is explained to the user): not yet verified; needs the blocked-deletion eval. Observed: the blocked result reaches the model in `studio code --json`.
- spec-assumption-4 (files go to the trash only when the user asked): not yet verified; needs the two deletion evals.
- design-doc-assumption-1 (the reworded build steps need no approval): not yet verified; needs the four build evals with `noApprovalRequested`. Observed: `post update <id> <file>` and `studio block-type list` run without a request (unit test of the classification) and the command works on a real site.
- design-doc-assumption-2 (no own confirmation before `site_delete`): not yet verified; needs the declined-deletion eval.
- The words read as the intent's examples do: observed in `studio ui` and the terminal (`notes/end-to-end-with-a-scripted-model.md`).
