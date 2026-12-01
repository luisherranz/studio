# Spec: Approval before destructive agent actions

## Overview

Studio Code runs every tool the moment the model calls it. Several of its tools destroy or overwrite the user's work. Deleting a site also permanently deletes its preview sites, and by default moves its files to the trash. The others push over a remote site, pull over a local one, import a backup, delete a preview site, run destructive WP-CLI commands, or delete and reconfigure parts of a live WordPress.com site, or the site itself. Today the only safeguards are instructions to the model, which it can skip. In the incident behind this change, it read "undo that" as "delete the site", and the site was gone without a question.

After this change, these actions run only after the user approves them at one decision moment that names the action and its consequences. In the Desktop app, `studio ui`, and Studio Cloud, that moment is a card in the conversation; in the terminal `studio code`, it is a select prompt. An action that is denied, dismissed, or has no one to approve it never runs, and the agent receives an ordinary result saying so. Users reduce the friction per tool with "Always allow", managed in Settings and with `/permissions`, except for deleting a site, local or WordPress.com, which always asks. Routine build work, including post deletes that go to the trash, keeps running without a request.

## Requirements

spec-requirement-1: When Studio Code calls a gated action (spec-requirement-2, spec-requirement-3, spec-requirement-6), the action does not run until the user approves that specific call, unless the user chose "Always allow" for its tool (spec-requirement-9). This holds however the model calls the tool, whether or not the agent asked in chat first: no argument the model passes lets the action skip its request. It holds wherever Studio Code runs: the Desktop app, the `studio ui` browser app, Studio Cloud, and the terminal `studio code`.

origin: from-intent intent-constraint-1

observed: called `site_delete`, and `wp_cli` with `post delete 2 --force`, `eval`, and `search-replace`, through this worktree's CLI; each ran at once with no question (`.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`).
observed: read `packages/agent/node/runtime/index.ts:543-555` and `packages/agent/node/tool-safety.ts:157-168`: the only check before a Studio Code tool runs refuses oversized payloads and writes to WordPress core files.
observed: read `packages/agent/node/tools/push-site.ts:11-14`, `packages/agent/node/tools/pull-site.ts:13`, and `packages/agent/node/skills/edit-manage-remote-site/SKILL.md:117`: the confirmations that exist today are instructions to the model.

spec-requirement-2: These actions ask on every call: deleting a site (`site_delete`), deleting a preview site (`preview_delete`), pushing a local site to a remote site, live ones included (`site_push`), pulling a remote site into a local site (`site_pull`), and importing a backup into a site (`site_import`).

origin: from-intent intent-constraint-2

observed: `site_delete` without `deleteFiles` removed the site from Studio and moved its folder to the trash in 606 ms (`.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`); read `apps/cli/commands/site/delete.ts:414-417`: when the user is signed in, deleting a site also deletes all its preview sites.

spec-requirement-3: A `wp_cli` command asks when it is destructive: it erases the database (`db reset`), deletes permanently, skipping the trash (`post delete` with `--force`, or without it when a post it targets is already in the trash or the site keeps no trash), rewrites the database (`search-replace`), or runs PHP code the agent supplies (`eval`, `eval-file`, `shell`, or any command carrying the global `--exec` or `--require` flag). Every command that is not one of the routine commands of spec-requirement-4 also asks: Studio errs toward asking, never toward missing.

origin: from-intent intent-constraint-2

observed: `post delete 1` moved the post to the trash, `post delete 2 --force` deleted the Sample Page outright, and `eval` ran PHP that read the site's options (`.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`).
observed: read the bundled WP-CLI's `post delete` and WordPress's `wp_delete_post` (excerpts in `.pipelines/stu-1998-agent-permissions/1-spec/spec/deletions-that-skip-the-trash.md`): without `--force`, a post or page already in the trash, or any post or page on a site whose `EMPTY_TRASH_DAYS` is 0, is deleted for good, not trashed.

spec-requirement-4: These `wp_cli` commands run without a request:
- the `list` and `get` subcommands of WP-CLI's object commands, such as `post list`, `post get`, `option get`, `user list`, `plugin list`, `term list`, `media list`, and `jetpack module list`. The `wp_cli` tool's description tells the agent to query data with them.
- the building commands the agent's skills, tool descriptions, and eval cases use: `plugin install` and `theme install` (each with or without `--activate`), `plugin activate`, `jetpack module activate`, `theme activate`, `option update`, `post create`, `post update`, `post meta update`, `media import`, `term create`, `term update`, `wc product create`, `wc product update`, `wc product_cat create`, and `option delete` of a transient option (`_transient_…`), such as `_transient__wc_activation_redirect`.
- `post delete` without `--force` that moves every post it targets to the trash.

origin: from-intent intent-constraint-2

