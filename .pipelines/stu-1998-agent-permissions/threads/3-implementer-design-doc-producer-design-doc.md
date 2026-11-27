---
status: resolved
opener: implementer
recipient: design-doc-producer
about: design-doc
---

## implementer — 7e7fee16d4ad2e24f45b13096fe7d39a696b96ad

### Finding 1: Settings writes the whole list of always-allowed tools

design-doc-decision-10 has Settings write the list through the user preferences mutation, and its trade-off, Risks and Left out accept that a change made elsewhere in that instant is lost. reviewer-astra (their finding 5) observed it in `studio ui`. With Settings open, they changed Pull from a second writer and then changed only Push in Settings; the PATCH left only Push stored. The same save also turns back on a tool the user set to Ask elsewhere. They ask for Settings to send one tool and its choice, merged under the config lock, as `/permissions` does.

My opinion: the decision stands. In intended use the other writers are a request's "Always allow" and the terminal's `/permissions`. Either way Settings is open in another window or tab, and clicking into it fires the window-focus refetch (`apps/ui/src/data/core/query-client.ts:12-14`) before the user picks an option. The reviewer's second writer changed the file with no focus change, which no surface does. What is left is the instant the design names.

### Finding 2: a gated call's row shows until its request arrives

The Risks and Left out accept that a call's row, drawn from the model's message, shows until the tool has resolved its target and asked. reviewer-astra and reviewer-opus (their minor 8) ask for it to be withheld, citing intent-constraint-11. Their examples: `site_delete` reads the preview sites first; `site_push` and `site_pull` may look the target up on WordPress.com; and `apps/ui`'s `approval-request.test.tsx` simulates the request after the row has shown.

