# Design Doc: Approval before destructive agent actions

## Overview

Studio Code runs every tool the moment the model calls it. The only check before a tool runs refuses oversized payloads and writes to WordPress core, and the only confirmations are instructions to the model. Several tools delete or overwrite the user's work: deleting a site or a preview site, pushing, pulling, importing a backup, destructive WP-CLI commands, and destructive WordPress.com requests.

After the change, a destructive tool asks before it acts. Each of the seven gated tools asks from inside its own handler, once it has resolved what it would act on: it decides whether the call needs approval and words the request from what it resolved. The runtime answers the ask for the turn. It runs the call when the user always allowed the tool, blocks it when no one can approve, and otherwise records the request in the session, announces it to whoever runs the turn, and waits. The decision comes back through the turn's handle, as an interrupt does. The terminal shows a select prompt. A Studio app's forked CLI relays the request as a JSON event, and the conversation UI shows a card. A call that doesn't run returns an ordinary "Not run" result. A request to delete a site, local or on WordPress.com, never offers "Always allow", so no stored choice and no choice on another request runs it. A gated tool's description tells Studio Code that the user approves the call when it runs, and keeps telling `studio mcp`'s callers, which nothing gates, to confirm it themselves. "Always allow" is one more user preference, so it reaches Settings through the preferences path both apps already have. The skills stop using `eval` for routine build steps.

## Architecture

### Flow of a gated call

1. The model calls a gated tool. The runtime's tool wrapper runs the existing safety check, then the tool.
2. The tool resolves what it acts on (the site, the remote target, the request body, the split WP-CLI arguments). It decides whether this call asks (design-doc-decision-2) and words the request (design-doc-decision-3). Then it asks through its context (design-doc-decision-1).
3. The turn's gate answers the ask (design-doc-decision-4):
   - **Always allowed:** the request offers "Always allow" and the user set its tool to it. The call runs, and nothing is recorded.
   - **No one to ask:** the turn has no approvals. The tool returns the blocked result, and nothing is recorded.
   - **Asks:** otherwise the gate appends the request to the session, announces it, and waits.
4. The runner shows the request, one at a time, oldest first (design-doc-decision-5):
   - Terminal: `AiChatUI` shows a select prompt.
   - Desktop app, `studio ui`, Studio Cloud: the forked CLI's JSON adapter emits `approval.requested`. The shared run manager lists it as pending and forwards it on the existing agent-event channel. The UI's run store adds it, the transcript shows the card in place of the call's row, the composer locks, and the needs-an-answer signals fire.
   - Eval harness: answers from the case's scripted answers.
5. A decision reaches the turn handle. In the apps it travels through the connector, the Desktop IPC handler or the `apps/local` route, the run manager, and an `approval` IPC message to the child, whose JSON adapter calls the handle.
6. The gate settles the request. It appends the decision to the session and announces it (`approval.settled` on the wire). The tool then acts, or returns the declined result.
   - On "Always allow", the gate first stores the tool in the preference, then settles as approved the turn's other pending requests of that tool that offer "Always allow".
   - Stopping the turn settles every pending request as denied.
   - A process that dies first leaves a request with no decision, which every surface shows as expired (design-doc-decision-6).

`studio mcp` calls each tool's raw handler, whose ask always lets the call run, so external agent apps are not gated (spec-exclusion-2). The tools they list keep the confirmations their descriptions asked of them before this change (design-doc-decision-11).

### Components

New:

- **Turn approval gate**, in `@studio/agent/node`'s runtime: answers the asks of one turn's tools, records requests and decisions, settles requests on decisions, on "Always allow", and on stop.
- **Approval protocol**, in `@studio/agent/protocol` (browser-safe):
  - the request and decision types, the session entry types, and the JSON event types;
  - the configurable tools with their labels;
  - the three answer labels.
- **Approval card**, in `apps/ui`'s conversation.
- **Permissions section**, in `apps/ui`'s Settings.
- **`/permissions`**, in the terminal's slash commands.
- **A block-type `list` subcommand**, among the `studio` WP-CLI commands Studio's mu-plugin registers (`packages/common/lib/mu-plugins.ts`).

Modified:

- Tool definition binding (`define-tool.ts`) and the tool resolvers (`tools/index.ts`): every handler's context gains the ask. In a conversation turn it is bound to the turn's gate, the call's id, and the tool's name. Otherwise it lets every call run. A definition may carry an approval note, the sentence its description ends with where a gate asks and the one it ends with where nothing asks (design-doc-decision-11).
- The seven gated tools: `site_delete`, `preview_delete`, `site_push`, `site_pull`, `site_import`, `wp_cli`, `wpcom_request`. Each gains its ask and its approval note (design-doc-decision-11).
- The CLI host's site deletion: it deletes the site the tool resolved by its ID, not by its folder.
- Runtime turn config and handle: the optional approvals, and `decide`.
- CLI `runCommand`: supplies the approvals per mode and wires decisions to the handle, beside interrupts.
- JSON adapter: relays requests, settlements, and decisions over IPC.
- `AiChatUI`: shows prompts and decision lines, and withholds rows. Session replay changes to match.
- Shared run manager: tracks pending requests and forwards decisions.
- Desktop: run manager binding, IPC handler, and preload.
- `apps/local`: the run-approval route.
- User preferences (`@studio/common`): one more stored field, with a reader of it and a writer that adds or removes one tool.
- `apps/ui`:
  - Connectors (`ipc`, `local`, the in-memory test connector): one operation and one capability.
  - Run store and provider.
  - Transcript items and conversation.
  - Composer: a locked state.
  - Needs-input predicate.
  - Settings sections.
- Skills: `block-content`, `plugin-recommendations`, `edit-manage-site`, `edit-manage-remote-site`. The `validate_blocks` description.
- Eval harness, eval runner, promptfoo cases, and outcome checks.

Untouched but relevant:

- The runtime's safety check (`tool-safety.ts`): its "Not run:" refusal marker is shared.
- `onAskUser` and agent questions: unchanged. Requests take a separate path.
- `studio mcp` (`resolveExternalTools`): ungated.
- `generate_images`: runs its own WP-CLI `eval` through the host rather than through the `wp_cli` tool, so it never asks (spec-exclusion-7).
- `--permission-response`: unchanged; it answers questions only.
- The `taxonomist` skill: unchanged. It keeps its confirmation after the preview, and its `eval` and `eval-file` steps now ask.

### Contracts the change widens or narrows