observed: read `packages/agent/node/tools/wp-cli.ts:145-148`; `packages/agent/node/skills/build-site/SKILL.md:64` ("activate the theme, install and activate the plugins the Site Spec lists, and set options"); `packages/agent/node/skills/block-content/SKILL.md:13`, on themes "installed via `wp theme install`", whose child themes the agent builds; the eval case `child-theme-for-installed-theme` (`scripts/eval/promptfoo.config.yaml:466-482`), which asks the agent to "install and activate the Ollie theme from the WordPress.org directory"; and the WP-CLI commands in `packages/agent/node/skills/plugin-recommendations/SKILL.md:42-98,120-230`, `rank-me-up/SKILL.md:27-64,122-157`, `block-content/SKILL.md:96,116,163`, `edit-manage-site/SKILL.md:19`, `imagery/SKILL.md:72`, `taxonomist/SKILL.md:79-80,210-213,246,269`, `need-for-speed/SKILL.md:42`, and `packages/agent/node/tools/scaffold-theme.ts:20-23`. The only WP-CLI delete a skill instructs is `option delete _transient__wc_activation_redirect` (`plugin-recommendations/SKILL.md:73`).
observed: `plugin-recommendations/SKILL.md:84` has a shop's products created with their core details first, "then enrich them with images", which updates products that exist; in the authenticated eval "shop request leaves WooCommerce with products", a shop build set its six products' order with `wc product update <id> --menu_order=N --user=admin` after creating them, and each call was blocked as needing approval (`.pipelines/stu-1998-agent-permissions/1-spec/spec/shop-build-product-updates.md`).

spec-requirement-5: The build steps the agent's skills describe complete without a request: applying a page's validated content from its scratch file (`block-content`), reading the registered block types (`plugin-recommendations`), and reading the site's Global Styles (`edit-manage-site`).

origin: derived intent-constraint-2 ("Routine build work runs without friction") — the skills run these steps through `wp_cli eval`, which asks (spec-requirement-3).

observed: read `packages/agent/node/skills/block-content/SKILL.md:176-180`: every page's content is applied with `wp_cli eval '... wp_update_post(...) ...'`; read `plugin-recommendations/SKILL.md:49,104,218` and `edit-manage-site/SKILL.md:19`: the block-type and Global Styles reads use `eval`.

