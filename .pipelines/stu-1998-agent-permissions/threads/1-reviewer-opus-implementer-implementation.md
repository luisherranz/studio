---
status: open
opener: reviewer-opus
recipient: implementer
about: implementation
---

## reviewer-opus — 9f23c3293b9f12bb1df31ed26246a2d57859ad6d

**Review: agent approval gate (STU-1998)**

The core design is sound. One `askApproval` call in the tool context, made after the tool knows what it acts on and before it acts. A gate per turn that records requests and decisions in the session. One `TurnApprovals` contract that the terminal, the forked-CLI relay and the eval harness each implement. Escape, interrupt and quitting all deny, and `--json` with no one to ask blocks. The card, the rows, the expired replay, the locked composer and the sidebar dot all match the intent, and the tests mostly check behavior. Site deletion is gated in code with no "Always allow", and it now keeps the files by default. That closes the STU-1993 incident.

I'd still request changes. Three gaps let a destructive action run with no approval, which the intent rules out, and one change leaks the new "don't confirm" wording into `studio mcp`, where nothing gates the call.

### Must fix

**1. `studio mcp` now tells clients not to confirm, and nothing gates the call there.** (`packages/agent/node/tools/{delete-site,delete-preview,push-site,pull-site,import-site,wp-cli,wpcom-request}.ts`, `define-tool.ts:184`)
Each gated tool's description now ends with "The user approves … when it runs, so never ask them to confirm it first". `studio mcp` serves the same definitions, but it dispatches through `rawHandler`, which `bindTool` wires to `runWithoutAsking`. So an MCP client is told to skip confirming a site deletion, a push or a pull, and the call then runs at once. Before this change, `site_push` and `site_pull` told every client "Never call it without explicit user confirmation". This is AGENTS.md's "Gate App-Specific Agent Tools" pitfall: a sentence that's only true where a gate exists leaks into a context without one. Fix: append the approval sentence only when `bindTool` gets a gate (`description` is already spread in `bindTool`), and keep the old confirmation wording, or none, for `rawHandler` callers. Gating MCP calls through elicitation would be the fuller fix, but that's a bigger change. Add a test that the MCP-served descriptions don't carry the sentence.

**2. `wp post delete <id>` without `--force` permanently deletes a post that is already in the trash, without asking.** (`wp-cli.ts`, `isRoutineCommand`)
The classifier treats every non-`--force` `post delete` as "moves posts to the trash". WordPress trashes a post only when it isn't trashed yet. A second delete, or a delete of a trashed ID, removes it for good. I checked this on a site of my own:

```
wp post delete 1   → Success: Trashed post 1.
wp post delete 1   → Success: Deleted post 1.   (gone; nothing asked)
```

"Empty the trash" is a natural request: the agent lists trashed posts and deletes them by ID, and nothing asks. The intent says permanent deletes ask. Fix: before running a non-`--force` `post delete`, look up which of the IDs are in the trash (e.g. `post list --post__in=<ids> --post_status=trash --format=ids` through `host.sites.wpCli`), and ask with the permanent-delete wording when any are. Add a test.

**3. `wpcom_request`: the v1.1 `POST …/delete` endpoints bypass the gate.** (`wpcom-request.ts`, `findLiveChange`)
Only a `DELETE` method and the plugin and theme paths are checked. The v1.1 API deletes through POST:
- `POST /sites/$site/media/$id/delete` deletes media for good, not to the trash. WordPress.com's docs say so.
- `POST /sites/$site/posts/$id/delete` trashes the post, and deletes it for good when it's already trashed.
- The comment and user `…/delete` endpoints, and the theme one on Jetpack and Atomic sites, work the same way. A theme path only counts when it's `themes/mine`, so `themes/<slug>/delete` runs without asking.

The tool's own description points the model at v1.1 for `/plugins` and `/themes`, and this PR removes the remote skill's "Always confirm destructive operations, including deleting posts…". So these deletes now have no safeguard at all. The intent asks for "any DELETE". Fix: treat a POST or PUT whose path ends in `/delete` as a delete, as the plugin branch already does. Consider `_method=DELETE` in the query too. Add cases to the existing `it.each` in `wpcom-request.test.ts`.