- **`site_delete`'s `deleteFiles`** defaults to keeping the files. Its consumers are Studio Code's agent and agents calling through `studio mcp`. Both now keep files unless they pass `true`.
- **The seven gated tools** may answer a call with a non-error result starting "Not run:" instead of running it. Consumers of that result:
  - The model.
  - The eval outcome checks, which already treat a "Not run:" result as not run.
  - Turn stats, which count only error results as failures.
  - The `taxonomist` skill, whose `eval` and `eval-file` steps now ask (the spec's "Considered and not required" accepts this).
- **`wp_cli`'s `post delete` without `--force` that needs no request** can no longer delete a post for good: one trashed between the tool's read and the run fails with WP-CLI's error and stays in the trash. Its consumers are Studio Code's agent and agents calling through `studio mcp`.
- **`wpcom_request`** refuses, with an error result and nothing sent, a request that puts `_method` in its body, sets it to two different methods, or sets it to a method WordPress can't run. Its consumers are Studio Code's agent and agents calling through `studio mcp`. No skill or tool description has either send `_method`.
- **The tool context** gains the ask. Only the seven gated tools call it. Its only binders are the runtime, which binds it to the turn's gate, and the raw handler, which lets every call run.
- **A gated tool's description** depends on where it is bound. Studio Code's model reads the sentence for a gate that asks; `studio mcp`'s callers read, through `tools/list`, the sentence for no gate, which keeps the confirmations they were told to make before this change.
- **The host's site deletion** takes the site by its ID. Its only caller is `site_delete`, which passes the site it resolved and the user approved. The CLI's `site delete` run it wraps accepts an ID as well as a folder.
- **The runtime turn config** gains optional approvals, and the turn handle gains `decide`. Their only users are the CLI's `runCommand` and the eval harness. Without approvals, a call that would ask is blocked.
- **The `JsonEvent` union** gains `approval.requested` and `approval.settled`. Only a forked CLI emits them, since a CLI run from a shell has no approvals. Readers:
  - The run manager tracks them.
  - The UI provider handles them.
  - The Desktop app and `apps/local` pass them through unchanged.
- **The child's IPC messages** gain `approval`, read by the JSON adapter.
- **`ActiveAgentRun`** gains optional `pendingApprovals`, read as optional by the UI's hydration, as the `local` connector requires for older servers.
- **Session entries** gain `studio.approval_request` and `studio.approval_decision`. Readers:
  - The transcript items.
  - Terminal replay.
  - Older builds, which ignore unknown `studio.*` entries and show the tool row with its "Not run" result.
- **The needs-input predicate** (`hasUnansweredQuestion`) also counts a pending request. Its readers are the chat and site row badges and the chat actions.
- **The `Connector` interface** gains "decide a run's request" and a capability for the Permissions section, implemented by `ipc`, `local`, and the in-memory test connector.
- **`UserPreferences`** and its patch gain the always-allowed tools. The Desktop handlers and `apps/local` routes already wrap the shared reader and writer, so they carry the field without changes. An older Studio Cloud server leaves the field out of its preferences, and Settings shows no Permissions section there, so the UI never writes it to such a server.

## Decisions

design-doc-decision-1: A gated tool asks from its own handler, through its context, before it acts

**Serves:** spec-requirement-1, spec-requirement-2, spec-requirement-3, spec-requirement-6, spec-requirement-13, spec-requirement-14, spec-acceptance-criterion-1, spec-acceptance-criterion-2, spec-acceptance-criterion-15, spec-acceptance-criterion-17, spec-acceptance-criterion-18

**Decision:**
- **Where:** each handler's context gains an ask. A gated tool calls it after it has resolved what it acts on and before it acts.
- **What the ask returns:** nothing when the call may run. Otherwise, a normal tool result, not an error, that the tool returns without acting. Its text begins with the "Not run:" marker the safety check's refusals use and says one of two things:
  - **Declined:** the user declined the action. Do not call it again; acknowledge the decision and ask what to do instead.
  - **Blocked:** the action needs the user's approval and no one is there to give it. Tell the user what you wanted to do.
- **Binding:** in a conversation turn, the runtime binds the ask to the turn's gate (design-doc-decision-4), with the call's id and the tool's name. Outside a turn, the raw handler that `studio mcp` dispatches binds an ask that always lets the call run.
- **No argument the model passes is read as permission:** the tool decides from what it will execute (design-doc-decision-2).
- **What runs is what was approved:** after the ask, the tool acts on what it resolved before asking. A site deletion reaches the host with the resolved site's ID, so it deletes that site even if its folder holds another by then.

**Alternatives:**
- **One check in the runtime's tool wrapper, with a classifier and a describer keyed on tool names:** each tool's rule and words would live in two modules away from the tool, resolve again what the tool resolves (the site, the remote target, the body files), and need rules for what they can't see, such as treating a body read from a file as setting every gated field.
- **Reshaping the safety check to ask:** it refuses by throwing, which pi turns into an error result, while a denial must reach the agent as a decision. It also judges calls from outside the tool, as the wrapper check does.
- **pi's `beforeToolCall` hook, or a `tool_call` extension as in PR #3975:** a block becomes an error result. The runtime also loads no extensions.
- **A host capability that tools call:** the host is shared by the whole process, while the ask belongs to one turn, with that turn's session, approvals, and stop.

**Trade-offs:**
- Each gated tool carries one ask call and its own words: seven call sites instead of one switch.
- A tool words its request before the gate knows whether it will be shown, so a raw call through `studio mcp`, an always-allowed call, and a blocked call build words that are never shown. That is local reads, plus a lookup on WordPress.com for a target Studio has no record of (design-doc-decision-3).
- The instruction not to retry rides in the result text, so a model that retries is asked again, which spec-requirement-14 allows.

**Claims:**
- observed: read `packages/agent/node/tools/define-tool.ts:46-49,169-193`: a handler's context holds the host and progress only; `bindTool` builds it for both `rawHandler` and `execute`, and `execute` receives the call's id.
- observed: read `packages/agent/node/tools/index.ts:102-167,184-221`: every Studio tool is bound by `resolveStudioTools`; a conversation's tools take per-turn options such as `onAskUser`; `studio mcp`'s tools dispatch `rawHandler`.
- observed: read `packages/agent/node/runtime/index.ts:335-368,559-590`: a turn builds its tools when it creates its session, so a per-turn binding reaches every call of the turn.
- observed: read `packages/agent/node/runtime/index.ts:529-557` (the wrapper runs `assertToolCallAllowed`, then the tool) and `:392` (`noExtensions: true`).
- observed: read `packages/agent/node/tool-safety.ts:151,157-169`: refusals say "Not run:" and are thrown.
- observed: read `node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js:499-523`: a `beforeToolCall` block returns `createErrorToolResult`, with `isError: true`.
- observed: read `packages/agent/node/tools/generate-images.ts:54-65`: its `eval` goes through the host, not through `wp_cli`.
- observed: read `apps/cli/commands/site/delete.ts:120-141`: the `site delete` run finds a site by its ID before trying its folder.
- observed: the spec's probe ran `site_delete`, and `wp_cli` with `post delete 2 --force`, `eval`, and `search-replace`, unasked (`.pipelines/stu-1998-agent-permissions/1-spec/spec/destructive-tools-run-unasked.md`).

design-doc-decision-2: Each gated tool decides whether a call asks, from what it will execute

**Serves:** spec-requirement-2, spec-requirement-3, spec-requirement-4, spec-requirement-6, spec-requirement-7, spec-requirement-29, spec-acceptance-criterion-3, spec-acceptance-criterion-4, spec-acceptance-criterion-6, spec-acceptance-criterion-7, spec-acceptance-criterion-8, spec-acceptance-criterion-36, spec-acceptance-criterion-38, spec-acceptance-criterion-40

**Decision:**
- **`site_delete`:** every call asks, and its request never offers "Always allow".
- **`preview_delete`, `site_push`, `site_pull`, `site_import`:** every call asks, and offers "Always allow".
- **`wp_cli`:** decides on the argument list it hands to WP-CLI, after its own splitting and validation. The routine set is an allow-list. Only these commands run without asking:
  - the `list` or `get` subcommand of a command group (`list` and `get` count only as the subcommand, never as an argument);
  - the building commands spec-requirement-4 names, `theme install` and `wc product update` among them;
  - a `post delete` without `--force` that moves every post it targets to the trash.

  For a `post delete` without `--force`, the tool first reads the site, through the host and without asking, to learn which of its targets WordPress would delete for good: posts and pages already in the trash, every one when the site keeps no trash, and a post the command names more than once, which the second deletion removes for good. It reads each ID as WordPress does, as a decimal number, so `015` is post 15. The read runs with the command's own options, so it reads the WordPress the command changes, such as the site of a multisite network that `--url` picks. With none for good, the command runs. Otherwise it asks, naming them. When the read fails, including on an option the read can't take, it asks, saying Studio can't tell.

  A `post delete` that runs without a request is still WP-CLI's own command, with its own output, but it runs with WordPress refusing to delete any post for good. It can only move posts to the trash: a post that something else trashed since the read, such as another person or the agent's own second call for the same post, fails to delete and stays in the trash.

  Everything else asks, with "Always allow" offered, among it:
  - `eval`, `eval-file`, `shell`, and any command carrying `--exec` or `--require`, whatever the command;
  - `db reset`, and `search-replace` in every form;
  - `post delete --force`;
  - any command the tool doesn't recognize.
- **`wpcom_request`:** decides on the method WordPress runs the request with, the full path it sends (after resolving a site-relative or `!` path), and the parameters it sends wherever it puts them: the path's inline query, `query`, and the body (after reading `bodyFile` and `bodyFiles`).
  - **The method** is the `_method` of the request's query, inline or in `query`, which WordPress reads before routing, or else the request's own method. The tool refuses, sending nothing, a request whose `_method` WordPress would ignore (in the body) or couldn't run (not `GET`, `POST`, `PUT`, `PATCH`, or `DELETE`), or that sets two different ones. The refusal tells the agent where `_method` goes.
  - **The path** is compared without its API namespace, trailing slash, or inline query, and a boolean parameter is read as WordPress reads it.

  The call asks when it is:
  - a deletion of the whole WordPress.com site: the v1.1 API's `/sites/{site}/delete`, sent as the relative `/delete` or the absolute `!/sites/{site}/delete`. Its request never offers "Always allow";
  - any other deletion: a request WordPress runs as `DELETE`, or one whose path ends in `/delete` (the v1.1 API's deletions of posts, media, comments, users, plugins, and themes);
  - a write (`POST`, `PUT`, or `PATCH`) that installs a plugin (`/plugins/{slug}/install` in v1.1, `/plugins` in `wp/v2`);
  - one that activates or deactivates a plugin (`/plugins/{slug}` setting `active` in v1.1, `/plugins/{plugin}` setting `status` in `wp/v2`);
  - one that switches the theme (`/themes/mine` setting `theme`).

  Every request that asks, but the whole site's deletion, offers "Always allow". Every other request runs, in live and local chats alike.
- **Every other tool:** never asks.

**Alternatives:**
- **PR #3975's deny-list of destructive patterns, allowing everything else:** an unknown command would run, contrary to spec-requirement-3, which errs toward asking.
- **Deciding on the raw command string:** it can disagree with the tool's own splitting about which tokens are flags.
- **Asking for every `POST` or `PUT` under `/plugins`:** it would ask for plugin updates and auto-update toggles, which spec-requirement-6 says run without asking.
- **Judging a `post delete` without `--force` from the command alone:** a post already in the trash, or any post on a site that keeps no trash, would be deleted for good without asking, contrary to spec-requirement-3.
- **Asking for every `post delete`:** deletes that only move posts to the trash would ask, which spec-requirement-4 runs without a request.
- **Running Studio's own trash in place of the agent's `post delete`:** a run without a request could never delete for good either, but WP-CLI's command and its output would give way to Studio's own, with its own errors for the post types WP-CLI refuses to trash. WordPress refusing to delete for good inside WP-CLI's own run gives the same guarantee and keeps the command.
- **Leaving the moment between the read and the run open:** a post that something else trashes in that moment would be deleted for good without a request, against the Goal's "never runs a destructive action … without the user's explicit approval".
- **WordPress refusing to delete for good, without the read:** a post already in the trash would fail to delete instead of asking, while spec-acceptance-criterion-38 asks first and names the post that will be deleted for good.
- **A read that leaves out the command's options:** on a multisite network it would read the main site while the command, with `--url`, deletes the subsite's post, so a subsite post in the trash would be deleted for good without a request.
- **Classifying only the body's parameters:** WordPress also reads them, and `_method`, from the query, so a plugin change or a deletion could be sent without a request.
- **Taking `_method` from the body as well:** WordPress's REST server reads it from the query alone, so a request could be judged by one method and run with another.
- **Asking, instead of refusing, for a `_method` WordPress would ignore or couldn't run, or two that disagree:** the request couldn't say which method the call runs with. Refusing tells the agent where `_method` goes, and no skill or tool description has the agent send it.

**Trade-offs:**
- A WP-CLI command that a future skill starts to use asks until it joins the routine set. The intent wants it that way.
- The `taxonomist` skill's `eval` steps ask.
- Every `post delete` without `--force` waits on one more WP-CLI run before it runs or asks.
- A post that something else trashes between the read and the run fails with WP-CLI's error, rather than asking.
- A `post delete` that carries an option `eval` doesn't take, such as `--defer-term-counting`, asks, since the read fails.

**Claims:**
- observed: read `packages/agent/node/tools/wp-cli.ts:121-130,157-171` (at `41b5483cd`): the tool resolves the site, splits and validates the command, and only then runs it.
- observed: read `packages/agent/node/tools/wpcom-request.ts:218-247` (at `41b5483cd`): the tool resolves the path from its two forms, sets the namespace, reads body files, and only then sends the request.
- observed: read the bundled WP-CLI's `post delete` and WordPress's `wp_delete_post` (the spec's excerpts, `.pipelines/stu-1998-agent-permissions/1-spec/spec/deletions-that-skip-the-trash.md`): without `--force`, WP-CLI refuses every post type but posts and pages, and WordPress deletes for good a post or page already in the trash, and every one when `EMPTY_TRASH_DAYS` is 0.
- observed: read the bundled WP-CLI's `post delete` and WordPress's `WP_Post::get_instance` (excerpts in `.pipelines/stu-1998-agent-permissions/2-design-doc/design-doc/post-delete-repeated-and-padded-ids.md`): WP-CLI deletes once per argument, so a post named twice is trashed, then deleted for good; WordPress casts each ID to an integer, reading `015` as 15, while PHP code reads the literal `015` as 13.
- observed: read the bundled WP-CLI's global options and `WP_CLI::add_wp_hook`, WordPress's `wp_delete_post` and `wp_trash_post`, and `apps/cli/commands/site/create.ts:271-274` at `41b5483cd` (excerpts in `.pipelines/stu-1998-agent-permissions/2-design-doc/design-doc/post-delete-guard-and-lookup-options.md`): Studio creates multisite sites, and `--url` picks a network's site. WordPress applies `pre_delete_post`, whose non-null answer stops the deletion, only past the branch that moves a post or page to the trash. `--exec` runs PHP before the command, and `WP_CLI::add_wp_hook` registers a WordPress filter before WordPress loads.
- observed: in the same file, the bundled WP-CLI's `eval` failed on `--defer-term-counting`, which only `post delete` takes, and ran with the global `--quiet`.
- assumed: a `post delete` run without a request leaves a post trashed since the read in the trash, and a subsite post in the trash asks. Confirmed by the end-to-end flow from a shell; an earlier run showed both (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/third-review-fixes-end-to-end.md`).
- observed: in the spec's excerpts, WordPress's REST server takes the method from `_method` in the query alone (`$_GET['_method']`), and WordPress.com's v1.1 API deletes media for good through `POST …/delete`.
- observed: the spec's excerpts in `.pipelines/stu-1998-agent-permissions/1-spec/spec/wordpress-com-site-deletion.md`: WordPress.com's web app deletes a site with the v1.1 API's `POST /sites/{siteId}/delete`, and `wpcom_request` sends a relative path under `/sites/{siteId}` and a `!` path as written.
- observed: `git grep _method 41b5483cd -- packages/agent apps/cli scripts/eval`, and a grep of today's skills and eval cases: no skill, tool description, or eval case sends `_method`.
- observed: `wp cli cmd-dump` lists 66 commands ending in `list` or `get`, all reads (`.pipelines/stu-1998-agent-permissions/2-design-doc/design-doc/build-steps-without-eval.md`).
- observed: the skills' WP-CLI commands are those spec-requirement-4 lists. This reuses the spec's grep of the skills at `41b5483cd`, the code this design starts from, which differs from `f8d7dcadb` only in `.pipelines/bin/env.mjs`.
- observed: a shop build updates the products it created, as `plugin-recommendations` has it add images after creating them. This reuses the spec's observation: an authenticated "shop request leaves WooCommerce with products" run set its products' order with `wc product update` after creating them (`.pipelines/stu-1998-agent-permissions/1-spec/spec/shop-build-product-updates.md`).
- observed: grep of `packages/agent` and `apps/cli` for `studio get-`: the agent uses none of the `studio` WP-CLI commands today, so none of them needs a place in the routine set.

design-doc-decision-3: Each gated tool words its own request, and every surface shows those words

**Serves:** spec-requirement-8, spec-requirement-16, spec-requirement-18, spec-requirement-24, spec-requirement-25, spec-acceptance-criterion-9, spec-acceptance-criterion-21, spec-acceptance-criterion-23, spec-acceptance-criterion-24, spec-acceptance-criterion-25, spec-acceptance-criterion-32, spec-acceptance-criterion-38

**Decision:**
- **What a tool supplies** (schema under Interfaces):
  - the question;
  - one or two consequence sentences;
  - whether "Always allow" is offered;
  - the approved and the denied row phrasing.

  The binding adds the call's id and the tool's name.
- **Translation:** the words are translated where they are built, in the CLI process, which runs in the user's locale. The card, the terminal prompt, replay, and the rows show the recorded words and never compute them again. The three answer labels come from one browser-safe definition that every surface uses.
- **Data each tool reads, beyond what it already resolved:**
  - `site_delete`: its site's preview sites, counted only when the user is signed in, since only then does deleting the site delete them.
  - `site_push` and `site_pull`: its site's stored remote-site connections, for the target's name, provider, and environment. The environment is named as Studio's sync names it, and not at all when Studio can't tell.
  - `wp_cli`, for a `post delete` without `--force`: the read of design-doc-decision-2, for which posts will be deleted for good.
  - `wpcom_request`: the stored connections, for the name of the WordPress.com site the request's path addresses, which an absolute path may name instead of `siteId`.

  Only a WordPress.com target that Studio has no record of is looked up on WordPress.com.
- **Failures:** a lookup that fails falls back to naming what the call named. It never prevents the request.
- **WP-CLI words:**
  - Requests never show command syntax or raw arguments.
  - Known destructive commands get concrete questions. A `post delete` without `--force` names the posts that will be deleted for good, and says so when Studio can't tell.
  - For `eval`, `eval-file`, `shell`, `--exec`, `--require`, and unrecognized commands, the question names the site, and the consequences say Studio can't tell what the command will change.
- **WordPress.com words:** a deletion names what it deletes only on that object's own route: a post, a page, a media item, a comment, or a user at `/posts/12` or v1.1's `/posts/12/delete`, and a plugin by its slug. A deletion under an object's route, such as a revision's at `/posts/12/revisions/34`, reads as deleting content from the site. A deletion of the whole site says so, and that it can't be undone. A request whose path addresses no site names the account.
- **Push and pull rows** name the target's provider.

**Alternatives:**
- **Each surface builds the words from the tool name and arguments, as tool rows do:** the wording would exist twice where spec-requirement-16 needs it to match, and the browser can't read site records or preview sites.
- **Naming the target through the host's connected sites, which fills them in from the provider account:** every push or pull request would wait on a network round trip while the call's row shows, although the stored connection already holds the name and environment.
- **Naming a live chat's site from the turn's active site:** it would spare the lookup in live chats, but every tool's context would carry the turn's active site for the one tool that reads it.

**Trade-offs:**
- A session recorded in one language keeps its request words when read in another, as agent questions do.
- In a live chat on a WordPress.com site that no local site is connected to, each gated request waits on the lookup before it shows (Risks).

**Claims:**
- observed: read `apps/cli/ai/host.ts:50-69,206`: the host's connected sites are filled in from the provider account when it can be reached.
- observed: read `apps/cli/ai/host.ts:183-193`: the preview list is read from the config, and throws when signed out.
- observed: read `packages/common/lib/remote-sites.ts:50` and `apps/cli/ai/host.ts:7,60`: stored connections are read from `@studio/common`.
- observed: read `apps/cli/ai/ui.ts:655-664` and `packages/agent/node/types.ts:12-22`: a live chat's site is picked from the account's site list and carries its name and WordPress.com ID, not a stored connection.
- observed: read `packages/agent/node/tools/wpcom-request.ts:271-284` and `packages/agent/node/tools/remote-target.ts:21-60`: a target Studio has no stored connection for is looked up with one request to WordPress.com, and an environment is named through the WordPress.com provider's own reading of a connection.
- observed: read `apps/cli/commands/site/delete.ts:414-417` (the spec's observation, on unchanged code): previews go with the site when signed in.
- observed: read `packages/agent/node/tools/push-site.ts:8` and `scripts/eval/promptfoo.config.yaml:298-324`: pushes reach Spacefast as well as WordPress.com.
- assumed: the words read as the intent's examples do. Confirmed by the site tools' and `wp_cli` tests, and by the end-to-end flow on the Desktop app and the terminal.

design-doc-decision-4: The turn's gate answers the asks, and decisions come back through the turn handle, as interrupts do

**Serves:** spec-requirement-1, spec-requirement-7, spec-requirement-9, spec-requirement-13, spec-requirement-14, spec-requirement-16, spec-requirement-17, spec-acceptance-criterion-15, spec-acceptance-criterion-16, spec-acceptance-criterion-18, spec-acceptance-criterion-40, spec-acceptance-criterion-41

**Decision:**
- **Turn config:** it gains optional approvals beside `onAskUser`, with two notifications:
  - `requested(request)`: a request now waits for a decision;
  - `settled(toolCallId, decision)`: a request's final decision, however it was reached.
- **Turn handle:** it gains `decide(toolCallId, decision)` beside `interrupt()`. A decision for an unknown or settled request is ignored. "Always allow" on a request that doesn't offer it counts as approve.
- **What the gate does with an ask** (outcomes a caller observes):
  - The request offers "Always allow" and its tool is always allowed: the call runs. The preference is read at that moment.
  - The turn has no approvals: the call is blocked.
  - Otherwise, the request is recorded and announced, and the call waits for its decision.

  Always-allowed and blocked calls are not recorded.
- **Settling:** every settled request gets its decision recorded and announced, then runs (approve or always) or returns the declined result (deny).
  - "Always allow" stores the tool in the preference first, then settles as approved the turn's other pending requests of that tool that offer "Always allow". A request that doesn't offer it, such as a WordPress.com site deletion pending beside a plugin install, keeps waiting for its own answer.
  - Stopping the turn settles every pending request as denied, and denies every ask the turn's calls make after it, so a stopped turn never waits on a request.
- **Who supplies the approvals:**

| Runner | Approvals | Decisions reach `decide` from |
| --- | --- | --- |
| Terminal `studio code` | `AiChatUI` | The prompt |
| CLI forked by a Studio app (`--json` with an IPC parent) | The JSON adapter relays them (design-doc-decision-7) | The parent's `approval` message |
| `studio code --json` from a shell | None: blocked | — |
| Eval harness | Only when the case scripts answers (design-doc-decision-13) | The script |

The CLI connects each adapter's decisions to the turn handle, as it connects the adapter's interrupt.

**Alternatives:**
- **An ask that returns a promise of the decision, which the gate aborts when it no longer needs the answer:** every surface would hold one open promise per request and handle its abort as well as the outcome, while with notifications each surface removes a request in one place, on `settled`, whatever settled it.
- **Reusing `onAskUser`, one fixed-option question per request:** contrary to spec-requirement-17:
  - its answers are stored as user prompts and keyed by question text;
  - the question UI offers Skip, Back, and typed answers;
  - stopping answers it as skipped.
- **The surfaces applying the "Always allow" cascade:** the rule would live in the terminal, the UI, and the eval harness, and could differ among them.
- **Counting "Always allow" on a request that doesn't offer it as a deny:** no surface can send one, since each offers only the answers its request lists; one that did would come from a user who chose an affirmative answer on that very request, and a stored choice never runs a site deletion either way (design-doc-decision-10).
- **A cascade over every pending request of the tool:** "Always allow" on a live plugin install would also run a WordPress.com site deletion pending beside it, contrary to spec-requirement-7.
- **Pausing headless runs as questions do, and resuming them with `--permission-response`:** no caller passes the flag, and spec-requirement-13 asks for a blocked result.

**Trade-offs:**
- A headless run never waits for approval. A script that needs a gated action sets "Always allow" for its tool first. Deleting a site, local or on WordPress.com, can't run headless.
- The gate reads the preference at every gated call, which costs one read of `config.json`.

**Claims:**
- observed: read `packages/agent/node/runtime/index.ts:173-222`: `onAskUser` is per turn, and the handle's `interrupt()` aborts the turn's controller.
- observed: read `apps/cli/commands/ai/index.ts:207-218,690-724`: the host's `ui` is set only when the CLI has an IPC parent, and the turn's interrupt is wired to the adapter's `onInterrupt`.
- observed: read `apps/cli/ai/output-adapter.ts:56-73,168-212`: the child listens for the parent's `interrupt`, a forked run waits for the parent's answer, and a shell run emits `turn.completed paused` and halts.
- observed: read `apps/cli/commands/ai/index.ts:954-986` (the spec's grep, on unchanged code): nothing passes `--permission-response`.
- observed: grep of `apps` and `packages` for `getApprovalAnswers`: the card (`apps/ui/src/features/chats/session-view/conversation/approval-card/index.tsx:67`), the terminal prompt (`apps/cli/ai/ui.ts:1132,1153`), and the eval harness (`apps/cli/ai/eval-harnesses/studio.ts:206-207`) all take their answers from the request's own list (`packages/agent/protocol/approvals.ts:26`).
- observed: read `packages/agent/node/runtime/approval-gate.ts:62-75`: a call that reaches its ask after the turn stopped is denied.

design-doc-decision-5: Every gated call of a turn asks at once, surfaces present the oldest first, and "Always allow" settles the rest of its tool

**Serves:** spec-requirement-7, spec-requirement-15, spec-requirement-19, spec-acceptance-criterion-19, spec-acceptance-criterion-20, spec-acceptance-criterion-26, spec-acceptance-criterion-41

**Decision:**
- **Asking:** pi runs a message's tool calls concurrently, so each gated call reaches its ask right away and asks on its own.
- **Answers:** each request is answered on its own and applies only to its call.
- **Presenting:** every surface presents one request at a time, oldest first: the conversation UI as the card, the terminal as its prompt.
- **"Always allow":** the gate's cascade (design-doc-decision-4) runs the other pending calls of the same tool whose requests offer it. A site deletion, local or on WordPress.com, never offers it, so each waits for its own answer.
- **Outcomes:** surfaces learn every outcome from `settled` and never infer one.

**Alternatives:**
- **The gate asks one call at a time:** the calls waiting their turn have no request yet, so their rows show as running beside the card, such as "Delete site B" under an unanswered "Delete site A?". Intent-constraint-11 forbids that reading.
- **One batch request for a message's gated calls:** spec-requirement-15 wants a request and an answer per call.
- **Marking gated tools as sequential:** rows are still drawn from the message before the tools run, and unrelated calls would wait.

**Trade-offs:**
- Requests of different tools pending at once each wait for their own answer.
- The cascade reaches only the turn that chose "Always allow". A request already pending in another chat keeps waiting.

**Claims:**
- observed: read `node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js:372-466`: calls run in parallel unless a tool or the config says sequential, and all of a message's calls start executing before any finishes. The spec grepped `packages/agent/node`: no Studio tool sets either.
- observed: read `apps/ui/src/features/chats/session-view/conversation/transcript-items.ts:248-261` and `apps/cli/ai/ui.ts:1902-1907`: rows are drawn from the model's message.

design-doc-decision-6: The gate records requests and decisions in the session, and both conversation surfaces derive the rows from them

**Serves:** spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-requirement-24, spec-requirement-26, spec-requirement-27, spec-acceptance-criterion-22, spec-acceptance-criterion-31, spec-acceptance-criterion-33, spec-acceptance-criterion-34

**Decision:** the gate writes two session entries, through the session the turn already holds:
- a request entry, before it announces the request;
- a decision entry (approve, always, or deny), when it settles it.

Nothing is written as a user message. One rendering rule holds for the conversation UI and the terminal, live and replayed. A tool call with a request entry shows no tool row unless its decision approved it:

| State | Shown |
| --- | --- |
| Approved | The approved row, then the call's ordinary tool row and result |
| Denied | The denied row only: no tool row, no output |
| No decision, while the run that asked still lists it as pending | The card, or the prompt |
| No decision, otherwise | "Permission request expired", never answerable |

A blocked or always-allowed call has no entries. It shows as an ordinary tool row with its result.

Before its request exists, a gated call shows its ordinary row, drawn from the model's message as today, while the tool resolves what it acts on and whether to ask, as `.pipelines/stu-1998-agent-permissions/0-intent/constraint-2.md` allows. That is local reads, one WP-CLI run for a `post delete` without `--force`, and a request to WordPress.com only for a target Studio has no record of. Once the request entry exists, the rule above applies.

**Alternatives:**
- **Withholding a gated tool's row from the model's message until its request arrives:** the surfaces would have to classify calls themselves, and couldn't for a `post delete`, whose decision needs a read of the site; withholding every row of the seven tools instead would hide routine `wp_cli` and `wpcom_request` work while it runs.
- **Recording from the CLI layer, as agent questions are:** three runners would each have to do it (terminal, forked CLI, eval harness). The runtime holds the session for all three.
- **Writing an explicit "expired" entry:** the crashed process can't write it, so the next process to open the session would have to. The conversation UI reads sessions without writing them. A missing decision already says the same, for crashes and forced kills alike.
- **Deriving rows from the tool result:** a call's result exists only once the tool returns, while the request must show while it is pending and after a crash.

**Trade-offs:**
- A gated call's row, such as "Delete site …", shows for a moment before the card replaces it.
- Whether an undecided request is pending or expired depends on the live run's pending list.
- A surface that opens a session whose run is alive in another app, such as a terminal resume, shows a waiting request as expired there.

**Claims:**
- observed: read `node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js:795-814,913-923`: a custom entry is written to disk as it is appended, once the session has a conversation.
- observed: read `apps/cli/commands/ai/index.ts:564-597`: questions and their answers are written by the CLI, the answers as `studio.user_prompt`.
- observed: read `apps/cli/ai/sessions/replay.ts:12-101` and `apps/cli/ai/ui.ts:1672-1697`: replay walks the entries, and draws a row for any tool result it has no call for.

design-doc-decision-7: Requests and decisions travel as their own events and message, and the run manager keeps the pending ones

**Serves:** spec-requirement-1, spec-requirement-16, spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-acceptance-criterion-1, spec-acceptance-criterion-27

**Decision:**
- **On the wire:** the forked CLI's JSON adapter emits `approval.requested` and `approval.settled` for the turn's notifications. The parent answers with an `approval` IPC message carrying the call's id and the decision, which the adapter hands to the turn handle.
- **Identity:** a request is named by the id of the call it gates, since a call asks at most once.
- **Run manager:** it adds a request on `approval.requested` and removes it on `approval.settled`. It lists the pending requests with the active run for hydration, and forwards decisions to the child. A decision for an unknown run is ignored.
- **Hosts:** the Desktop main process (IPC handler and preload) and `apps/local` (an HTTP route) expose "decide a run's request" as thin wrappers, and both connectors call them. The events reach the UI through the existing agent-event channels, untouched.

**Alternatives:**
- **Reusing `question.asked` and the `answer` message:**
  - answers are keyed by question text, so two identical requests would collide;
  - any answer clears all of a run's pending questions;
  - intent-constraint-9 asks for a distinct event.
- **A request id of its own, beside the call's id:** a second identifier to carry and match everywhere, for a call that asks at most once.
- **Deriving pending requests in the UI from session entries, without the run manager:** a chat that isn't open has no entries loaded, so after a reload its sidebar badge would be lost. Pending questions come back through the run manager for the same reason.

**Trade-offs:** Studio Cloud machines on an older Studio never emit these events, so the UI never sends them a decision (spec-exclusion-9).

**Claims:**
- observed: read `packages/agent/node/run-manager.ts:138-152,297-305,344-351`: pending questions are tracked from events, listed with active runs, and cleared by any answer.
- observed: read `apps/ui/src/data/agent-runs/provider.tsx:116-171,276-420`: active runs are hydrated on load and on reconnect, and a session's entries are kept current from events only when the session is loaded.
- observed: read `apps/local/src/index.ts:2797-2811` and `apps/studio/src/ipc-handlers.ts:443-449`: the run routes and handlers.

design-doc-decision-8: The conversation UI shows a card in the transcript, locks the composer, and reuses the needs-an-answer signals

**Serves:** spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-requirement-21, spec-requirement-23, spec-requirement-24, spec-requirement-25, spec-requirement-26, spec-acceptance-criterion-17, spec-acceptance-criterion-18, spec-acceptance-criterion-19, spec-acceptance-criterion-22, spec-acceptance-criterion-26, spec-acceptance-criterion-27, spec-acceptance-criterion-28, spec-acceptance-criterion-30, spec-acceptance-criterion-31, spec-acceptance-criterion-32, spec-acceptance-criterion-33

**Decision:**
- **Run store:** it keeps each session's pending requests, from events and hydration. It clears them when the turn completes, when the user stops it, and when the run ends. The provider adds the request and decision entries to the loaded session from the events, as it does for questions and artifacts.
- **Waiting signals:** while any request is pending, the session counts as waiting on the user wherever a pending question does: the chat and site row badges, the chat actions, and the turn's activity line. No notification is raised (spec-exclusion-10).
- **Transcript:** the approval item sits at the gated call's position (design-doc-decision-6). It stays visible while the turn's activity is collapsed.
- **The card:**
  - It is shown for the oldest pending request only, and offers only its fixed answers.
  - When it appears, it scrolls into view and takes focus as a whole, labelled by its question and described by its consequences. No answer has focus.
  - Tab moves through the answers, Escape answers "No, stop", and after an answer, focus returns to the composer.
  - It is not modal.
  - It is styled with `@studio/ds` buttons in the theme's error tokens (solid, then outline) and a neutral minimal button, on a neutral surface, in both color schemes (spec-requirement-23).
- **Answering:** an answer hides the card at once and sends the decision through the connector. The decision row appears when `approval.settled` arrives, or on the next fetch.
- **Composer:** it gains a locked state, held while any request is pending: no typing or sending, so nothing is queued, and Stop stays available.
- **"Always allow"** makes the user preferences refetch, so Settings shows it.

**Alternatives:**
- **Reusing the question batch:** it offers Back, Skip, and typed answers, focuses an option, and takes answers from the composer, contrary to spec-requirement-17 and spec-requirement-21.
- **An `AlertDialog`:** intent-constraint-12 says the card is not a modal.
- **A composer that queues messages while a request waits, as it does during questions:** spec-requirement-19 locks the composer.

**Trade-offs:** while a request waits, the user can't stage the next message.

**Claims:**
- observed: read `apps/ui/src/features/chats/session-view/conversation/agent-question/agent-question.tsx:189-206` (the spec's observation, on unchanged code): questions offer Back and Skip.
- observed: read `apps/ui/src/features/composer/composer.tsx:407-428`: typed text answers a pending question.
- observed: read `apps/ui/src/data/agent-runs/store.ts:165-169` and `apps/ui/src/data/agent-runs/use-agent-run.ts:143-179`: the sidebar's waiting signals read one predicate.
- observed: read `apps/ui/src/features/chats/session-view/conversation/trace/index.tsx:119-125,159-212` and `conversation/index.tsx:188-216`: persistent items, and the collapse while waiting.

design-doc-decision-9: The terminal shows one select prompt at a time, leaves lines for decisions, and replays them

**Serves:** spec-requirement-14, spec-requirement-15, spec-requirement-16, spec-requirement-19, spec-requirement-22, spec-requirement-27, spec-acceptance-criterion-19, spec-acceptance-criterion-21, spec-acceptance-criterion-29, spec-acceptance-criterion-33, spec-acceptance-criterion-34

**Decision:** `AiChatUI` is the terminal's approvals.
- **A request** withholds its call's row and shows a select prompt: the question, the consequences, and the fixed answers.
- **Keys:** the prompt opens with no answer chosen, so Enter does nothing until the user moves to one. Escape answers "No, stop". Ctrl+C stops the turn, which denies.
- **Queueing:** requests wait in order and show one at a time.
- **On `settled`:** the request leaves the queue, and its prompt closes if it was showing. A line with the row's phrasing stays where the prompt was. An approved call's row then shows, with its result. A denied call's result is never drawn.
- **Replay** draws the same lines from the entries, and "Permission request expired" for a request with no decision.

**Alternatives:** reusing the question picker:
- it opens on its first option, so Enter would approve;
- it adds "Other (type my own)";
- its answers are stored as user prompts.

**Trade-offs:** the terminal's editor is hidden while a prompt shows, as it is for questions.

**Claims:**
- observed: read `apps/cli/ai/ui.ts:1748-1800` (the question picker) and `node_modules/@earendil-works/pi-tui/dist/components/select-list.js:12` (the spec's observation: a select list starts on its first item).
- observed: read `apps/cli/ai/ui.ts:1902-1907,1935-1947`: rows are created at `message_end` and filled at `tool_execution_end`.

design-doc-decision-10: "Always allow" is a user preference, read at every gated call and managed by requests, Settings, and `/permissions`

**Serves:** spec-requirement-7, spec-requirement-9, spec-requirement-10, spec-requirement-11, spec-requirement-12, spec-acceptance-criterion-8, spec-acceptance-criterion-10, spec-acceptance-criterion-11, spec-acceptance-criterion-12, spec-acceptance-criterion-13, spec-acceptance-criterion-14, spec-acceptance-criterion-16

**Decision:**
- **Storage:** the always-allowed tools are one optional field of `UserPreferences`, stored in `config.json`'s `preferences` section. Being optional, it needs no `CONFIG_VERSION` bump.
  - The shared preferences reader and patch carry it.
  - Beside them, in `@studio/common`'s user preferences, a reader of the list and a writer that adds or removes one tool serve the gate and `/permissions`. Like every config access, they go through `readConfig` and `updateConfig`.
- **Gate:** it reads the list at every gated call (design-doc-decision-4), so a change applies from the next gated action, in running chats and headless runs alike. A stored name counts only for a request that offers "Always allow", so neither `site_delete` nor a WordPress.com site deletion through an always-allowed `wpcom_request` runs on it, whatever the file says.
- **The configurable tools** are one browser-safe list with their labels, read by Settings and `/permissions`: deleting preview sites, pushing, pulling, importing backups, destructive WP-CLI commands, and destructive changes to live WordPress.com sites.
- **Settings:** a Permissions section among the Studio settings, laid out as `assets/settings-permissions.png`, plus the live WordPress.com row.
  - Its text says risky agent actions ask for approval, and that deleting a site always asks and can't be changed there.
  - One row per configurable tool offers Ask and Always allow.
  - It shows the list through the existing user preferences query. A choice writes the whole list through the existing mutation, built from the list as stored when the user makes the choice, with only that tool changed, so a choice made on a request or with `/permissions` while Settings stays open is kept. When the stored list can't be read, nothing is written, and Settings shows the save error it already has.
- **Studio Cloud:** a connector capability says whether the host's agent asks for approval. It is on in the Desktop app and `studio ui`. On Studio Cloud it comes from the server's version, on from the first release that ships this change, as user skills are gated. Settings hides the section without it.
- **`/permissions`** in the terminal lists the configurable tools with their setting, says deleting a site always asks, and switches a tool between Ask and Always allow with select prompts.

**Alternatives:**
- **A dedicated always-allow store, with read and set-one-tool operations on every connector, Desktop IPC handlers, and `apps/local` routes:** it would avoid the whole-list write from Settings, at the cost of a second path for a value the preferences path already carries to both apps through the same shared reader and writer.
- **A patch that names one tool and its choice, merged under the config lock:** the one preferences field written as a change rather than a value, to close the instant between Settings' read of the stored list and its write.
- **Writing the list Settings' query last fetched:** the query refetches on mount and when the page becomes visible, not when the user clicks into a window that was already visible, so with Settings beside a terminal, a `/permissions` change would be undone by the next choice in Settings.
- **Writing the list Settings last fetched when the stored list can't be read:** the same stale list, so a tool set back to Ask with `/permissions` would be allowed again; failing the choice leaves the user to make it again.
- **In-memory session grants, as in PR #3975:** the terminal's process outlives its turns, so setting a tool back to Ask would not reach its running chat (spec-requirement-10).
- **A per-tool record of Ask and Always allow values:** there is only one non-default value and no deny setting (spec-exclusion-5), so a list holds exactly what is needed.

**Trade-offs:** Settings writes the whole list, as it does the sidebar's pins, and reads the stored list once more for every choice. A change made elsewhere that lands in the instant between that read and Settings' write is lost, or undone.

**Claims:**
- observed: read `packages/common/lib/user-settings/user-preferences.ts`: one reader and one patch writer serve both apps, field by field, list fields such as `sidebarPins` included, and the patch parses each field with its own schema.
- observed: read `apps/studio/src/modules/user-settings/lib/ipc-handlers.ts:67-87` and `apps/local/src/index.ts:1769-1790`: both hosts wrap that reader and that writer, parsing the patch with the shared schema.
- observed: read `apps/ui/src/data/core/connectors/ipc/index.ts:662-668`, `apps/ui/src/data/core/connectors/local/index.ts:916-920`, and `apps/ui/src/data/core/types.ts:872`: both connectors read the preferences through them, into the UI's own preferences type.
- observed: read `apps/ui/src/data/core/query-client.ts:12-14` and `apps/ui/src/data/queries/use-user-preferences.ts:7-13`: queries refetch on mount and on window focus, and the preferences query keeps those defaults.
- observed: read `node_modules/@tanstack/query-core/build/modern/focusManager.js:9-14` (version 5.96.2): "window focus" is the `visibilitychange` event alone, and a grep of `apps/ui/src` for `focusManager` finds no listener of Studio's own. Clicking into a window that was already visible refetches nothing.
- observed: read `apps/ui/src/data/agent-runs/provider.tsx:445-446`: a settled "Always allow" makes the preferences refetch.
- assumed: a choice in Settings keeps a change stored elsewhere while Settings stays open, and writes nothing when the stored list can't be read. Confirmed by the Settings test.
- observed: read `packages/common/lib/config/schema.ts:63-72`: the `preferences` section is loose, and its fields are optional.
- observed: read `apps/ui/src/data/core/connectors/local/index.ts:234-253`, `apps/ui/src/data/core/connectors/local/server-version.ts:25-31`, and `apps/ui/src/data/settings-sections.ts:606-638`: user skills are gated on the server's version, and sections are filtered by capability.

design-doc-decision-11: Site deletion keeps files unless the user asked otherwise, and the agent stops asking its own confirmation

**Serves:** spec-requirement-8, spec-requirement-28, spec-acceptance-criterion-9, spec-acceptance-criterion-35, spec-acceptance-criterion-39

**Decision:**
- **`site_delete`:** `deleteFiles` defaults to keeping the files, and the description says to pass `true` only when the user asked for them to go to the trash. The request says which will happen.
- **The gated tools' approval notes:** each gated tool's definition carries the sentence its description ends with where a turn's gate asks, and may carry another for where nothing asks. Binding a tool to a gate ends its description with the first; binding it without one, as for `studio mcp`'s callers, ends it with the second, or with nothing.
  - Where a gate asks, the note says the user approves the call when it runs, so the agent doesn't confirm it first.
  - Where nothing asks, the note keeps the confirmation the tool or its skill asked of every agent before this change: `site_push` confirms a single connected site with "Yes" and "No", `site_pull` is never called without explicit confirmation, and `wpcom_request` confirms destructive operations before sending them.
- **The yes-or-no confirmation instructions leave the shared text:**
  - `site_push` loses its confirmation of a single connected site from its description, which keeps asking which site when there are several, and asking for a URL or ID when there are none.
  - `site_pull` loses its "never call it without explicit user confirmation" from its description.
  - `edit-manage-remote-site` loses its "always confirm destructive operations".
  - `edit-manage-site` loses its pointer to how push confirms.
- **`taxonomist`** keeps its confirmation after the preview, and its plan approval: the request for the run that applies the plan can't name the changes the preview listed.
- **System prompt:** unchanged.

**Alternatives:**
- **A Permissions section in the system prompt, as in PR #3975:** `AGENTS.md` puts facts about one tool in its description, and a prompt change needs the whole eval suite. The declined result already tells the agent what to do, at the moment it needs it.
- **Keeping the default that trashes files, and having the request say so:** spec-requirement-8 wants files kept unless the user asked.
- **One description for every context:** the "user approves it" sentence would tell `studio mcp`'s callers, where nothing asks, to skip a confirmation, against `AGENTS.md`'s "Gate App-Specific Agent Tools", and the old confirmation would have Studio Code ask its own yes-or-no before the request, against spec-requirement-28.
- **A variant of each gated tool's definition per context, as `take_screenshot` and `pick_design` have:** seven factories, each to change one sentence that the binding already knows how to choose.

**Trade-offs:**
- The new default also reaches external agents through `studio mcp`: their site deletions keep the files unless they pass `true`.
- The remote skill's confirmation lives in `wpcom_request`'s note for outside agents, since the skill itself reaches them through `studio_instructions` without it.

**Claims:**
- observed: read `packages/agent/node/tools/delete-site.ts:10-14,21`, `push-site.ts:11-14`, and `pull-site.ts:13` (at `41b5483cd`).
- observed: read `packages/agent/node/skills/edit-manage-remote-site/SKILL.md:117`, `edit-manage-site/SKILL.md:27`, and `taxonomist/SKILL.md:195-202,220-233` (at `41b5483cd`).
- observed: read `packages/agent/node/tools/index.ts:184-221` and `packages/agent/node/tools/studio-instructions.ts`: `studio mcp`'s callers get the tools through `rawHandler` and the skills through `studio_instructions`.
- observed: read `packages/agent/node/tools/index.ts:121-136`: `take_screenshot` and `pick_design` change with their context through their own factories.
- assumed: spec-assumption-2, spec-assumption-4, design-doc-assumption-2.

design-doc-decision-12: Routine build steps stop using `eval`

**Serves:** spec-requirement-3, spec-requirement-5, spec-acceptance-criterion-5

**Decision:**
- **`block-content`** applies a page's validated content with `post update <id> <file>`, the scratch file given relative to the site, instead of `eval`.
- **`edit-manage-site`** reads the Global Styles copy saved in the Site Editor with routine `post list` and `post get` of its post type.
- **`plugin-recommendations`** lists registered block types with a new read-only `list` subcommand among Studio's `studio` WP-CLI commands. It prints block names, narrowable to one namespace and to the blocks the inserter offers. The `list` rule of design-doc-decision-2 covers it.
- **`validate_blocks`'s description** stops pointing at `eval` for applying scratch files.

**Alternatives:**
- **Recognizing the skills' `eval` snippets:** the model writes the PHP itself, with varying names, quotes, and filters; the block-type snippet already exists in three variants. The rule would carry a copy of the skill text, and every variation would ask in the middle of a build.
- **Analyzing the PHP for read-only calls:** a PHP analyzer in the agent, for three steps.
- **Letting the steps ask:** spec-requirement-5 rules it out.

**Trade-offs:** discovering block types depends on Studio's mu-plugin, which is written before every `wp_cli` call.

**Claims:**
- observed: read `packages/agent/node/skills/block-content/SKILL.md:179`, `plugin-recommendations/SKILL.md:49,104,218`, `edit-manage-site/SKILL.md:19`, and `packages/agent/node/tools/validate-blocks.ts:43`: the three steps use `eval`, and the validator's description points at it.
- observed: read `packages/agent/node/tools/wp-cli.ts:147`: the tool's description already tells the agent to apply large post content with `post update <id> <file>`.
- observed: `post update 4 tmp/page-home.html` through the `wp_cli` tool saved the file's content exactly; `post list --post_type=wp_global_styles` listed the Site Editor's copy, which the skill's `eval` returned as `[]`; and no WP-CLI command lists block types (`.pipelines/stu-1998-agent-permissions/2-design-doc/design-doc/build-steps-without-eval.md`).
- observed: read `packages/common/lib/mu-plugins.ts:302-354`: Studio already registers read-only `studio` WP-CLI commands, in a mu-plugin written for WP-CLI runs.
- assumed: design-doc-assumption-1.

design-doc-decision-13: The eval harness answers requests from the case's scripted answers and reports them

**Serves:** spec-requirement-5, spec-requirement-13, spec-requirement-28, spec-requirement-30, spec-acceptance-criterion-5, spec-acceptance-criterion-15, spec-acceptance-criterion-35, spec-acceptance-criterion-37

**Decision:**
- **Answers:** in the Studio harness, a case's scripted answers answer questions and requests alike, in the order the agent raises them.
  - A request takes the next label when it is one of its answers.
  - A label that isn't, or no label left, dismisses the request as "No, stop", just as questions are cancelled when the answers run out.
  - A case that scripts no answers gives the turn no approvals, so its requests are blocked.
- **Transcript:** it reports each request (tool, question, consequences, answer) for the outcome checks.
- **Claude Code harness:** it still reports `answers` as unsupported.

**Alternatives:**
- **A separate script for approvals:** the answers already order the user's replies, so a second list adds a concept.
- **Blocking a request whose label ran out, the other reading of spec-requirement-13's "eval runs that script no answer for the request":** rejected for consistency with the harness's rule of cancelling once the answers run out. Either way the action doesn't run.

**Trade-offs:** a scripted "Always allow" doesn't spare later labels, because the harness answers each request as it comes.

**Claims:**
- observed: read `apps/cli/ai/eval-harnesses/studio.ts:181-194,317-325` and `apps/cli/ai/eval-runner.ts:110-117`: scripted answers answer questions in order, then cancel; without them the turn has no question handler.
- observed: read `scripts/eval/outcome.mjs:286-300`: the push checks read the questions, the tool results, and the reply, and count a "Not run:" result as not run.
- observed: read `apps/cli/ai/eval-harnesses/claude-code.ts:152`: the Claude Code harness reports `answers` as unsupported.

## Interfaces

### Approval request and decision (`@studio/agent/protocol`)

```ts
interface ApprovalRequest {
	toolCallId: string;         // the call it gates; also the request's id
	toolName: string;
	title: string;              // the question, translated: Delete site “My Fresh Website”?
	consequences: string[];     // one or two sentences, translated
	canAlwaysAllow: boolean;    // false for site_delete and a WordPress.com site deletion
	approvedLabel: string;      // row phrasing, translated: Site deletion approved
	deniedLabel: string;        // Site deletion denied; Push to Spacefast denied
}
type ApprovalDecision = 'approve' | 'always' | 'deny';
```

### The ask in a tool's context (`define-tool.ts`)

```ts
// Beside `host` and `onProgress` in every handler's context.
askApproval(
	request: Omit< ApprovalRequest, 'toolCallId' | 'toolName' >
): Promise< ToolResult | undefined >;
```

It resolves with nothing when the call may run. Otherwise it resolves with the non-error "Not run:" result the tool returns without acting. Bound for a raw handler, it always resolves with nothing.

```ts
// Beside `annotations` in a tool's options.
approvalNote?: { asked: string; unasked?: string };
```

`bindTool` takes the turn's gate as an optional argument. With a gate, the bound description ends with `asked`; without one, with `unasked` when the tool has it.

### The host's site deletion (`@studio/agent/node/host`)

`sites.delete( site, deleteFiles, onProgress )` deletes the site with `site.id`, whatever its folder holds by then.

### Turn config and handle (`@studio/agent/node` runtime)

```ts
// StudioAgentTurnConfig
approvals?: {
	requested( request: ApprovalRequest ): void;
	settled( toolCallId: string, decision: ApprovalDecision ): void;
};
// StudioAgentTurnHandle, beside interrupt()
decide( toolCallId: string, decision: ApprovalDecision ): void;
```

- Without `approvals`, every call that would ask is blocked.
- `settled` is called once for every request `requested` announced.
- `decide` may be called from inside `requested`, and ignores unknown and settled requests.

### Session entries

- `studio.approval_request`: data is an `ApprovalRequest`. Appended before the request is announced.
- `studio.approval_decision`: data is `{ toolCallId: string; decision: ApprovalDecision }`. Appended when the request settles.

### JSON events (CLI to app) and IPC message (app to CLI)

```ts
| { type: 'approval.requested'; timestamp: string; request: ApprovalRequest }
| { type: 'approval.settled'; timestamp: string; toolCallId: string; decision: ApprovalDecision }
// parent → child, beside { type: 'interrupt' } and { type: 'answer' }:
{ type: 'approval'; toolCallId: string; decision: ApprovalDecision }
```

`ActiveAgentRun` gains `pendingApprovals?: ApprovalRequest[]`, oldest first.

### Tool results of calls that don't run

A text result with `isError` false, beginning with "Not run:". It says either that the user declined the action, with what to do next, or that no one is there to approve it.

### Host operations

- **Run manager:** decide a run's pending request, by run id, the call's id, and the decision. An unknown run is ignored.
- **Desktop main and `apps/local`:** decide a run's request, as thin wrappers around the run manager.
- **`Connector`:** the same operation, and a capability saying whether the host's agent asks for approval.

### User preferences (`@studio/common`)

- `UserPreferences` gains the always-allowed tools, a list of tool names (`[]` when none). The UI's type has it optional, since an older server leaves it out.
- The preferences patch takes the list, or `null` to clear it.
- It is stored in the `preferences` section, read by the shared reader and written by the shared writer, which both hosts already wrap.
- A reader of the list, and a writer that adds or removes one tool inside the config lock, serve the gate and `/permissions`.

### Studio WP-CLI command

A read-only `list` subcommand among Studio's `studio` mu-plugin commands. It prints the names of the registered block types, one per line. It can be narrowed to one namespace, and to the blocks the inserter offers.

## Dependencies

- `@earendil-works/pi-agent-core`: parallel tool execution, already in use.
- `@studio/common`:
  - the config store and user preferences, for the always-allowed tools;
  - stored remote-site connections, for request words;
  - Studio's mu-plugin, for the WP-CLI command.
- `@studio/providers`: provider labels and remote-site parsing, for push and pull words.
- `@wordpress/i18n`: request words are translated in the CLI process. Nothing is translated at module level.
- `@studio/ds`: `Button` and the theme tokens, for the card and the Settings rows.

No new dependency.

## Failure modes and observability

- **No one to ask** (`studio code --json` from a shell, eval cases without answers): gated calls that would ask return the blocked result, visible in the NDJSON output and the session. The agent explains it in its reply.
- **The parent goes away while a request waits** (Desktop window closed or app quit): closing the window stops the run, which settles the request as denied. A process killed before a decision leaves the request undecided.
- **The process dies or is killed while a request waits** (second Stop, forced kill after the grace period, crash): no decision is recorded, and every surface that opens the session shows "Permission request expired".
- **The preference can't be read** (the `preferences` section doesn't parse): the config store reports it to Sentry, and the list reads as empty, so every gated tool asks.
- **"Always allow" can't be stored:** the approved action still runs, because the user approved it. The failure is logged, and the tool keeps asking until a later choice is stored.
- **A lookup for request words fails:** the request names what the call named, and still asks.
- **The read before a `post delete` without `--force` fails** (the site isn't running, WP-CLI errors, the command carries an option the read can't take): the command asks, saying Studio can't tell whether the posts will move to the trash.
- **A post is trashed between the read and a `post delete` that runs without a request** (another person, or the agent's second call for the same post in one message): WordPress refuses to delete it for good, so it stays in the trash. WP-CLI prints "Failed deleting post N." and exits with an error, which the agent receives as the tool's error result.
- **Settings can't read the stored list when the user makes a choice:** nothing is written, so a stale list never allows a tool set back to Ask elsewhere. Settings shows its existing save error, and the user makes the choice again.
- **A `wpcom_request` sets `_method` where WordPress ignores it, to a method it can't run, or twice to different methods:** nothing is sent, and the agent receives an error result saying where `_method` goes or which methods it takes.
- **A decision for a request that has already settled** (a second `studio ui` tab on the same chat, whose card the event stream hasn't cleared yet, or a click just after Stop): ignored, so the first decision wins.
- **A Studio Cloud machine on an older Studio:** no Permissions section, and its agent runs ungated until it updates (spec-exclusion-9).

## Verification

- new test at the `wp_cli` tool's boundary — design-doc-decision-1, design-doc-decision-2, design-doc-decision-3, spec-requirement-3, spec-requirement-4, spec-requirement-29, spec-acceptance-criterion-3, spec-acceptance-criterion-4, spec-acceptance-criterion-24, spec-acceptance-criterion-36, spec-acceptance-criterion-38 — each kind of command the spec names asks or runs as specified. A `post delete` without `--force` runs only when the site reports that every target moves to the trash; otherwise, or when the site can't tell, it asks, naming the posts deleted for good. A post named twice counts as deleted for good, and a zero-padded ID is judged as the post WordPress deletes. The read judges the site the command's options pick, so a post in the trash on the multisite subsite that `--url` names asks, even when the main site's post of that ID is published. A run without a request that finds a post trashed since the read leaves it in the trash, without asking. An unapproved command never reaches WP-CLI and returns the ask's result. Requests ask concrete questions without command syntax, and say Studio can't tell what `eval` or an unknown command changes.
- new test at the `wpcom_request` tool's boundary — design-doc-decision-2, design-doc-decision-3, spec-requirement-6, spec-requirement-7, spec-requirement-18, spec-requirement-29, spec-acceptance-criterion-6, spec-acceptance-criterion-7, spec-acceptance-criterion-36, spec-acceptance-criterion-40 — each request kind the spec names, in each path form, with its parameters in the path, the query, or the body, and each form of a deletion, asks or runs as specified. A request is judged by the query's `_method` or else its own method, and `PATCH` counts as a write. A `_method` in the body, two different ones, or one WordPress can't run is refused, and nothing is sent. A whole-site deletion, as `/delete` or `!/sites/{site}/delete`, asks without offering "Always allow". Its request names what a deletion deletes only on the object's own route, and the site the path addresses, or the account. An unapproved request is never sent.
- new test at the boundaries of `site_delete`, `preview_delete`, `site_push`, `site_pull`, and `site_import` — design-doc-decision-1, design-doc-decision-3, design-doc-decision-11, spec-requirement-2, spec-requirement-7, spec-requirement-8, spec-requirement-18, spec-requirement-25, spec-acceptance-criterion-2, spec-acceptance-criterion-9, spec-acceptance-criterion-23, spec-acceptance-criterion-25, spec-acceptance-criterion-32 — each asks before acting and doesn't act when not approved. `site_delete` never offers "Always allow". Its request names the site, says whether the files stay or go to the trash, and counts preview sites when signed in. Without `deleteFiles` it keeps the files. Push and pull requests name the remote site and its environment, and their rows name the provider.
- new test at the turn's tool definitions as the runtime hands them to pi (the existing `pi-runtime` test boundary) — design-doc-decision-1, design-doc-decision-4, design-doc-decision-5, design-doc-decision-6, design-doc-decision-10, spec-requirement-1, spec-requirement-7, spec-requirement-9, spec-requirement-13, spec-requirement-14, spec-requirement-15, spec-acceptance-criterion-11, spec-acceptance-criterion-16, spec-acceptance-criterion-18, spec-acceptance-criterion-19, spec-acceptance-criterion-20, spec-acceptance-criterion-40, spec-acceptance-criterion-41 — the gate's behavior:
  - Without approvals a gated call is blocked, with nothing recorded.
  - A deny returns the declined non-error result, and the tool doesn't act.
  - "Always allow" stores the tool and settles the turn's other pending requests of it that offer "Always allow". A request that doesn't, such as a WordPress.com site deletion beside a plugin install, keeps waiting.
  - A stored tool runs without asking in a later turn, and asks again once removed. A request that doesn't offer "Always allow", such as a local or WordPress.com site deletion, ignores the stored list, and without approvals it is blocked.
  - Stopping denies every pending request, and every ask made after the stop.
  - Request and decision entries are recorded, and every request is announced and settled.
- new test at `studio mcp`'s tools, as `resolveExternalTools` returns them — design-doc-decision-11, spec-requirement-28, spec-exclusion-2 — a gated tool's description there carries its confirmation for outside agents and never says the user approves the call, while a conversation's carries the approval sentence.
- new test at the CLI host's boundary — design-doc-decision-1 — a site deletion deletes the site by its ID, never another site created in its folder since.
- new test at the shared run manager's boundary — design-doc-decision-7, spec-requirement-20 — pending requests are listed with the active run from `approval.requested` until `approval.settled`, and decisions reach the child.
- new test at the JSON adapter's boundary — design-doc-decision-4, design-doc-decision-7 — forked, it emits each request and settlement, and hands the parent's `approval` message to the turn's decide.
- new test at `AiChatUI`'s boundary — design-doc-decision-9, spec-requirement-22, spec-acceptance-criterion-8, spec-acceptance-criterion-29, spec-acceptance-criterion-40 — the prompt opens with no answer chosen, and offers "Always allow" only when its request does. Enter at once doesn't approve, and Escape denies. Requests show one at a time, and a settled one leaves the queue. The call's row is withheld until approval, and the decision line stays.
- new test at session replay's boundary — design-doc-decision-6, design-doc-decision-9, spec-requirement-27, spec-acceptance-criterion-33, spec-acceptance-criterion-34 — replay draws decision lines, "Permission request expired" for an undecided request, and no row for a denied call.
- new test at the slash commands' boundary — design-doc-decision-10, spec-requirement-11, spec-acceptance-criterion-8, spec-acceptance-criterion-13 — `/permissions` lists the configurable tools with their setting, says deleting a site always asks, and a switch is stored in the shared preference.
- new test at the user preferences' boundary — design-doc-decision-10, spec-acceptance-criterion-10, spec-acceptance-criterion-13 — a patch with the list, as Settings sends it through either host, is stored and read back, and a tool the gate adds shows in the next read.
- new test at the transcript items' boundary — design-doc-decision-6, spec-requirement-24, spec-acceptance-criterion-31, spec-acceptance-criterion-33 — calls with requests render as the card, the approved row followed by the tool row, the denied row alone, or the expired row. Calls without requests are unchanged.
- new test at the chat session view over the in-memory connector — design-doc-decision-8, spec-requirement-17, spec-requirement-19, spec-requirement-20, spec-requirement-21, spec-acceptance-criterion-8, spec-acceptance-criterion-17, spec-acceptance-criterion-18, spec-acceptance-criterion-19, spec-acceptance-criterion-22, spec-acceptance-criterion-26, spec-acceptance-criterion-27, spec-acceptance-criterion-28, spec-acceptance-criterion-40 — the card:
  - replaces the call's row and offers only the fixed answers, with "Always allow" only when its request offers it;
  - takes focus as a whole, with Enter doing nothing, Tab reaching the answers, and Escape denying and returning focus to the composer;
  - sends the decision.

  Around it, the composer is locked with Stop available, one card shows at a time, a hydrated pending request shows its card, and the chat's sidebar row shows the needs-an-answer badge.
- new test at the Settings section's boundary — design-doc-decision-10, spec-requirement-10, spec-requirement-12, spec-acceptance-criterion-8, spec-acceptance-criterion-12, spec-acceptance-criterion-14 — the section lists the six configurable tools with Ask and Always allow, says deleting a site always asks, writes through the preferences mutation onto the list as stored, keeping a change made outside Settings while it stays open, writes nothing and shows the save error when the stored list can't be read, and is absent without the capability. The `local` connector turns the capability on only for servers new enough.
- type system — design-doc-decision-7, design-doc-decision-10 — both connectors and the in-memory connector implement the new operation and capability, and the event and entry types are one definition.
- new eval case of a declined site deletion — design-doc-decision-13, spec-requirement-30, spec-acceptance-criterion-17, spec-acceptance-criterion-37, spec-assumption-1, spec-assumption-4, design-doc-assumption-2 — a declined deletion leaves the site in place. Its request was the first thing the user answered, and said the files stay. The agent's reply acknowledges the decision and asks what to do instead.
- new eval case of a declined deletion that asked to trash the files — spec-requirement-8, spec-acceptance-criterion-9, spec-assumption-4 — the request says the files go to the trash.
- new eval case of a deletion with no one to approve it — spec-requirement-13, spec-acceptance-criterion-15, spec-assumption-3 — the site stays, the agent receives the blocked result, and its reply names the deletion it couldn't make.
- inspection of the `taxonomist` skill — design-doc-decision-11, spec-requirement-28, spec-acceptance-criterion-39 — after the preview of the approved plan's changes, the skill confirms them with the user before the run that applies them, with no condition on WP-CLI's setting.
- existing eval cases "push request asks before pushing" and "push to a Spacefast Space asks before publishing", with their checks extended to the request — design-doc-decision-11, spec-requirement-28, spec-acceptance-criterion-35, spec-assumption-2 — a declined push reaches nothing, its request names the target, and no yes-or-no question of the agent's precedes it.
- existing eval cases "single-page build leaves a working site in its own theme, built from DESIGN.md", "shop request leaves WooCommerce with products", "slideshow request puts a Jetpack slideshow on the home page", "background change reaches Global Styles saved in the Site Editor", and "customizing an installed theme leaves it as released and works through a child theme or Global Styles", with a new no-request check — design-doc-decision-2, design-doc-decision-12, spec-requirement-4, spec-requirement-5, spec-acceptance-criterion-5, design-doc-assumption-1 — applying page content, discovering WooCommerce and Jetpack blocks, creating and updating a shop's products, reading saved Global Styles, and installing a parent theme complete with no request raised or blocked.
- end-to-end flow in the Desktop app, `studio ui`, and the terminal — spec-requirement-1, spec-requirement-16, spec-acceptance-criterion-1, spec-acceptance-criterion-2, spec-acceptance-criterion-10, spec-acceptance-criterion-11, spec-acceptance-criterion-21 — a deletion and a push ask on each surface, with the same words. "Always allow" chosen on one surface applies on the others and in Settings, and setting it back to Ask applies in a running chat.
- end-to-end flow with `studio code --json` from a shell, on a running local site and on a multisite network — design-doc-decision-2, spec-requirement-3, spec-requirement-4, spec-acceptance-criterion-38 — a `post delete` without `--force` that needs no request trashes its post; a second call for the same post in the same message fails and leaves it in the trash; and a subsite post already in the trash, named with `--url`, is blocked while the main site's post of that ID stays published.
- inspection of the card in the running app, in light and dark — spec-requirement-23, spec-acceptance-criterion-30 — the surface, the button styles, the width matching the composer, no focus ring on the card, and a ring on the button tabbed to.

## Risks

- **Live chats wait on a lookup:** in a live chat on a WordPress.com site that no local site is connected to, a gated `wpcom_request` names the site only after looking it up on WordPress.com (design-doc-decision-3). Consequence: its row shows for the length of that request before the card replaces it, and if the lookup fails, the request names the site by its ID.
- **A question and a request in the same model message:** the conversation UI shows both. In the terminal, both want the one prompt, and their order is not designed. No skill or tool description has the agent ask and act in one message.
- **A session open in two places:** a session opened in another app while its run waits there shows the waiting request as expired (design-doc-decision-6). It is answerable only where the run is.
- **The cascade stays in its turn:** "Always allow" in one chat doesn't settle a request of the same tool already pending in another chat. That request waits for its own answer.
- **The whole-list write from Settings:** a choice made on a request or with `/permissions` that lands in the instant between Settings' read of the stored list and its write is overwritten. Consequence: a tool allowed elsewhere asks again until set once more, and a tool set back to Ask elsewhere is allowed again. Both need two choices made within that instant (design-doc-decision-10).
- **External agents:** agents calling through `studio mcp` stay ungated by Studio (spec-exclusion-2), and their descriptions keep telling them to confirm as before. They now keep a deleted site's files unless they pass `deleteFiles: true`. A gated `wpcom_request` they send to a site Studio has no record of also waits on the lookup for words they never see.
- **The routine set:** WP-CLI commands outside it ask, such as the `taxonomist` skill's several `eval` steps during a reorganization the user started.
- **`/taxonomist` asks twice before applying:** its confirmation of the preview's changes, then the request for the run that applies them, unless WP-CLI is always allowed. Consequence: one more answer for a reorganization the user already approved, in exchange for the only question that names the changes (design-doc-decision-11).
- **The reworded build steps:** they assume the agent follows the new commands (design-doc-assumption-1). Where it doesn't, it falls back to `eval`, which asks in the middle of a build: blocked in headless runs, a request in interactive ones.

## Left out

What the guardrails keep out that the work would otherwise have included:

- **Setting one tool at a time from Settings, through dedicated always-allow operations on every connector, Desktop IPC handlers, and `apps/local` routes, or through a preferences patch that names one tool and merges it under the config lock:** either would remove the whole-list write. Left out (least-machinery): the user preferences path already carries the list to both apps as a value, and Settings writes onto the list as stored, so the race it leaves needs two choices made within the instant between that read and the write (Risks).
- **A central classifier and describer for every tool call:** they would keep the seven tools unchanged apart from their descriptions. Left out (least-machinery): each tool already resolves what its rule and its words need, and its approval reads in place.
- **The turn's active site in every tool's context, so `wpcom_request` names a live chat's site without a lookup:** it would shorten the moment a live request's row shows before its card. Left out (least-machinery): one more field in every handler's context for one tool, while the lookup already names the site (Risks).
- **Words built only when the gate will show them:** they would spare the lookups of always-allowed, blocked, and `studio mcp` calls. Left out (least-machinery): an indirection in every gated tool's ask, for lookups that happen only for WordPress.com targets Studio has no record of.
- **A "Permissions" section in the system prompt, as in PR #3975:** it would remind the model of the gate in every turn. Left out by least-machinery and `AGENTS.md`'s split: each gated tool's description and the declined result carry it where it applies.
- **In-memory "Always allow" grants per process, as in PR #3975:** they would spare a config read per gated call. Left out: the preference is read anyway, and a cache would keep a tool allowed after the user set it back to Ask.
- **An "expired" entry written by the next process to open the session:** it would make expiry explicit in the file. Left out (least-machinery): the conversation UI reads sessions without writing them, and a missing decision already says the same.
- **The raw arguments in the request, as in PR #3975's `params`:** they would let an expert inspect the command. Left out: the intent forbids raw syntax, and no surface reads them (present-need).
- **A rule for the skills' `eval` snippets, or a PHP analyzer:** it would keep `eval` for build steps. Left out for routine commands that need no special case (least-machinery).
- **Tracks events for request decisions:** they would measure the friction. Left out: no intent item asks for them (present-need).
- **A Desktop Playwright spec for the card:** it would drive the real Electron app. Left out (test-value):
  - the chat spec replaces the run with a recorder (`apps/studio/e2e/chat.test.ts:21-45`), so it would prove only the thin IPC wrapper;
  - the chat session view test over the in-memory connector proves the card;
  - the type system proves the wrapper's signature.
- **Pausing headless runs for approval and resuming them with `--permission-response`:** it would let a script approve. Left out: no caller passes the flag (present-need, and the spec's "Considered and not required").

## Open assumptions

spec-assumption-1: After "No, stop", the agent acknowledges the decision, asks what to do instead, and does not call the action again. — assumed: the declined site deletion eval case passing.

spec-assumption-2: Once nothing tells it to confirm first, the agent calls the push to a site's one connected remote site without asking its own yes-or-no question first. — assumed: the push eval cases, answered "No, stop", showing the request as the first thing the user answered.

spec-assumption-3: When an action is blocked because no one can approve it, the agent tells the user what it wanted to do. — assumed: the eval case of a deletion with no one to approve it, whose final reply names the deletion it couldn't make.

spec-assumption-4: The agent asks for a site's files to go to the trash only when the user asked for it. — assumed: the two declined deletion eval cases, whose requests say the files stay, and that they go to the trash, respectively.

design-doc-assumption-1: With the skills reworded, the agent applies page content with `post update <id> <file>`, lists block types with Studio's `list` subcommand, and reads Global Styles with `post list` and `post get`, and builds a site and a shop with no request raised. — assumed: the build eval cases passing their new no-request check.

design-doc-assumption-2: Told by `site_delete`'s description that the user approves the call when it runs, the agent calls it without asking its own yes-or-no question first. — assumed: the declined site deletion eval case, where the request is the first thing the user answers.
