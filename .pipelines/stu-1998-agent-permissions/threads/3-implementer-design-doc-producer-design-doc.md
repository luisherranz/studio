---
status: open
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