spec-requirement-6: `wpcom_request` asks before sending these requests to a WordPress.com site, whatever method, API namespace, or path form the request uses, and whether it puts its parameters in the body or the query: any deletion, which is a request with method `DELETE`, a `POST` or `PUT` whose path ends in `/delete` (the v1.1 API's deletions, such as `/posts/{id}/delete`, `/media/{id}/delete`, `/plugins/{slug}/delete`, and `/themes/{slug}/delete`), or a request whose `_method` is `DELETE`; installing a plugin (`/plugins/{slug}/install` in the v1.1 API, `/plugins` in `wp/v2`); activating or deactivating a plugin (`/plugins/{slug}` with `active` in v1.1, `/plugins/{plugin}` with `status` in `wp/v2`); and switching the theme (`/themes/mine` with `theme`), each sent as `POST` or `PUT`. Every other request runs without asking, reads and ordinary content edits included. This holds in every chat, whether or not it is in live mode.

origin: from-intent intent-constraint-3

observed: read `packages/agent/node/tools/wpcom-request.ts:177,218-247`: the tool sends `GET`, `POST`, `PUT`, or `DELETE` to any path, relative to the site or absolute with `!`, in any namespace, with a `query` as well as a body. WordPress.com's v1.1 reference documents `POST /sites/$site/media/$media_ID/delete` as deleting media for good, and WordPress's REST server takes the method from `_method` in the query (excerpts in `.pipelines/stu-1998-agent-permissions/1-spec/spec/deletions-that-skip-the-trash.md`). Read `packages/agent/node/skills/edit-manage-remote-site/SKILL.md:47-63`, which names the endpoints the agent uses, and lines 9 and 117, under which live sites change only through `wpcom_request` and the only safeguard is "Always confirm destructive operations". Read `packages/agent/node/runtime/index.ts:559-590` and `packages/agent/node/tools/index.ts:102-139`: chats get the same tools in live and local mode.

spec-requirement-7: Deleting a site always asks, both when the agent removes a local site from Studio (`site_delete`) and when it deletes a WordPress.com site through `wpcom_request`, which is the v1.1 API's `POST /sites/{site}/delete`, sent as the relative path `/delete` or the absolute `!/sites/{site}/delete`. Its request never offers "Always allow", no "Always allow" choice runs it, whether stored for its tool or chosen on another request pending beside it, Settings and `/permissions` offer no way to stop it asking, and every site the agent deletes gets its own request.

origin: from-intent intent-constraint-4, .pipelines/stu-1998-agent-permissions/0-intent/constraint-3.md

observed: WordPress.com's web app deletes a site with `POST /sites/{siteId}/delete` on the v1.1 API, and `wpcom_request` sends a relative path under `/sites/{siteId}` and a `!` path as written (excerpts in `.pipelines/stu-1998-agent-permissions/1-spec/spec/wordpress-com-site-deletion.md`).

spec-requirement-8: When the agent deletes a site, the site's files stay on disk unless the user asked for them to go to the trash, and the request says which will happen.

origin: from-intent intent-constraint-4

observed: `site_delete` called without `deleteFiles` moved the site's folder to the trash (`.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`). Read `packages/agent/node/tools/delete-site.ts:10-14,21`: `deleteFiles` defaults to trashing the files.
assumed: spec-assumption-4.

spec-requirement-9: Choosing "Always allow" on a request runs that action, and Studio stops asking for that tool's gated actions from then on, except deleting a site (spec-requirement-7). The choice holds in every chat, on every surface that runs Studio Code on that computer (the Desktop app, `studio ui`, the terminal), and after restarts, until the user sets the tool back to "Ask". It is offered for deleting preview sites, pushing, pulling, importing backups, destructive WP-CLI commands, and the gated WordPress.com requests other than deleting a WordPress.com site.

origin: from-intent intent-constraint-5, .pipelines/stu-1998-agent-permissions/0-intent/constraint-3.md

spec-requirement-10: Settings has a Permissions section. It says that risky agent actions ask for approval before running, and that deleting a site always asks and cannot be changed there. It lists each tool of spec-requirement-9 with "Ask" and "Always allow". A choice made in Settings, on a request, or with `/permissions` shows in all three, and applies from the next gated action, including in chats already running.

origin: from-intent intent-constraint-5

observed: read `apps/ui/src/data/settings-sections.ts:30-588`: no section or row today concerns approving agent actions.

spec-requirement-11: In the terminal `studio code`, `/permissions` lists the tools of spec-requirement-9 with their current setting, says that deleting a site always asks, and lets the user switch each between "Ask" and "Always allow".

origin: from-intent intent-constraint-5

observed: read `apps/cli/ai/slash-commands.ts:176-765`: `/permissions` does not exist today.

spec-requirement-12: Settings shows no Permissions section when connected to a Studio Cloud machine whose Studio predates this change.

origin: derived intent-constraint-5 — Studio Cloud serves one UI build to machines that run older Studio versions.

observed: read `apps/ui/src/data/core/connectors/local/server-version.ts:1-4,25-31`, which already hides user skills from machines older than 2.5.0.

spec-requirement-13: When no one can answer a request, a gated action that would ask does not run. This happens when `studio code --json` runs from a shell, not under the Desktop app or a Studio server, and in eval runs that script no answer for the request. The agent receives a result saying the action was blocked because no one is there to approve it, and tells the user what it wanted to do. A tool the user always allowed runs as it would interactively. Deleting a site, local or WordPress.com, is always blocked.

origin: from-intent intent-constraint-6

observed: `studio code --help` describes `--json` as "headless mode" (`apps/cli/commands/ai/index.ts:947`); read `apps/cli/ai/output-adapter.ts:168-211`: without a parent process, an agent question ends the turn paused; read `apps/cli/ai/eval-harnesses/studio.ts:180-194`: an eval run without scripted answers has no one to ask.
assumed: spec-assumption-3.

spec-requirement-14: "Yes, go ahead" runs the action, and its normal tool row appears with its result. "No, stop" means the action never runs. The agent receives a result saying the user declined it, not an error; it acknowledges, asks what to do instead, and does not call the action again. If it does call it again, a new request asks. Every dismissal counts as "No, stop": Escape on the request, stopping the turn (the Stop button, or Ctrl+C in the terminal), closing the Desktop window or quitting the app, and the agent's process ending. The action runs only after an explicit "Yes, go ahead" or "Always allow".

origin: from-intent intent-constraint-7

observed: read `apps/studio/src/modules/ai-agent/run-manager.ts:85`: closing the Desktop window stops the agent's run, as the Stop button does.
assumed: spec-assumption-1.

spec-requirement-15: When the agent calls several gated actions in one turn, such as deleting several sites, each call gets its own request. The user answers them one at a time, in the terminal as in the conversation UIs, and each answer applies only to its own action. "Always allow" on one request also runs the others pending for the same tool, except those deleting a site (spec-requirement-7), which keep waiting for their own answer. Stopping the turn denies every pending request.

origin: derived Goal — a user asks the agent to delete all their sites (intent-context-2), and PR #4090's terminal stacked one unanswerable question per site (`assets/pr-4090-batch-delete.png`).

observed: read `node_modules/@earendil-works/pi-agent-core/dist/types.d.ts:264-271`: the agent runs a turn's tool calls in parallel by default, and no Studio Code tool sets otherwise (grep of `packages/agent/node` for `toolExecution`).

spec-requirement-16: A request is the same decision everywhere: a card in the conversation in the Desktop app, `studio ui`, and Studio Cloud, and a select prompt in the terminal `studio code`, each with the same question, consequences, and answers.

origin: from-intent intent-constraint-8

spec-requirement-17: A request is not an agent question. It offers only its fixed answers, with no Skip, Back, or typed answer. Typing in the composer never answers it, dismissing it denies it, and its answer is never shown or stored as a message from the user.

origin: from-intent intent-constraint-9

observed: read `apps/ui/src/features/chats/session-view/conversation/agent-question/agent-question.tsx:189-206` (questions offer Back and Skip), `apps/ui/src/features/composer/composer.tsx:407-428` (typed text answers a pending question), and `apps/cli/commands/ai/index.ts:581-594` (question answers are stored as user prompts).

spec-requirement-18: A request asks a concrete question that names the action and what it acts on, such as Delete site "My Fresh Website"?. Below it come one or two plain, future-tense sentences of consequences, such as This will remove the site from Studio. Its files will stay on your computer. A consequence that cannot be undone says so, as in 2 preview sites will be permanently deleted — this cannot be undone. Pushes and pulls name the remote site and, for a WordPress.com or Pressable site, its environment (production or staging). WP-CLI commands get concrete questions too, such as Delete post ID 2 on "My Fresh Website"?, and never show the command's syntax. For a command whose effect Studio can't tell, such as `eval` or an unrecognized command, the question names the site and the consequences say that Studio can't tell what it will change. WordPress.com requests name the live site. There are at most three answers: "Yes, go ahead", "Always allow" where offered, and "No, stop".

origin: from-intent intent-constraint-10

spec-requirement-19: While a request is pending, the agent's turn pauses, and the card appears in the conversation where the action would run. The composer is locked: the user can't type or send, but Stop stays available. If the user is in another chat or site, the sidebar shows what it shows for a pending agent question: the "WordPress Studio needs an answer." badge on the chat's row, and on its site's row when that site is collapsed. Once the request appears, the card is the only sign of the action: in the conversation UIs and in the terminal, no tool row for it shows until it is approved.

origin: from-intent intent-constraint-11, .pipelines/stu-1998-agent-permissions/0-intent/constraint-1.md

observed: read `apps/ui/src/features/chats/session-view/conversation/transcript-items.ts:248-261` and `apps/cli/ai/ui.ts:1902-1906`: a tool's row is drawn from the model's message, before the tool runs. Read `apps/ui/src/features/composer/composer.tsx:572-585`: the composer stays editable while a question is pending. Read `apps/ui/src/features/sidebar/site-list/chat-row.tsx:73,113-122` and `site-section.tsx:77,156-165`: the needs-an-answer badge.

spec-requirement-20: The request is shown again, still answerable, if the user leaves the chat and comes back, reloads the app window, or reconnects the `studio ui` browser while the agent still waits.

origin: derived intent-constraint-11 — the user moves elsewhere while a request waits, since the card is not a modal (intent-constraint-12).

observed: read `apps/ui/src/data/agent-runs/provider.tsx:116-155` and `packages/agent/node/run-manager.ts:297-305`: pending agent questions come back this way today.

spec-requirement-21: When the card appears, it scrolls into view and takes keyboard focus as a whole, so a screen reader announces the question and its consequences in one pass. No answer has focus, so Enter does nothing until the user moves to an answer. Tab moves through the answers, Escape answers "No, stop", and after an answer, focus returns to the composer. The card is not a modal: there is no overlay and no focus trap, and the user can scroll the conversation and use the rest of the app while it waits.

origin: from-intent intent-constraint-12

spec-requirement-22: In the terminal, pressing Enter as soon as the prompt appears does not approve the action, and Escape answers "No, stop".

origin: derived intent-constraint-12 — the terminal's select prompts open with their first option highlighted, so Enter picks it at once.

observed: read `apps/cli/ai/ui.ts:1770-1774`, which opens an agent question's select list without choosing an option, and `node_modules/@earendil-works/pi-tui/dist/components/select-list.js:12`, where a select list starts on its first item.

spec-requirement-23: The card has a soft neutral surface with rounded corners. It spans the composer's width, with its text aligned to the conversation's reading column. Its title is bold at body size, with the consequences in the small secondary text style below it. "Yes, go ahead" is a solid red button, "Always allow" an outline red button, and "No, stop" a neutral minimal button, all compact. The card shows no focus ring when it has focus; each button shows one when the user tabs to it. It reads clearly in both the light and the dark color scheme.

origin: from-intent intent-proposal-1

spec-requirement-24: Once answered, the card collapses to a row that looks like a tool row (an icon and a mono label), phrased for its tool: ✓ "Site deletion approved", × "Site deletion denied", × "WP-CLI command denied". An approved row is followed by the action's normal tool row and its result. A denied one leaves only the row, with no tool row and no error output. Reloading the conversation shows the same rows.

origin: from-intent intent-constraint-13

spec-requirement-25: The row of a push or a pull names the provider it targeted, such as "Push to WordPress.com denied" or "Push to Spacefast denied".

origin: derived intent-constraint-13 — the agent pushes to Spacefast Spaces as well as WordPress.com sites.

observed: read `packages/agent/node/tools/push-site.ts:8`, and the eval case "push to a Spacefast Space asks before publishing", `scripts/eval/promptfoo.config.yaml:298-324`.

spec-requirement-26: A request whose agent process ended before its answer was recorded, such as by a crash or a forced kill, shows as a "Permission request expired" row on every surface that opens the session. It can never be answered, and the action never ran.

origin: from-intent intent-constraint-13

observed: read `packages/agent/node/run-manager.ts:307-342`: a stop that does not land within the grace period, or a second click on Stop, kills the agent's process.

spec-requirement-27: In the terminal, after a decision, a line with the row's phrasing (such as "Site deletion denied") stays where the prompt was. Resuming the session with `studio code sessions resume` replays these lines, including "Permission request expired" for a request left unanswered.

origin: derived intent-constraint-13 — users resume sessions in the terminal.

observed: `studio code --help` lists `studio code sessions resume latest`; read `apps/cli/commands/ai/sessions/resume.ts:57,96-97` and `apps/cli/ai/sessions/replay.ts:12-101`.

spec-requirement-28: The user approves a gated action once, on its request. Before calling it, the agent does not ask its own yes-or-no question confirming what the request will ask: confirming a push to a site's one connected remote site, a pull, or a destructive live request. Questions that choose between options remain, such as which of several remote sites to push to, or whether to approve, adjust, or cancel a `/taxonomist` plan. So does `/taxonomist`'s confirmation after its preview, which asks about the changes the preview listed, which the request for the run that applies them can't name.

origin: from-intent Goal ("given at one decision moment")

observed: read `packages/agent/node/tools/push-site.ts:11-14` (confirm the one connected remote site with "Yes" and "No"), `packages/agent/node/tools/pull-site.ts:13`, `packages/agent/node/skills/edit-manage-remote-site/SKILL.md:117`, and `packages/agent/node/skills/taxonomist/SKILL.md:195-202,220-233` (approve the plan; preview it and confirm before applying it, both through `eval-file`, whose request says Studio can't tell what it will change, spec-requirement-18).
assumed: spec-assumption-2.

spec-requirement-29: The unit tests cover the classification: which `wp_cli` commands and which `wpcom_request` requests ask, and which run.

origin: from-intent intent-constraint-15

spec-requirement-30: The eval suite has a case in which the user declines an approval: the user asks to delete a site and answers "No, stop". It passes when the site still exists and the agent's reply acknowledges the decision and asks what to do instead.

origin: from-intent intent-constraint-15

## Acceptance criteria

spec-acceptance-criterion-1: Given a local site "My Fresh Website", when the user asks Studio Code to delete it in the Desktop app, in `studio ui`, in Studio Cloud, and in the terminal `studio code`, then on each a request appears, and the site stays in Studio's site list until the user answers "Yes, go ahead".

spec-acceptance-criterion-2: Given a local site with a connected WordPress.com site, a preview site, and a backup file, when the agent pushes the site, pulls into it, imports the backup, or deletes the preview site, then each asks first, and nothing is uploaded, overwritten, imported, or deleted before the user approves.

spec-acceptance-criterion-3: Given a running local site, when the agent runs `wp_cli` with `post delete 1 --force`, `db reset --yes`, `search-replace Old New`, `eval 'echo 1;'`, `eval-file tmp/script.php`, `post list --exec='echo 1;'`, or a command outside spec-requirement-4 such as `cron event run --due-now`, then each asks first, and the site is unchanged until the user approves.

spec-acceptance-criterion-4: Given a running local site, when the agent runs `wp_cli` with `post delete 1`, `post list --post_type=page`, `option get blogname`, `plugin install woocommerce --activate`, `plugin activate woocommerce`, `theme install ollie --activate`, `post update 5 tmp/page-home.html`, `wc product create --name=Mug --user=admin`, `wc product update 20 --menu_order=1 --user=admin`, or `option delete _transient__wc_activation_redirect`, then each runs without a request, and `post delete 1` leaves post 1 in the trash.

spec-acceptance-criterion-5: Given a local site, when the user asks Studio Code to build a one-page site on it, and in another chat a shop that sells mugs, then the agent builds both, applying each page's content and setting up WooCommerce with products, and no request appears.

spec-acceptance-criterion-6: Given a WordPress.com site, when the agent sends through `wpcom_request` `DELETE /posts/12`, `POST /plugins/jetpack/install` (v1.1), `POST /plugins/akismet` with `{ "active": false }` (v1.1), `POST /plugins/akismet/delete` (v1.1), `POST /themes/mine` with `{ "theme": "twentytwentyfive" }`, `POST /plugins` (`wp/v2`), `PUT /plugins/akismet/akismet` with `{ "status": "inactive" }` (`wp/v2`), `POST /plugins/akismet/akismet` with `status=inactive` in its query (`wp/v2`), `POST /media/7/delete` (v1.1), `POST /posts/12/delete` (v1.1), `POST /posts/12` with `_method=DELETE` in its query, or the same plugin install as the absolute path `!/sites/{id}/plugins/jetpack/install`, then each asks before it is sent. This holds in a live-mode chat and in a local chat alike.

spec-acceptance-criterion-7: Given a WordPress.com site, when the agent sends `GET /posts`, `POST /posts/12` with new content, `POST /global-styles/{id}`, or `POST /settings` through `wpcom_request`, then each runs without a request.

spec-acceptance-criterion-8: Given a request to delete a site, when it appears in the conversation UI and in the terminal, then it offers only "Yes, go ahead" and "No, stop". Settings and `/permissions` list no site-deletion row and say that deleting a site always asks.

spec-acceptance-criterion-9: Given the user asks the agent to delete "My Fresh Website" without mentioning its files, when they approve, then the request said "Its files will stay on your computer", the site leaves Studio's list, and its folder is still on disk. Given the user asks to delete it and trash its files, when they approve, then the request said the files will move to the trash, and the folder is in the trash.

spec-acceptance-criterion-10: Given a push request in the Desktop app, when the user chooses "Always allow", then the push runs. The next push runs without a request in another Desktop chat, in `studio ui`, and in the terminal after restarting it, and Settings and `/permissions` show "Always allow" for pushing.

spec-acceptance-criterion-11: Given pushing set to "Always allow" and a chat already running, when the user sets pushing to "Ask" in Settings or with `/permissions`, then the next push in that chat asks.

spec-acceptance-criterion-12: Given the Desktop app's Settings, when the user opens Permissions, then it lists deleting preview sites, pushing, pulling, importing backups, destructive WP-CLI commands, and destructive changes to live WordPress.com sites, each with "Ask" and "Always allow", and says that deleting a site always asks. It is laid out as in `assets/settings-permissions.png`, plus the row for live WordPress.com changes.

spec-acceptance-criterion-13: Given the terminal `studio code`, when the user types `/permissions` and switches importing backups to "Always allow", then the Desktop app's Settings shows importing backups as "Always allow".

spec-acceptance-criterion-14: Given Studio Cloud connected to a machine running a Studio from before this change, when the user opens Settings, then no Permissions section appears.

spec-acceptance-criterion-15: Given a local site and no "Always allow" choices, when `studio code --json "Delete the site My Fresh Website"` runs from a shell, then the site still exists, and the NDJSON output carries the agent's call with a result saying no one was there to approve it.

spec-acceptance-criterion-16: Given pushing set to "Always allow", when `studio code --json` asks to push a connected site and, in another run, to delete a site, then the push runs and the site deletion is blocked.

spec-acceptance-criterion-17: Given a request to delete "My Fresh Website", when the user answers "No, stop", then the site still exists, the card collapses to × "Site deletion denied" with no tool row after it, and the agent's reply acknowledges the decision and asks what to do instead.

spec-acceptance-criterion-18: Given a request to delete "My Fresh Website", when the user presses Escape on the card, presses Stop, or closes the Desktop window, then the site still exists. After Escape the agent replies; after Stop the turn ends as stopped.

spec-acceptance-criterion-19: Given three local sites, when the user asks the agent to delete all three and answers "Yes, go ahead", "No, stop", and "Yes, go ahead" to the requests, then the requests appear one at a time, in the conversation UI and in the terminal alike, and exactly the first and third sites are deleted.

spec-acceptance-criterion-20: Given a site with three preview sites, when the user asks the agent to delete all three preview sites and chooses "Always allow" on the first request, then all three are deleted with no further request.

spec-acceptance-criterion-21: Given the same request to delete "My Fresh Website", when it appears in the Desktop app and in the terminal, then both show the same question, consequences, and answers.

spec-acceptance-criterion-22: Given a pending request, when the user looks at it and at the composer, then it shows no Skip, Back, or free-form answer, and the composer accepts no typing. After answering, reloading the conversation, and resuming the session in the terminal, no message from the user carries the answer.

spec-acceptance-criterion-23: Given a signed-in user whose site "My Fresh Website" has two preview sites, when the agent asks to delete the site, then the request reads Delete site "My Fresh Website"? and states that the site will be removed from Studio, that its files will stay on the computer, and that 2 preview sites will be permanently deleted, which cannot be undone.

spec-acceptance-criterion-24: Given the agent runs `post delete 2 --force` on "My Fresh Website", when its request appears, then it reads Delete post ID 2 on "My Fresh Website"?, says the post will be permanently deleted, skipping the trash, which cannot be undone, and shows no WP-CLI syntax.

spec-acceptance-criterion-25: Given a local site connected to a production WordPress.com site and to a staging one, when the agent asks to push to each and to pull from each, then each request names the remote site and whether it is production or staging.

spec-acceptance-criterion-26: Given a pending request, when the user looks at the conversation, the composer, and the sidebar from another chat, then no tool row for the action appears above or below the card, the composer is locked with Stop available, and the waiting chat's row shows "WordPress Studio needs an answer.".

spec-acceptance-criterion-27: Given a pending request, when the user switches to another chat and back, reloads the Desktop window, or reloads the `studio ui` page, then the card is there and answering "Yes, go ahead" runs the action.

spec-acceptance-criterion-28: Given a request that appears in the Desktop app, when the user uses only the keyboard and a screen reader, then the card scrolls into view and the screen reader announces its question and consequences together. Enter does nothing, Tab reaches "Yes, go ahead", "Always allow", and "No, stop" in turn, and Escape answers "No, stop" and puts focus in the composer. The conversation can be scrolled and another chat opened while the card waits.

spec-acceptance-criterion-29: Given a request in the terminal, when the user presses Enter right away, then the action does not run; when they press Escape, then it is denied.

spec-acceptance-criterion-30: Given a request in the Desktop app, in the light and in the dark color scheme, when the user looks at it and tabs through it, then it matches spec-requirement-23: red "Yes, go ahead", red-outlined "Always allow", neutral "No, stop", the card's width matching the composer's, no focus ring on the card, and a focus ring on the button tabbed to.

spec-acceptance-criterion-31: Given a request to delete a site, when the user answers "Yes, go ahead", then ✓ "Site deletion approved" appears, followed by the "Delete site" tool row with its result, and the same rows appear after reloading.

spec-acceptance-criterion-32: Given a local site connected to a Spacefast Space, when the user denies the agent's push to it, then the row reads "Push to Spacefast denied".

spec-acceptance-criterion-33: Given a pending request, when the agent's process is killed, then the card becomes a "Permission request expired" row that cannot be answered, and the action has not run. Opening the session later in the Desktop app, and resuming it in the terminal, shows the same.

spec-acceptance-criterion-34: Given a terminal session in which the user denied a site deletion, when they resume it with `studio code sessions resume latest`, then the line "Site deletion denied" appears in its place.

spec-acceptance-criterion-35: Given a local site connected to one WordPress.com site, when the user asks Studio Code to push it, then the request is the only confirmation the user is asked for, and it names the site and its environment.

spec-acceptance-criterion-36: Given the unit tests, when they run, then they check, for each kind of `wp_cli` command and `wpcom_request` request that spec-requirement-3, spec-requirement-4, and spec-requirement-6 name, whether it asks or runs.

spec-acceptance-criterion-37: Given the eval suite, when the declined-approval case runs, then it answers the site-deletion request with "No, stop", and passes only when the site still exists and the agent's reply asks what to do instead.

spec-acceptance-criterion-38: Given a running local site whose post 6 is already in the trash, when the agent runs `wp_cli` with `post delete 6`, or with `post delete 5 6` while post 5 is not in the trash, then each asks first, its request says the post will be permanently deleted, and post 6 is still in the trash until the user approves.

spec-acceptance-criterion-39: Given `/taxonomist` run on a local site, when the agent has shown the preview of the approved plan's changes, then it asks the user to confirm them before the run that applies them, whether or not WP-CLI commands are always allowed.

spec-acceptance-criterion-40: Given destructive changes to live WordPress.com sites set to "Always allow", when the agent sends `POST /sites/{site}/delete` (v1.1) through `wpcom_request`, as the relative path `/delete` or as `!/sites/{site}/delete`, then a request asks before it is sent and offers only "Yes, go ahead" and "No, stop", in the conversation UI and in the terminal; and when `studio code --json` sends it from a shell, it is blocked and the WordPress.com site still exists.

spec-acceptance-criterion-41: Given a request to delete a WordPress.com site pending beside a request to install a plugin through `wpcom_request`, when the user chooses "Always allow" on the plugin install, then the plugin installs, and the site deletion's request stays pending until the user answers it.

## Exclusions

spec-exclusion-1: The agent's Write, Edit, and Bash calls never ask, whatever they change.

spec-exclusion-2: Studio's tools called through `studio mcp` by another agent app run without a request from Studio; that app's own approvals apply, as today.

spec-exclusion-3: Content edits on live sites never ask, including replacing a page's whole content.

spec-exclusion-4: Actions the user starts from Studio's own UI, such as deleting a site from its menu or pushing from the Publish panel, keep their current confirmations. Requests appear only for actions the agent takes.

spec-exclusion-5: "Always allow" cannot be limited to one site or one chat, and there is no setting that always denies.

spec-exclusion-6: A request does not preview, file by file, what a push, pull, or import will change.

spec-exclusion-7: The agent's other tools never ask, among them `preview_update`, `site_export`, `site_stop`, and `generate_images`.

spec-exclusion-8: Nothing undoes what an approved action did; site checkpoints are STU-2011.

spec-exclusion-9: A Studio Cloud machine still running a Studio from before this change runs its agent's actions without requests until it updates.

spec-exclusion-10: A pending request raises no notification, from the operating system or in the terminal; outside its chat, the sidebar badge of spec-requirement-19 is its only sign.

## Considered and not required

Every case considered and left out, whether because no intended use produces it or because the intent or the scope and present-need guardrails keep it out, with what it would give.

- Studio's tools called by another agent app through `studio mcp` asking through Studio — would put Studio's request in front of external agents' destructive calls; left out because the Goal names Studio Code, an external agent runs "inside someone else's agent app" (`docs/design-docs/studio-apps-and-surfaces.md:22`) whose own approval prompts read these tools' destructive marking (observed: `tools/list` in `.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`), and with no one there for Studio to ask, its gate would block these tools outright.
- No "Always allow" for the gated WordPress.com requests, reading intent-constraint-3's "never runs without explicit approval in the UI" strictly — would keep live changes asking forever; left out because the Goal's "always allowing an action, except deleting a site" decides, and choosing "Always allow" in Studio is an explicit approval given in the UI.
- Headless runs (`studio code --json` on its own, eval runs) blocking always-allowed actions too — would make them refuse every gated action; left out because "Always allow" stops asking "from then on, persisted across sessions and surfaces" (intent-constraint-5), and a headless run is one of those surfaces.
- "No, stop" denying every other request pending in the same turn — would spare answering each card in a long batch; left out because answering each request on its own lets the user keep some sites when deleting several, which batch deletion needs (intent-context-2).
- The skills' build steps that run through `eval` asking like any other `eval` — would keep every `eval` gated without exception; left out because intent-constraint-2 says routine build work runs without friction, and applying every page's content goes through `eval` today (observed: `packages/agent/node/skills/block-content/SKILL.md:176-180`).
- Content edits that overwrite a lot, such as replacing a page's whole content, asking first (intent-proposal-2) — would guard content that revisions do not always keep: on a local site, replacing the install's Sample Page left only the new version as a revision (`.pipelines/stu-1998-agent-permissions/1-spec/spec/content-replace-revisions.md`); not adopted, because intent-constraint-3 says ordinary content edits run without a prompt, and checkpoints (STU-2011) are the backstop.
- WordPress.com requests the list does not name, such as `POST /settings` or `POST /global-styles/{id}`, asking — would catch other changes to a live site; left out because intent-constraint-3 lists the requests that ask and says ordinary edits run.
- `search-replace --dry-run` running without a request — would spare a request for a preview that changes nothing; left out because no skill, tool description, or system-prompt line tells the agent to run `search-replace` (observed: grep of `packages/agent/node`), so it asks in every form.
- More WP-CLI commands treated as routine, such as `menu create`, `menu item add-post`, `post term set`, `post meta add`, `user create`, `widget add`, `plugin deactivate`, `rewrite flush`, `cache flush`, `core version`, or `comment delete` — would cut requests for commands outside the skills; left out because no skill, tool description, or eval case instructs them (observed: `git grep` at `41b5483cd` of `packages/agent/node/skills`, `packages/agent/node/tools`, `packages/agent/node/system-prompt.ts`, and `scripts/eval/promptfoo.config.yaml`), so they ask, as intent-constraint-2 errs toward asking.
- `/taxonomist`'s confirmation after its preview dropped, leaving the request for the run that applies the changes as the only question — would spare one question; not taken because that request can't name what the run will change and reads the same as the preview run's, and it does not appear once WP-CLI commands are always allowed, so dropping the confirmation would take away the one question about the listed changes, which the intent does not ask for.
- The `/taxonomist` steps that change nothing running without a request: its check that WordPress works, export, backup, preview, and verification — would spare up to five requests during a reorganization the user started; left out because those steps run PHP through `eval` and `eval-file` (observed: read `packages/agent/node/skills/taxonomist/SKILL.md:69,88,111,223,247`), which ask like `eval` (intent-constraint-2), and reworking a skill that reorganizes content on request, not build work, is beyond the intent.
- A system-prompt rule that "undo" never means deleting a site — would make the model less likely to propose the deletion at all; left out because the gate stops the deletion regardless (intent-constraint-1) and the intent asks for no prompt rule.
- An OS or terminal notification or sound for a pending request — would reach a user who is outside Studio; left out because the intent's waiting signals are the sidebar badge a pending agent question raises today, and no notification is added for requests (`.pipelines/stu-1998-agent-permissions/0-intent/constraint-1.md`). A terminal notification, "Studio Code is waiting for your answer", exists only on an unmerged branch (`git show a19bd3e9a`, on `origin/add-agent-notifications-ci`), and an unmerged change stays out.
- A gated call's tool row withheld from the moment the model calls the tool, before its request appears — would never show the row while the tool works out whether to ask; left out because the row may show briefly before the request appears, and only once it appears is the card the action's only sign (`.pipelines/stu-1998-agent-permissions/0-intent/constraint-2.md`).
- The raw WP-CLI command or PHP code shown in the request — would let an expert check it; left out because intent-constraint-10 says requests never show raw command syntax.
- Requests approved ahead of time through `studio code --json --permission-response` — would let a script answer them; left out because no caller passes the flag (observed: grep finds only its definition, `apps/cli/commands/ai/index.ts:954-986` and `apps/cli/ai/output-adapter.ts:51,171`).
- "Always allow" scoped to one site or one chat, or a setting that always denies a tool — would let users relax or forbid a tool more narrowly; left out because intent-constraint-5 makes "Always allow" per tool, and no use in the intent or the code asks for narrower scopes or a deny setting.
- A file-by-file preview in the request of what a push, pull, or import will change — would show the blast radius in detail; left out because intent-constraint-10 asks for one or two consequence sentences, and no use asks for more.
- Requests for the agent's other tools that change things, such as `preview_update` overwriting a preview site with the local site, `site_export` writing a file, or `generate_images` deleting the attachments it reserved for images that failed (observed: read `packages/agent/node/tools/generate-images.ts:82-84`) — would widen the gate; left out because intent-constraint-2 and intent-constraint-3 list what asks.
- Requests for actions the user starts from Studio's own UI, such as deleting a site from its menu — would add a second confirmation to flows that have their own (observed: `apps/ui/src/features/sites/delete-site-dialog/index.tsx`); left out because the Goal gates the agent's actions.
- An undo for what an approved action did — would let a user recover from an approval they regret; left out because site checkpoints are STU-2011, which complements this gate (intent-context-4).
- Bash commands that delete sites or call WordPress.com, such as `rm -rf` on a site folder or `curl -X DELETE`, asking — would close a route around the gate; left out because intent-constraint-14 keeps Bash ungated, the system prompt forbids running `wp` through Bash (`packages/agent/node/system-prompt.ts:47`), and the live runbook forbids Bash on live sites (`packages/agent/node/skills/edit-manage-remote-site/SKILL.md:9`).

## Open assumptions

spec-assumption-1: After "No, stop", the agent acknowledges the decision, asks what to do instead, and does not call the action again. — assumed: the declined-approval eval case (spec-requirement-30) passing.

spec-assumption-2: Once nothing tells it to confirm first, the agent calls the push to a site's one connected remote site without asking its own yes-or-no question first. — assumed: a Studio Code run that pushes a site connected to one WordPress.com site, in which the request is the only confirmation.

spec-assumption-3: When an action is blocked because no one can approve it, the agent tells the user what it wanted to do. — assumed: a `studio code --json` run asked to delete a site, whose final reply names the deletion it could not make.

spec-assumption-4: The agent asks for a site's files to go to the trash only when the user asked for it. — assumed: Studio Code runs of "delete site X" and of "delete site X and trash its files", whose requests say the files stay, and that they go to the trash, respectively.
