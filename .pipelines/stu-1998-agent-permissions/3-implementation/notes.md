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
- Build steps without `eval` (`post update <id> <file>`, `post list/get` of `wp_global_styles`, new `studio block-type list` in Studio's mu-plugin) and `validate_blocks`' description: 2b44ceeac. Skills' own confirmations of what a request asks removed: 302947c02; `/taxonomist`'s confirmation of its previewed changes kept, the skill as before this change: 8d176b562.
- Eval harness answers requests from scripted answers and reports `approvals`; new cases (declined deletion, declined deletion that trashes files, blocked deletion), push cases answered "No, stop" with `pushNotRunAndAsks` judging the request, `noApprovalRequested` on the four build cases; README: 082981df2.
- Docs: Studio Code user docs (93bffb34d), agent package README (cbee6fdb9), eval README (082981df2), playground README (407bd3af9).
- Review fixes:
  - The gate denies an ask that comes after its turn stopped: 90d7ca11c.
  - The terminal keeps one prompt when a request behind the one showing settles: 100a6442e.
  - A `post delete` without `--force` asks when it would delete posts for good: 6c75bcb43.
  - Concrete words for common destructive WP-CLI commands, and for a dry-run `search-replace`: 3e01a54c9.
  - `wpcom_request` reads the gated fields wherever the request sends them, counts `_method=DELETE` and v1.1 `POST …/delete` as deletions, and names the site its path addresses and what it deletes: 00f7bc052.
  - Tools served through `studio mcp` keep their confirmation guidance, and only Studio Code's say the user approves (`approvalNote`): aadc874cf. README: 2180ad9b5, 7e7fee16d.
  - A push or pull target's environment uses the provider's rule (Pressable staging and development included), and is left out when unknown: bf9de62ba.
  - A `.sql` import's request says it replaces the database only: b36a1cecf.
  - The host deletes the approved site by its ID: f341690e0.
  - The declined-approval eval checks require the declined call's own result, and no second call: e2243c412.
  - `theme install` runs without a request, and the `child-theme-for-installed-theme` case checks that nothing asked for approval: a070f67fb. Observed: a headless `studio code --json` turn sent `theme install twentytwentyfour` to WP-CLI unasked (`notes/review-fixes-end-to-end.md`).
- Second review's fixes:
  - Settings writes a Permissions change onto the list as stored, read through the connector at that moment: 0edae1edd.
  - The gate denies a call waiting for "Always allow" to be stored when the turn stops meanwhile: 9cd2bd9d7.
  - Deleting a whole WordPress.com site always asks; the "Always allow" cascade settles only requests that offer it: c844fbd36, e530ca6f5.
  - `wpcom_request` is judged by the method WordPress runs (the query's `_method`), refuses a body, conflicting or unknown `_method`, counts `PATCH` as a write, and names a deleted object only on its own route: 2ec5cad9d.
  - A `post delete` without `--force` reads IDs as decimal numbers and asks for a post named twice: f1f310f6c.
  - Verified: unit tests of every touched area (2305), typecheck, knip, oxlint; Desktop e2e `app-settings.test.ts` passes; a headless turn blocked `post delete 14 14` and `post delete 015`, leaving both posts unchanged (`notes/review-fixes-end-to-end.md`).
- Third review's fixes:
  - A `post delete` without `--force` looks up its posts with the command's own options, so `--url` reads the multisite site the command changes: 2505d5bea.
  - A `post delete` that runs without a request carries a `pre_delete_post` hook refusing permanent deletion, so a post trashed since the lookup (another call in the same message, another person) fails and stays in the trash: 79162519b.
  - The post-deletion tests run over a WP-CLI double that keeps posts per site and asserts their states, rather than parsing the lookup's PHP: 2505d5bea, 79162519b.
  - `wpcom_request` reads a plugin change from `active` in v1.1 and `status` in `wp/v2`, the field each API acts on: 4934d3dc3.
  - Settings writes nothing when the stored list can't be read, and shows the save error: 7e3a2a715.
  - The approval card declares `--surface`, so its warning text reaches 4.79:1 (light) and 4.81:1 (dark), from 4.07:1 and 3.34:1: 5c5098c3c.
  - Observed end to end: `notes/third-review-fixes-end-to-end.md` (a real multisite subsite, two calls for one post in one message, Settings with its read blocked, contrast before and after), `notes/approval-card-contrast-light-dark.png`, `notes/settings-permissions-read-failed-light-dark.png`.
  - Verified: oxlint, Prettier and ESLint over the change, typecheck, knip; 625 unit tests of the agent tools, the gate, Settings, the session view, and the terminal UI; Desktop e2e `app-settings.test.ts` and `chat.test.ts` (4/4). No CLI e2e file runs the `wp_cli` or `wpcom_request` agent tools; the headless turns cover them.
- Fourth review's fixes:
  - A WP-CLI request names the network site a command's `--url` picks by its address ("Delete post ID 1 on “localhost:11044/sub”?"), and the Studio site's name otherwise: c4930e53e.
  - `wpcom_request` judges a plugin change by the API the WordPress.com client sends it to: the REST API (v1.1, reading `active`) when the namespace it reads is empty or `rest/v1.x`, however the request spells it, and that namespace (reading `status`) otherwise, including one set in `query`: 345546f16.
  - Observed: the terminal asked about the subsite's post by its address and Escape left both posts unchanged; the client's routing read in `wpcom` and `wpcom-xhr-request` (`notes/third-review-fixes-end-to-end.md`).
  - Verified: oxlint, Prettier and ESLint over the change, typecheck, knip; 449 unit tests of the agent package and the terminal UI. No CLI or Desktop e2e file runs the `wp_cli` or `wpcom_request` agent tools' requests.
- Fifth review's fix: a WP-CLI request names the network site `--url` picks only for what that site owns (posts, `site empty`, terms, comments, menus, options, a user removed from that site), and the Studio site for what the network shares (plugin and theme files, the database, a user deleted with `--network`); with `--url`, plugin, theme and database requests also say every site on the network loses them: 58bfb7d94. Observed in the terminal on a real network (`notes/third-review-fixes-end-to-end.md`). Verified: oxlint, Prettier, ESLint, typecheck, knip, 449 unit tests of the agent package and the terminal UI.
- Sixth review's fixes:
  - `theme delete --force` deletes the active theme too: `--all --force` asks "Delete every theme on “…”, including the active one?", and a named theme with `--force` says it goes even if the site uses it: 590cbb315.
  - `plugin uninstall --skip-delete` asks to uninstall, says the uninstall may delete the plugins' data and that their files stay, and adds no shared-files sentence: 98f790292.
  - `user delete` without `--network` says the account is deleted, or on a multisite network removed from this site only; with `--network`, that it is deleted. With `--url`, shared files and the database say "Any other sites using this installation…", since `--url` doesn't prove a network: 3689095d8.
  - Observed in the terminal: `theme delete --all --force` asked about every theme including the active one, and Escape left all three themes (`notes/third-review-fixes-end-to-end.md`). Verified: oxlint, Prettier, ESLint, typecheck, knip, 449 unit tests of the agent package and the terminal UI.
- Seventh review's fixes: an uninstall that keeps the files names the site `--url` picks, where its uninstall runs (5ef8fffc5); a bulk plugin deletion or uninstall with `--exclude` names the plugins it leaves out (523e7c0b6). Observed in the terminal on a real network (`notes/third-review-fixes-end-to-end.md`). Verified: oxlint, Prettier, ESLint, typecheck, knip, 449 unit tests of the agent package and the terminal UI.
- Eighth review's fix: an option a command repeats is read by its last value, as WP-CLI reads it, for the exclusions, the `--url` site, and the reassigned user a request names: c2411d3a7. Observed: WP-CLI takes the last `--url` and the last `--exclude` (`notes/third-review-fixes-end-to-end.md`). Verified: oxlint, Prettier, ESLint, typecheck, knip, 449 unit tests of the agent package and the terminal UI.
- After the next review: site builds trash sample content only when it needs removing and leave the Privacy Policy page alone (3d3639092); the push evals seed an installed site with its connection, through a new `activeSite.remoteSites` seed option for providers other than WordPress.com (89f8f5dc9); the `wp_cli` description names `post delete` without `--force` as the trash-only deletion (c9b240f60). The single-page build, shop, and both push cases pass (`notes/whole-suites-and-evals.md`). Verified: oxlint, Prettier, ESLint, typecheck, knip, 775 unit tests of the agent package, the CLI's agent code, and the eval scripts.
- Guidance after the authenticated evals: site builds move WordPress's sample content to the trash without `--force` (e0af813e8); plugin discovery lists the blocks again after activating a module (17ff57d6a); a change to a copy saved in the Site Editor needs no cache clearing (2a64671ac); a declined action's result asks the agent to end its reply by asking what the user would like to do instead (63649d1ba). The four cases that failed now pass, with the cases sharing their guidance; the Spacefast push case failed once on its empty seeded site and passed on rerun (`notes/whole-suites-and-evals.md`). Verified: oxlint, Prettier, ESLint, typecheck, knip, 672 unit tests of the agent package and the terminal UI.
- After the revised spec and design doc (WordPress.com site deletion always asks, the method WordPress runs, repeated and zero-padded post IDs, Settings' stored-list write, the row before a request, no notification): the code already matched them. Added:
  - Tests that the terminal prompt and the card offer "Always allow" when a request does, and send `always`: 4f2c7d457, ecbff2a03. Each fails on its assertion when `getApprovalAnswers` drops the answer.
  - Docs: the user docs say deleting a site, local or on WordPress.com, never offers "Always allow"; the agent package README says the offer is per request (`canAlwaysAllow`): de2d74d79.
  - End to end, with live changes always allowed: `studio code --json` blocked `POST /delete` and `!/sites/1/delete` while it sent an always-allowed plugin install, and the terminal asked about the site deletion with only "Yes, go ahead" and "No, stop" (`notes/wordpress-com-site-deletion-end-to-end.md`).
  - Verified: typecheck, knip, and oxlint/Prettier over the change are clean; unit tests of the terminal UI, the card, `wpcom_request`, the gate at the pi-runtime boundary, the WP-CLI requests, and Settings pass. No runtime code changed since the CLI and Desktop e2e runs below, so they weren't rerun.
- Verification after the review fixes: 2441 unit tests across every touched area, typecheck, knip, and oxlint are clean; CLI e2e `site-management.e2e.test.ts` passes (7/7); Desktop e2e `chat.test.ts` passes (3/3). End to end (WP-CLI lookup on a real site, `studio code --json`, the terminal, `studio mcp`'s `tools/list`): `notes/review-fixes-end-to-end.md`.
- Verification of the first build: unit tests of every boundary the design names (agent tools, wpcom_request, gate at the pi-runtime boundary, run manager, JSON adapter, `AiChatUI`, replay, `/permissions`, preferences, transcript items, session view over the in-memory connector, Settings, local connector); typecheck and knip clean; CLI e2e `site-management.e2e.test.ts` passes; Desktop e2e `chat`, `app-settings`, `ipc-bridge` pass. End to end with a scripted model in `studio ui`, `studio code --json`, and the terminal: `notes/end-to-end-with-a-scripted-model.md`. Card and Settings in light and dark: `notes/approval-card-light-dark.png`, `notes/approval-card-dark-tabbed.png`, `notes/settings-permissions-light.png`, `notes/settings-permissions-dark.png`.

## Remaining

- Whether `wc product update` joins the routine building commands is with the spec's owner: spec-requirement-4 leaves it out, so it asks, while `plugin-recommendations` has a shop's products enriched after creation and a shop build set their order with it. Until then a shop build that updates a product stops to ask.
- The whole CLI e2e suite fails only on downloads from WordPress.org reset with cURL 35 (Failures not mine).

## Decisions

- Settings and `/permissions` label pushing and pulling "Push sites" and "Pull sites", not "… to WordPress.com" as the intent's mockup does: the tools push to Spacefast and SSH servers too.
- Settings offers Ask / Always allow with the settings select every other multi-choice setting uses; Studio has no segmented setting control (its segmented switch is a tab list), and the row layout matches the mockup.
- The conversation and the composer share one column here, so the card spans that column (the composer's width) and insets its text as the composer insets its input. Its surface is `--surface-2`, the assistant bubbles' (the questions' surface was nearly invisible in light), declared as its `--surface` so muted and destructive text derive their contrast from it.
- While a request waits, the composer is read-only with the placeholder "Answer the request to continue", and Stop shows even with a draft in it.
- Approval items are persistent items of a turn's activity: the card and the decided rows stay visible when the activity folds; an approved call's tool row folds with the other tool rows.
- An undecided request the store doesn't list as pending shows nothing while its turn runs (hydration lag, or a decision on its way) and "Permission request expired" once the turn is over.
- Stopping a run in the apps adds optimistic "deny" decisions for its pending requests, as Stop already adds an optimistic `turn_closed`: the run's own events are ignored after Stop, and the refetch at run end replaces them with the recorded ones.
- In the terminal, Ctrl+C, which quits `studio code`, first denies the pending requests, so their decisions are recorded (the decision entry is written synchronously) and replay shows "denied" rather than "expired".
- The gate runs a call whose tool is being stored as always allowed (between "Always allow" and the cascade), so no call of that tool that read the preference in that window is left waiting.
- The gate treats any decision other than `approve` or `always` as `deny`, and every ask once its turn has stopped as denied, so a call still resolving its target when Stop comes never waits.
- `hasUnansweredQuestion` keeps its name and now also counts pending requests, which are questions too; its comment says so.
- WP-CLI's routine reads are an allow-list of command groups whose `list`/`get` only read (`READ_GROUPS`, plus `wc <group>`), so `list`/`get` count only as a group's subcommand; unknown groups ask.
- A push or pull target Studio has no record of, whose WordPress.com lookup fails, is named exactly as the call named it (URL or ID). Push and pull rows name the provider's label, so a Pressable site's row says WordPress.com.
- A target's environment comes from `wpcomEnvironment` (`@studio/providers/wpcom`), the rule Studio's sync panel shows: Pressable's environment type for staging and development, WordPress.com's staging flag otherwise. A lookup that doesn't return the staging flag names no environment.
- The import request says a WordPress export (`.xml`) adds content, a database dump (`.sql`) replaces the database, and any other backup replaces the site's files and database.
- A `post delete` without `--force` runs one `eval` through the host, not through the gate, that lists the targets `wp_delete_post` would delete for good (posts and pages in the trash, or all when `EMPTY_TRASH_DAYS` is 0). The `eval` carries every option of the command, so WP-CLI's global ones (`--url`, `--user`, `--skip-plugins`, …) select the same WordPress; an option `eval` doesn't take fails it, and the command asks (Studio can't tell). IDs are read as decimal numbers (`015` is post 15) and checked once each; a post named twice counts as deleted for good. None: it runs, with `--exec=WP_CLI::add_wp_hook( "pre_delete_post", … return false … )`, which WordPress reaches only past the trash branch, so the run can't delete for good. Some: it asks, naming them, and runs as the agent wrote it once approved. Non-numeric IDs or a failed lookup: it asks, saying Studio can't tell.
- Deleting a whole WordPress.com site (`POST /sites/<site>/delete`) never offers "Always allow" (spec-requirement-7, `0-intent/constraint-3.md`); the gate's cascade skips any pending request that doesn't offer "Always allow". Any method to `/sites/<site>/delete`, in any namespace, counts as that deletion.
- `wpcom_request`'s method is the query's `_method` (inline or `query`), else the request's own; a `_method` in the body, two different ones, or one outside GET/POST/PUT/PATCH/DELETE is refused before anything is sent.
- Settings builds the list it writes from `connector.getUserPreferences()` at the moment of the change: TanStack Query refetches only on `visibilitychange`, so a window already visible beside a terminal never refetches on its own. When that read fails, it writes nothing and shows the save error the panel already has.
- A WP-CLI request names the site as the Studio site's name. When the command carries `--url=<address>`, a request about data that site owns names that address, without its scheme or trailing slash; so does an uninstall that keeps the plugin files, since its uninstall runs in that site's context; one about shared plugin or theme files or the database keeps the Studio site's name and adds that any other sites using the installation lose them (a `--url` doesn't prove a network, so the request doesn't claim one). A user deleted without `--network` is described both ways: deleted, or on a multisite network removed from that site only; Studio has no record of whether a site is a network. PHP code, `search-replace`, and unrecognized commands keep the Studio site's name.
- WP-CLI requests describe `site empty`, `plugin delete`/`uninstall`, `theme delete`, `user delete`, `term delete`, `comment delete`, `menu delete` and `option delete` concretely; any other command that asks keeps the question that names only the site, as spec-requirement-18 says.
- `wpcom_request` classifies on the parameters merged from the path's inline query, `query`, and the body (body first); `_method=DELETE` and a `POST`/`PUT` to a path ending in `/delete` are deletions. A plugin change is read from the field its API acts on: `active` in the REST API (v1.1), `status` otherwise. The API is the one the client sends to, from the namespace it reads after the tool sets it: empty or `rest/v1.x` is the REST API. Its request names the site in the path, which an absolute path can name itself, or the WordPress.com account when the path names no site.
- Gated tools' approval sentences are `approvalNote.asked`, appended by `bindTool` only with a gate; `unasked` holds what outside agents read instead: push and pull's earlier confirmation instructions, and the remote skill's "Always confirm destructive operations" on `wpcom_request`.
- The host deletes a site by its ID (`site delete` resolves IDs before paths), so the approved site is the one deleted.
- `studio block-type list` takes `--namespace=<ns>` and `--inserter`, and prints one name per line.
- In the eval harness, a scripted label that isn't one of a request's answers is consumed and dismisses the request as "No, stop", as an answer that runs out does. The transcript's `approvals` carry the gated call's `toolCallId`, and the declined checks require that call's declined, non-error result and no second call of the tool.

## Left out

- A Desktop Playwright spec for the card: it would drive the real Electron app; left out (test-value, as the design decided): the chat spec replaces the run with a recorder, the session-view test proves the card, and the IPC wrapper's signature is typed.
- A test of the `apps/local` approval route and the Desktop IPC handler: thin wrappers over the run manager, whose test covers the decision, and whose connector call the local connector's contract test covers (test-value).
- The scripted OpenAI-compatible model used for the end-to-end runs, as a committed dev tool: it would let anyone drive approvals without a login; left out (present-need: no current use or intent item asks for it).
- Gating `studio mcp` calls through Studio, such as with MCP elicitation: it would put Studio's request before outside agents' destructive calls; left out (scope: spec-exclusion-2 leaves them to the agent app's own approvals).
- A Settings write of one tool and its choice under the config lock: it would remove the race left between Settings reading the stored list and writing it; left out (least-machinery, as the design decided): no one's choice fits in that window.
- A real-site test of the `wp_cli` tool's post deletions: it would prove the post states against WordPress itself; left out (test-value, least-machinery): unit tests run no WordPress, and CLI e2e tests reach WordPress only through the built CLI, where no command runs one agent tool. The unit tests keep the posts in a WP-CLI double, and the real states are observed end to end.
- Concrete words for every destructive WP-CLI command, and the command's name in the question of the rest: they would tell commands apart on the card; left out: only the common deletions have a use, and spec-requirement-18 keeps command syntax off the card (present-need, scope).

## Failed approaches

- Running the CLI as `node apps/cli/dist/cli/main.mjs` rather than through `env.mjs studio` uses the owner's `~/.studio`: an `auth status` run that way imported the owner's legacy `shared.json`, `cli.json` and `app.json` into `config.json` and left the stubs the owner's older Studio refuses. The originals were restored from the import's `legacy-config/` copy and the import's output moved out of `~/.studio`. Always go through `env.mjs`.

- The first always-allow cascade computed the other pending requests of the tool only at decision time; a call that read the preference while the choice was being stored then waited forever (a pi-runtime test timed out under load). Fixed by letting calls of a tool being stored run.

## Failures not mine

- Whole suites on 2026-12-01: CLI e2e 59/63, 59/63 and 61/63; Desktop e2e 25/26 twice (26/26 in the review's run). Every failure, and every failure of three reruns, is a download from `downloads.wordpress.org` reset with cURL 35 inside Studio's PHP (2 of 8 plain `wp_remote_get` calls of one zip failed the same way on a running site, while the host's `curl` fetched it 3 of 3); each of the 63 CLI tests passed in at least one run (`notes/whole-suites-and-evals.md`).

- Desktop e2e `chat.test.ts › attaches uploaded files to the draft` failed once (the attachment's preview trigger intercepted the click on "Remove attachment") and passed on rerun with no change to the composer's attachments; it passed again after the review fixes.
- reviewer-astra reports Desktop e2e startup-UI waits (4 failed, all passed on rerun) and 16 failures in a broad parallel unit run that passed on a serial rerun, all on unchanged code.
- Both reviewers report CLI e2e failures on WordPress.org downloads (`cURL error 35: Recv failure: Connection reset by peer`) in `create-blueprint.e2e.test.ts` and a site-navigation theme install, a different set on each run; that code is not touched by this change, and those files don't cover it. Not rerun here.

## Assumptions

- spec-assumption-1 (after "No, stop" the agent acknowledges, asks what to do instead, and doesn't retry): observed: "declined site deletion leaves the site" and "… that asked to trash the files …" pass, after the declined result asked for the question at the end of the reply (`notes/whole-suites-and-evals.md`).
- spec-assumption-2 (the agent pushes to a single connected site without its own yes/no question): observed: "push request asks before pushing" passes; "push to a Spacefast Space asks before publishing" passed on rerun after the agent once refused to publish its empty seeded site.
- spec-assumption-3 (a blocked action is explained to the user): observed: "site deletion with no one to approve it is blocked" passed in the review's authenticated run.
- spec-assumption-4 (files go to the trash only when the user asked): observed: both deletion evals pass, their requests saying the files stay or go to the trash as asked.
- design-doc-assumption-1 (the reworded build steps need no approval): observed: the single-page build, slideshow, shop, Global Styles and installed-theme evals pass `noApprovalRequested`, once the skills cover the sample content, a module's blocks, and the saved copies' caches.
- design-doc-assumption-2 (no own confirmation before `site_delete`): observed: in both deletion evals the request is the first thing the user answers.
- The words read as the intent's examples do: observed in `studio ui` and the terminal (`notes/end-to-end-with-a-scripted-model.md`, `notes/review-fixes-end-to-end.md`).
- A choice in Settings keeps a change stored elsewhere while Settings stays open (the design's assumption for design-doc-decision-10): observed: the Settings test "keeps a choice made elsewhere while Permissions is open when the user changes another" passes.
- A gated call's row shows briefly before its request: observed in the terminal ("WordPress.com API POST /delete" until the prompt replaced it, `notes/wordpress-com-site-deletion-end-to-end.md`), as `0-intent/constraint-2.md` allows.
- The lookup without the command's `--url` reads a multisite's main site, and with it the subsite: observed on a real network (`notes/third-review-fixes-end-to-end.md`).
- A `pre_delete_post` hook passed with `--exec` (through `WP_CLI::add_wp_hook`, since `--exec` runs before WordPress loads) lets `post delete` trash a published post and fails it on a trashed or repeated one: observed (same file), and read in the bundled WP-CLI's `Bootstrap/LoadExecCommand.php`.
- v1.1's plugin endpoint acts only on `active` (Jetpack's `class.jetpack-json-api-plugins-modify-endpoint.php`, `default_action`), and `wp/v2`'s only on `status` (`class-wp-rest-plugins-controller.php`, `update_item`): read.
- TanStack Query's `focusManager` refetches only on `visibilitychange`: observed (`@tanstack/query-core` 5.96.2, `build/modern/focusManager.js`), and `apps/ui` sets no listener of its own.
- A post named twice in `post delete` is trashed then deleted for good, and PHP reads `015` as 13 while WP-CLI reads post 15: observed (`notes/review-fixes-end-to-end.md`).
- `post delete` without `--force` deletes for good a post already in the trash: observed (`wp post delete 5 6` with 6 trashed printed "Trashed post 5." and "Deleted post 6."; `notes/review-fixes-end-to-end.md`), and read in the bundled WP-CLI's `Post_Command::delete_callback`, which calls `wp_delete_post`.