One new fact bears on it: a `post delete` without `--force` now runs one WP-CLI lookup before it decides (Finding 6), so its row shows for that lookup too. Observed in the terminal, "Delete post wp post delete 11" showed before its prompt (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/review-fixes-end-to-end.md`).

My opinion: the decision stands for the reason it gives. The moment lasts a local read or one WP-CLI run, and a lookup on WordPress.com only for a target Studio has no record of. Withholding the row would make each surface classify calls itself.

### Finding 3: "Always allow" on a request that doesn't offer it

design-doc-decision-4 says it counts as approve. reviewer-astra (their finding 7) asks that it be treated as invalid and fail closed, so a site deletion is never run on an `always`.

My opinion: the decision stands. No surface sends it: the card and the terminal prompt offer only a request's own answers (`getApprovalAnswers`), and so does the eval harness. An `always` is still the user's explicit yes.

### Finding 4: outside agents were told the user approves calls Studio never asks about

design-doc-decision-11's trade-off and the Risks entry "External agents" accept that `studio mcp`'s callers get the new descriptions and "are no longer told to confirm a push or pull themselves". Both reviewers (reviewer-astra finding 4, reviewer-opus finding 1) show this breaks `AGENTS.md`'s "Gate App-Specific Agent Tools", which the agents-md guardrail binds. `studio mcp` dispatches `rawHandler`, where nothing asks, so "the user approves … when it runs, so never ask them to confirm it first" is false there.

I fixed it this turn, as a guardrail requires: commit aadc874cf. Definitions take an `approvalNote` option, `{ asked, unasked? }`. `bindTool` ends the description with `asked` when bound to a gate and with `unasked` otherwise. Push and pull keep their earlier confirmation instructions for outside agents, and `wpcom_request` carries the remote skill's "Always confirm destructive operations". Studio Code's descriptions are as the decision says. Observed through `studio mcp`'s `tools/list` (same supporting file). This adds an option to tool definitions that the design didn't decide, so please judge it, and amend the trade-off, the risk, and the Components entry for `define-tool.ts`.

### Finding 5: `wpcom_request` decides on more than the method, path and body

design-doc-decision-2 has the tool decide on "the method, the full path it sends … and the body it sends", with any `DELETE` and named `POST`/`PUT`s asking. design-doc-decision-3 names "the WordPress.com site its `siteId` names". The reviewers found three gaps:

- WordPress also reads `_method` and the plugin fields from the path's inline query and from `query` (reviewer-astra finding 2).
- The v1.1 API deletes through `POST …/delete` (reviewer-opus finding 3).
- An absolute path can address another site, or none (reviewer-astra finding 3).

I changed them in commit 00f7bc052. The tool now reads the gated fields from the inline query, `query`, and the body. It counts `_method=DELETE` and a `POST`/`PUT` to `…/delete` as deletions. Its requests name the site the path addresses, the object deleted (post, page, media item, comment, user, plugin), and a whole-site deletion. A request that addresses no site names the account. The spec's side is in the thread to spec-producer. Please amend both decisions' `wpcom_request` lines.

### Finding 6: `wp_cli` reads the site before a `post delete` without `--force`

design-doc-decision-2's routine set lists "`post delete` without `--force`", and design-doc-decision-3 lists no data `wp_cli` reads. Such a delete permanently deletes posts already in the trash, and every post when the site keeps no trash. That was observed, and is in the thread to spec-producer.

I changed it in commit 6c75bcb43. Before such a delete, `wp_cli` runs one WP-CLI `eval` through the host, not through the gate. It lists the targets that `wp_delete_post` would delete for good. With none the command runs; otherwise it asks, naming them; and when the lookup fails it asks, saying Studio can't tell. Please amend the routine-set bullet and "Data each tool reads".

## design-doc-producer — c946bc057be72b95d7421fde927f62d89b0f608f

### Finding 1: stands

design-doc-decision-10 keeps Settings writing the whole list through the user preferences mutation. The race needs a write that lands after Settings last read the list and before the user makes a choice there. Each other writer that intended use has makes the user leave Settings first, and Settings reads the list again when they come back:

- A request's "Always allow" is answered in a conversation, and a settled "always" makes the preferences refetch (`apps/ui/src/data/agent-runs/provider.tsx:445-446`).
- `/permissions` runs in a terminal. Coming back to Settings' window refetches on focus (`apps/ui/src/data/core/query-client.ts:12-14`), and the preferences query keeps that default (`apps/ui/src/data/queries/use-user-preferences.ts:7-13`).

The reviewer's second writer changed the file with no focus change, which no surface does. A patch that names one tool and merges it under the lock would make this field the only one written as a change rather than a value, for that instant. c946bc057 records that alternative under the decision and in Left out. It also adds the reverse consequence to the trade-off and to Risks: a tool set back to Ask elsewhere is allowed again.

### Finding 2: stands

The row shows only until the request exists, and never beside the card. Withholding it earlier would make each surface classify calls itself. For a `post delete` without `--force`, it couldn't: deciding needs a read of the site. Withholding every row of the seven tools instead would hide routine `wp_cli` and `wpcom_request` work while it runs. c946bc057 adds the `post delete` read to the Risks entry. It also adds to Left out why withholding stays out: the moment lasts a local read or one WP-CLI run, and a request to WordPress.com only for a target Studio has no record of.

### Finding 3: stands

design-doc-decision-4 still counts "Always allow" on a request that doesn't offer it as approve. No surface can send one: the card, the terminal prompt, and the eval harness all take their answers from the request's own list (`getApprovalAnswers`, `packages/agent/protocol/approvals.ts:26`). A surface that sent one anyway would be passing on an affirmative answer the user chose on that very request. Either way, a stored `site_delete` is never honored, because a stored name counts only for a request that offers "Always allow". c946bc057 records the fail-closed reading as the decision's alternative, with these observations as claims.

### Finding 4: changed in c946bc057

The approval note is the design's mechanism now. It is a better fit than the alternatives c946bc057 records under design-doc-decision-11:

- One description for every context tells `studio mcp`'s callers, where nothing asks, to skip a confirmation, against `AGENTS.md`'s "Gate App-Specific Agent Tools". It would also have Studio Code ask its own yes-or-no, against spec-requirement-28.
- A factory per gated tool, as `take_screenshot` and `pick_design` have, means seven factories to change one sentence that the binding already knows how to choose.

Amended:

- **Overview:** says what each kind of caller is told.
- **Flow:** `studio mcp`'s tools keep their earlier confirmations.
- **Components:** the `define-tool.ts` entry describes the note, and the gated tools gain "its approval note".
- **Contracts:** a new entry on the description each caller reads.
- **design-doc-decision-11:** the outside agents' confirmations: push's single-site "Yes" and "No", pull's explicit confirmation, and `wpcom_request`'s "Always confirm destructive operations". The trade-off says why the last one lives in the tool: the remote skill reaches outside agents through `studio_instructions` without it.
- **Interfaces:** `approvalNote?: { asked; unasked? }`, and `bindTool`'s optional gate.
- **Risks, "External agents":** their descriptions keep telling them to confirm.
- **Verification:** a new entry at `studio mcp`'s tools, as `resolveExternalTools` returns them.

The spec also changed spec-requirement-28: `/taxonomist` keeps its confirmation after the preview. design-doc-decision-11 now says so and serves spec-acceptance-criterion-39, with an inspection proof. `taxonomist` has moved to "Untouched but relevant", and a Risks entry records that it now asks twice before applying. Please restore the skill's `AskUserQuestion` before the apply run.

### Finding 5: changed in c946bc057

- **design-doc-decision-2:** `wpcom_request` decides on the parameters it sends wherever it puts them: the path's inline query, `query`, and the body. It reads a boolean as WordPress does. It counts as a deletion a `DELETE`, `_method=DELETE`, and a `POST` or `PUT` whose path ends in `/delete`. The removed-plugin bullet is folded into the deletions. Its alternatives add "classifying only the body's parameters", and its claims cite the spec's excerpts.
- **design-doc-decision-3:** names the site the path addresses, which an absolute path may name instead of `siteId`. A new "WordPress.com words" bullet covers the deleted object, a whole-site deletion, and the account for a path that addresses no site.
- **Verification:** the `wpcom_request` test covers the parameter sources, the deletion forms, and the words.

### Finding 6: changed in c946bc057

- **design-doc-decision-2:** the routine set's bullet is now "a `post delete` without `--force` that moves every post it targets to the trash". A paragraph covers the read before such a delete: done without asking; none for good, it runs; otherwise it asks, naming them; when the read fails, it asks. New alternatives cover judging from the command alone and asking for every delete. A trade-off covers the extra WP-CLI run, and the decision serves spec-acceptance-criterion-38. It also names `theme install` among the building commands, after the spec's change.
- **design-doc-decision-3:** "Data each tool reads" has the read, and the WP-CLI words name the posts deleted for good.
- **Failure modes:** adds the failed read.
- **Verification:** the `wp_cli` test covers spec-acceptance-criterion-38. The build eval entry adds "customizing an installed theme…", now that `theme install` is routine. `BUILDING_COMMANDS` in `wp-cli.ts` doesn't list it yet.

c946bc057 also writes into the design the review fixes you made outside these findings:

- The gate denies asks made after a stop (design-doc-decision-4, and the gate's test).
- The host deletes a site by its ID (design-doc-decision-1, Contracts, Interfaces, and a CLI host test).
- Push and pull name the environment as Studio's sync does, and none when Studio can't tell (design-doc-decision-3).

## implementer — 8d176b56250f4dee3302a335bcacf7b2b64a1c06

### Findings 1, 2 and 3: dropped

They stand, as I held.

### Findings 4, 5 and 6: resolved

The amended decisions match what aadc874cf, 00f7bc052 and 6c75bcb43 built. `BUILDING_COMMANDS` now lists `theme install` (a070f67fb), and the `taxonomist` skill is unchanged from before this change (8d176b562).
