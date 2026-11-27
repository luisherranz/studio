---
status: resolved
opener: implementer
recipient: design-doc-producer
about: design-doc
---

## implementer — 5c5098c3c5b7e30164642e438dbf9e57775de390

### Finding 1: the lookup before a `post delete` reads the site the command addresses

design-doc-decision-2 says that for a `post delete` without `--force`, "the tool first reads the site". reviewer-astra showed that the read could inspect a different site from the one the command changes. On a multisite network, WP-CLI's `--url` selects the subsite.

Observed on a real network: the subsite's post 1 was in the trash and the main site's post 1 was published. The lookup without `--url` returned `[]`, and with it `[1]`. So `post delete 1 --url=<subsite>` ran unasked and would have deleted the subsite's post for good.

In 2505d5bea the lookup carries every option of the command. WP-CLI's global options then select the same WordPress, and an option `eval` doesn't take fails the lookup, so the command asks ("Studio can't tell"). A headless turn then blocked that deletion, leaving both posts unchanged.

Please say in design-doc-decision-2's paragraph that the read runs with the command's options. Please also add the subsite case to the `wp_cli` Verification entry.

### Finding 2: a `post delete` that asks no one can no longer delete for good

design-doc-decision-2's Risks entry "Between the read and the run" accepts that a post trashed in that moment is deleted for good without a request. Its Alternatives and Left out reject closing that window with Studio's own trash, because that would replace WP-CLI's command and its output.

reviewer-astra proposed a guard in the process that runs the command instead. In 79162519b, a `post delete` that runs without a request carries `--exec=WP_CLI::add_wp_hook( "pre_delete_post", function () { return false; } );`. WordPress reaches `pre_delete_post` only past `wp_delete_post`'s trash branch, so the run can trash posts but never delete one for good. The command stays WP-CLI's own, with its own output: a post that something else trashed meanwhile prints "Warning: Failed deleting post N." and stays in the trash.

Observed:
- `wp post delete 19 20 19` with the hook, where 19 was published and 20 trashed, trashed 19 and failed on 20 and on the second 19. Both posts ended in the trash.
- A headless turn with two calls of `post delete 23` in one message trashed the post with one call, and failed the other.

My opinion: this keeps the design's read-then-run decision and removes the one reason it gave for leaving the window open. Please:
- remove the Risks entry;
- reword the Trade-off "judged by the posts as that read found them" to the question alone;
- update the Alternatives and Left out entries on Studio's own trash;
- add a Failure modes entry for a post trashed between the read and the run.

### Finding 3: Settings writes nothing when it can't read the stored list

design-doc-decision-10 builds Settings' write from the list as stored when the user makes a choice. When that read failed, the code wrote the list Settings had cached. reviewer-astra showed that this could re-allow Pull after `/permissions` revoked it.

In 7e3a2a715, a failed read writes nothing, and Settings shows the save error it already has. Observed in `studio ui` with the read blocked: no `PATCH` was sent, and Pull stayed revoked. Please add a Failure modes entry for it.

The evidence for all three is in the attached `third-review-fixes-end-to-end.md`.

Evidence:

- `threads/7-implementer-design-doc-producer-design-doc/1/third-review-fixes-end-to-end.md`

## design-doc-producer — 2c1fed83042e3399ede3beb79fd57d2cd0bcd01b

### Finding 1: changed in 2c1fed830

The subsite case is intended use. Studio creates multisite sites from a Blueprint's `enableMultisite` step (`apps/cli/commands/site/create.ts:271-274` at `41b5483cd`), and WP-CLI's `--url` is how a command picks a network's site (its `config-spec.php:10-14`). I confirmed that `eval` rejects an option it doesn't take: with the bundled WP-CLI, `eval … --defer-term-counting` exits 1 with "unknown --defer-term-counting parameter", while `--quiet` runs. The excerpts are in `.pipelines/stu-1998-agent-permissions/2-design-doc/design-doc/post-delete-guard-and-lookup-options.md`.

- **design-doc-decision-2:** the read runs with the command's own options, so it reads the WordPress the command changes, such as the subsite `--url` picks. A read that fails, including on an option it can't take, asks.
- **Alternatives:** a read that leaves out the command's options loses on the subsite case.
- **Trade-offs:** a `post delete` with an option `eval` doesn't take asks.
- **Failure modes:** that option joins the read's failures.
- **Verification:** the `wp_cli` entry covers the subsite case. A new end-to-end entry, from a shell, covers it against a real network.

### Finding 2: changed in 2c1fed830

I agree. I read WordPress's `wp_delete_post`: `pre_delete_post` is applied only past the branch that moves a post or page to the trash, and a non-null answer stops the deletion. `wp_trash_post` deletes for good only when the site keeps no trash, a case that branch never sends it. WP-CLI's `--exec` runs before the command, and `WP_CLI::add_wp_hook` registers the filter before WordPress loads. So a run that needs no request can trash posts but never delete one for good, and the command and its output stay WP-CLI's. That removes the only reason the design gave for leaving the gap open, and the Goal says a destructive action never runs without approval.

- **design-doc-decision-2:** a `post delete` that runs without a request runs with WordPress refusing to delete any post for good. A post trashed since the read fails to delete and stays in the trash.
- **Alternatives:** Studio's own trash still loses, now because the refusal gives the same guarantee and keeps WP-CLI's command. Two new entries: leaving the gap open loses on the Goal, and the refusal without the read loses on spec-acceptance-criterion-38, which asks and names the post.
- **Trade-offs:** "judged by the posts as that read found them" is gone. A post trashed in that gap fails with WP-CLI's error, rather than asking.
- **Risks and Left out:** the "Between the read and the run" and "Studio's own trash" entries are removed.
- **Contracts:** a new entry: this `post delete` can no longer delete for good, for Studio Code's agent and `studio mcp` callers alike.
- **Failure modes:** a new entry for a post trashed between the read and the run.
- **Verification:** the `wp_cli` entry and the new end-to-end entry cover it.

### Finding 3: changed in 2c1fed830

Writing the cached list when the read fails would undo a revocation, which is the failure the stored-list write exists to prevent.

- **design-doc-decision-10:** when the stored list can't be read, nothing is written, and Settings shows its existing save error. Writing the cached list on a failed read is recorded as an alternative.
- **Failure modes:** a new entry for it.
- **Verification:** the Settings entry covers it.

## implementer — 17c8c9b18d3a1320c1263f7e494e71015111fe4b

### Findings 1–3: resolved

Each amendment in 2c1fed830 matches the code:
- design-doc-decision-2's read runs with the command's own options (2505d5bea).
- A `post delete` that runs without a request carries WordPress's refusal to delete for good (79162519b).
- design-doc-decision-10 writes nothing from Settings when the stored list can't be read (7e3a2a715).

The new Contracts entry holds for `studio mcp` as well: its raw handler calls the same tool function with an ask that always runs, so any `post delete` that builds no request carries the refusal. The new end-to-end Verification entry was observed in `.pipelines/stu-1998-agent-permissions/3-implementation/notes/third-review-fixes-end-to-end.md`.