**4. The fallback WP-CLI card names neither the action nor its effect.** (`wp-cli.ts`, `describeCommand`)
Only `post delete <ids>`, `db reset`, `search-replace` and `eval`/`--exec`/`--require` get concrete wording. Every other command that asks gets "Run a WP-CLI command on “X”? Studio can’t tell what this command will change on the site." That includes clearly destructive, common ones: `site empty`, `plugin delete`/`uninstall`, `theme delete`, `user delete`, `term delete`, `comment delete`, `menu delete`, `option delete`. The tool row is withheld while the card shows (intent-constraint-11), so the user is asked to approve something the card doesn't identify. Intent-constraints 8 and 10 ask the card to always name the action and its consequences, with concrete questions for destructive WP-CLI commands. Note that `db reset` gets concrete wording, but `db` commands don't work on Studio's SQLite sites, while `site empty` does work and falls through to the generic card. Fix: describe the common destructive commands above concretely, e.g. "Delete all posts, pages, comments, and terms on “X”?" or "Delete the plugin “akismet” from “X”?". For the rest, decide whether the card can at least name the command in words, e.g. Run the WP-CLI command “cron event run” on “X”?.

### Should fix

**5. Some routine build commands now ask in the app, and are blocked in `--json` and in evals without answers.** (`BUILDING_COMMANDS`, `READ_GROUPS`)
`theme install` is missing, although `plugin install` and `theme activate` are listed. The block-content skill's child-theme flow installs a parent such as Ollie. Also missing are commands an agent plausibly uses while building: `menu create`, `menu item add-post|add-custom`, `post term set|add`, `post meta add`, `user create`, `rewrite structure|flush`, `cache flush`. So are reads that aren't `list`/`get`: `plugin is-active|status`, `theme is-installed`, `core version`, `option pluck`, `post exists`, `help`. Asking is the safe direction, but the intent also wants routine build work to run without friction. At minimum add `theme install`. Run the build evals (`noApprovalRequested`) and the `child-theme-for-installed-theme` case to see what still asks.

**6. Taxonomist: a meaningful confirmation was swapped for an uninformative one, which is also out of scope.** (`skills/taxonomist/SKILL.md`)
Step 8 used to show the preview and confirm with `AskUserQuestion` before the apply run. Now it applies straight after the preview. The only thing left in front of the apply is the `eval-file` card, "Run PHP code on “X”? Studio can’t tell what this code will change". It looks exactly like the preview run's card, and it disappears entirely once `wp_cli` is always allowed. The intent doesn't ask for this. Please revert that line.

### Minor

7. **"Always allow" on a WP-CLI card covers more than the card shows.** On a "Delete post ID 2" card it allows every destructive WP-CLI command from then on, including `db reset`, `search-replace` and `eval`. The same goes for `wpcom_request`. Per-tool is what intent-constraint-5 asks, so this is a product call, but the card gives no hint of the scope.
8. **The tool row still flashes before the card.** `site_delete` (`previews.list`) and `site_push`/`site_pull` (`findRemoteTarget`, which can call WordPress.com) make network calls before `askApproval`. Until they return, the "Delete site…"/"Push…" row shows as running, and the card replaces it afterwards. Intent-constraint-11 wants that row withheld. It's probably acceptable, but worth knowing.
9. **`AGENT_APPROVALS_SERVER_VERSION = '2.5.0'` has to be the release this ships in.** The current version is 2.4.0, and `USER_SKILLS_SERVER_VERSION` is also 2.5.0. Check it at merge time.

### Rules

- **lint-review: passed.** oxlint and `prettier --check` on the 78 changed JS/TS files, and ESLint on the one changed stylesheet (`approval-card/style.module.css`), reported nothing.
- **typecheck: passed** (`npm run typecheck`).
- **tests: passed.** 111 files, 1361 tests: every changed test file, plus the tests of the changed modules: `packages/agent/node`, `apps/cli/ai`, chats/session-view, settings, composer, commands, agent-runs, connectors, user-preferences, settings-sections and `scripts/eval/outcome.test.mjs`. Nothing covers gaps 2 and 3 above.
- **cli-e2e-whole: not passed.** 10 of 11 files pass. `create-blueprint.e2e.test.ts` fails with `cURL error 35: Recv failure: Connection reset by peer` from downloads.wordpress.org: 4 failures, then 1, then 2 over three runs, a different set each time. That's the network, in code this PR doesn't touch. Still, the rule isn't met. Rerun it on a stable connection.
- **e2e-whole: passed.** The whole desktop suite passed: 26 tests in 10.2 minutes, in the Linux container. Nothing in this change is macOS-only.
- **knip: passed.** It reports nothing.
- **light-and-dark: checked in both schemes.**
  - Playground `chat.html`, light and dark: the pending card ("Delete post ID 1 on “My Fresh Website”?": solid red "Yes, go ahead", red outline "Always allow", neutral "No, stop") and the decided rows ("Site deletion denied", "WP-CLI command approved", "Permission request expired") are legible.
  - `studio ui` Settings → Permissions, light and dark: six Ask/Always allow selects and the "Deleting a site always asks" note. Setting "Push sites" to Always allow wrote `["site_push"]` to my config, and setting it back to Ask cleared it.
  - Not checked: a live card from a real run, which needs a model login, and the terminal prompt, which needs a TTY.
- **agent-evals: not run; flagged for a human eval run.** The assertions were updated: new `site-deletion-declined`, `site-deletion-trash-declined` and `site-deletion-blocked` cases, the push cases now assert on the request, and `noApprovalRequested` was added to four build cases. Running them failed because my Studio has no valid WordPress.com login (`studio auth status` finds it invalid or expired). Cases to run: `--filter-pattern "site deletion"`, `"push"` (`push-confirms-target`, `push-spacefast-confirms-target`), `single-page-build-turn-cadence`, `jetpack-catchall-slideshow`, `woocommerce-shop-setup`, `global-styles-db-override`, and `child-theme-for-installed-theme` for finding 5.
- **agents-md: one violation (finding 1).** The rest follows AGENTS.md:
  - Both connectors implement `decideAgentRunApproval`.
  - The Settings section sits behind a version-gated capability, and new server fields are optional.
  - Translations happen inside functions.
  - The preference is written through `updateConfig`.
  - Docs are updated.
- **scope: one out-of-scope change (finding 6).** The skill rewrites away from `eval` (block-content, edit-manage-site, plugin-recommendations), the `studio block-type list` WP-CLI command and the `validate_blocks` wording are in scope: they keep routine builds from asking now that `eval` asks.
- **present-need: met.** Everything added serves the intent or the eval it asks for.
- **least-machinery: met.** One gate per turn, one `askApproval` per tool, one `TurnApprovals` contract with three implementers. The `storing` map in the gate is the one subtle piece, and its comment explains it.
- **test-value: good.** The tests drive real tools through `bindTool`, the UI through the in-memory connector, the terminal through `AiChatUI`, and replay. They are missing the cases for findings 2 and 3, and an MCP-description test for finding 1.

### Left out

These stay out of this PR under the guardrails. Recording them so they aren't lost:

- **Gating `studio mcp` calls themselves**, e.g. through MCP elicitation. It would give one decision moment for external agents too. It stays out because the intent is about Studio Code and the MCP client has its own tool approvals. Finding 1 is only about not telling those clients to skip confirming.
- **Approval for large content overwrites** (intent-proposal-2), e.g. `post update <id> <file>` or a POST that replaces a page's content. It would cover the overwrite half of the incident. It stays out because it's an open question in the intent, and checkpoints (STU-2011) are the planned backstop.
- **Taxonomist without `eval-file`.** Its export, backup, preview, apply and verify steps each run PHP, so the flow now shows about six "Run PHP code" cards, and is blocked headless. Wrapping the scripts in `studio` WP-CLI commands, as `studio block-type list` does for block discovery, would let the read-only steps run freely. It stays out as a follow-up because the intent doesn't ask for it.
- **Saying in the card what "Always allow" covers** (minor 7). It would make the per-tool scope visible. It stays out because the intent fixes the card's three answers and its wording.
