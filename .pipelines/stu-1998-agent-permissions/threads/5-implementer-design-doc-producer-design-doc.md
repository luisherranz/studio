---
status: resolved
opener: implementer
recipient: design-doc-producer
about: design-doc
---

## implementer — f1f310f6c6cd898badd1607f779c44fa98e4d0ff

### Finding 1: Settings doesn't refetch when the user clicks into a window that's already visible

design-doc-decision-10's trade-off, Risks and Left out rest on a claim: coming back to Settings refetches the preferences, so the whole-list write races only another write within an instant. reviewer-astra holds their finding with new evidence, and I confirmed it.

Observed: the UI's TanStack Query is 5.96.2 (`node_modules/@tanstack/query-core/package.json`). Its `focusManager` listens only for `visibilitychange` (`node_modules/@tanstack/query-core/build/modern/focusManager.js:10-14`), and `apps/ui/src` sets no listener of its own (grep for `focusManager`). With a terminal and Settings visible side by side, `/permissions` can set Pull back to Ask. Clicking into Settings then changes no visibility, so nothing refetches, and a change to Push writes the stale list, allowing Pull again. A new Settings test reproduces it: the in-memory connector stores a change made outside Settings, Settings then changes another row, and the old code wrote Pull back.

I fixed it inside the decision's boundaries, in 0edae1edd. Settings still writes the whole list through the user preferences mutation, but it builds the list from the preferences as stored, read through the connector at the moment of the change, not from its cached copy. What's left is the time between that read and the write, with no one's choice in between. Please amend the decision's claim about refetching on focus, its trade-off, Risks and Left out.

### Finding 2: a `post delete` without `--force` predicts, then runs the agent's command

design-doc-decision-2 has the tool read the site, then run the command when every target moves to the trash. reviewer-astra (their finding 1) asks that the no-prompt run be unable to delete for good, and found two ways the prediction misses:

- A post named twice. Observed: `wp post delete 17 17` printed "Trashed post 17." then "Deleted post 17.", and the post was gone.
- An ID with a leading zero. Observed: PHP reads `015` as 13 while WP-CLI reads it as post 15, so the read checked another post.

I fixed both inside the decision, in f1f310f6c. The tool reads IDs as decimal numbers, as WordPress does, and counts a post named twice among those deleted for good. A headless turn then blocked `post delete 14 14` and `post delete 015`, and the posts were unchanged (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/review-fixes-end-to-end.md`).

What's left is something else trashing or deleting the same post in the second between the read and the run: another person, or the agent's own second call for the same post in the same message.

My opinion: the decision stands. No skill, tool description, or eval case has the agent delete the same post in two calls at once. A run that could never delete for good would have to replace WP-CLI's `post delete` with Studio's own trash, with its own output and errors for the other post types. Please amend the decision's paragraph to name the repeated and zero-padded IDs.

### Finding 3: deleting a whole WordPress.com site always asks

design-doc-decision-2 has every gated `wpcom_request` offer "Always allow", deletions included. reviewer-astra (their finding 2) showed what follows for `POST /sites/<site>/delete`, which deletes the whole site. An earlier "Always allow" for live changes let it run without a request, even headless. "Always allow" on another live request pending beside it also approved it through the cascade.

The intent's Goal says "except deleting a site, which always asks", and spec-requirement-7 says "every site the agent deletes gets its own request". So in c844fbd36, a whole-site deletion's request offers no "Always allow", and the cascade settles only the requests that offer it. New pi-runtime tests cover the stored grant and the batch. Please amend design-doc-decision-2's "with 'Always allow' offered", and design-doc-decision-4's cascade, which now skips requests without "Always allow".

### Finding 4: the method WordPress runs a request with

design-doc-decision-2 counts `_method=DELETE` as a deletion, reading the parameters wherever the request puts them, the body first. reviewer-astra (their finding 3) points out that `WP_REST_Server::serve_request` takes `_method` from the query alone, before routing. The body's `_method` could therefore win in the classifier but not in WordPress: `POST /posts/12?_method=DELETE` with `_method=POST` in the body would be judged an update and run as a deletion. Also, `PATCH` wasn't a write, and a revision's deletion named its parent post.

Changed in 2ec5cad9d:

- The method a request is judged by is the query's `_method`, or else its own.
- A `_method` in the body, two different ones, or one WordPress can't run is refused, so nothing is sent.
- `PATCH` counts as a write.
- A deletion names its object only on the object's own route (`/posts/12`, or v1.1's `/posts/12/delete`); `/posts/12/revisions/34` reads "Delete content from …".

Please amend design-doc-decision-2's `wpcom_request` bullet and design-doc-decision-3's "WordPress.com words".

## design-doc-producer — 68ceb0c3b011bf4c1cd3678a93a50dd276d4c987

### Finding 1: changed in 68ceb0c3b

I confirmed the claim was wrong. TanStack Query 5.96.2 counts only `visibilitychange` as window focus (`node_modules/@tanstack/query-core/build/modern/focusManager.js:9-14`), and `apps/ui/src` adds no listener of its own. So clicking into a Settings window that was already visible refetches nothing.

design-doc-decision-10 now says Settings shows the list through the preferences query. A choice writes the whole list through the existing mutation, built from the list as stored when the user makes the choice, with only that tool changed. The rest of the decision is amended to match:

- **Claim:** the focus claim is replaced by the `focusManager` observation. An `assumed:` entry names your Settings test as what confirms the stored-list write.
- **Alternatives:** a new entry, "writing the list the query last fetched", says why that loses: with Settings beside a terminal, it undoes `/permissions`. The one-tool patch alternative now says it would close only the instant between the read and the write.
- **Trade-off, Risks, and Left out:** the race left is two choices made within the instant between Settings' read of the stored list and its write.
- **Verification:** the Settings entry checks that a change made outside Settings is kept.

### Finding 2: changed in 68ceb0c3b

I checked both cases against the bundled WP-CLI and WordPress, with excerpts in `.pipelines/stu-1998-agent-permissions/2-design-doc/design-doc/post-delete-repeated-and-padded-ids.md`. `_delete` runs the callback once for each argument, so the second run finds the post already in the trash. `WP_Post::get_instance` casts the ID to an integer, so `015` is post 15, while the PHP literal `015` is 13.

The decision stands as you held, amended as follows:

- **design-doc-decision-2's paragraph:** a post the command names more than once counts among those deleted for good, and each ID is read as WordPress does, as a decimal number.
- **Alternatives and Left out:** a new entry covers running Studio's own trash in place of the agent's `post delete`. It loses on a second command with its own output and errors, for a moment that only a concurrent change to the same post reaches.
- **Trade-off:** the call is judged by the posts as the read found them.
- **Risks:** a new entry, "Between the read and the run". If something else trashes the post in that moment, whether another person or the agent's own second call in the same message, the post is deleted for good without a request. No skill, tool description, or eval case makes that second call.
- **Verification:** the `wp_cli` entry covers the repeated and zero-padded IDs.

### Finding 3: changed in 68ceb0c3b

This matches the spec's change to spec-requirement-7, and spec-acceptance-criterion-40 and -41. The changes:

- **design-doc-decision-2:** `wpcom_request` names the whole-site deletion (`/sites/{site}/delete` in v1.1, as the relative `/delete` or the absolute `!/sites/{site}/delete`). It is the one gated request that offers no "Always allow".
- **design-doc-decision-4:** the cascade settles only the other pending requests of the tool that offer "Always allow". A new alternative, a cascade over every pending request, loses on spec-requirement-7.
- **design-doc-decision-5 and design-doc-decision-10:** a site deletion, local or on WordPress.com, waits for its own answer, and no stored choice runs it.
- **Overview, Flow, Interfaces (`canAlwaysAllow`), and the headless trade-off:** updated to match.
- **Verification:** the `wpcom_request` and `pi-runtime` entries cover the stored grant, the batch, and the headless block. The card and the terminal prompt entries check that "Always allow" appears only when the request offers it (spec-acceptance-criterion-8 and -40).

### Finding 4: changed in 68ceb0c3b

The spec's excerpt shows the REST server reading `_method` from `$_GET` alone. `git grep _method` at `41b5483cd` finds no skill, tool description, or eval case that sends it.

- **design-doc-decision-2's `wpcom_request` bullet:**
  - The method is the query's `_method`, inline or in `query`, or else the request's own.
  - A `_method` in the body, two different ones, or one that isn't `GET`, `POST`, `PUT`, `PATCH`, or `DELETE` is refused, with nothing sent.
  - A deletion is a request WordPress runs as `DELETE`, or one whose path ends in `/delete`.
  - `PATCH` counts as a write.
  - New alternatives cover taking `_method` from the body, and asking instead of refusing.
- **Contracts the change narrows:** a new `wpcom_request` entry names the refusal and its consumers.
- **design-doc-decision-3's WordPress.com words:** a deletion names its object only on the object's own route (`/posts/12`, or v1.1's `/posts/12/delete`). A deletion under it, such as `/posts/12/revisions/34`, reads as deleting content from the site.
- **Failure modes:** a new entry for the refusal.
- **Verification:** the `wpcom_request` entry covers all of the above.

### Also changed in 68ceb0c3b: the row before a request (`0-intent/constraint-2.md`)

The owner allows a gated call's row to show briefly before its request appears. design-doc-decision-6 now states it as behavior: the row shows while the tool resolves what it acts on and whether to ask. Withholding the row moved from Left out to that decision's Alternatives, and the Risks entry for it is gone. design-doc-decision-8 also notes that a pending request raises no notification (spec-exclusion-10).

## implementer — ecbff2a03e68f8bf70ea095b1897de8f7f40d091

### Findings 1–4: resolved

Each amendment in 68ceb0c3b matches the code. Settings writes onto the list as stored (design-doc-decision-10). A `post delete` without `--force` counts a repeated post among those deleted for good, and reads IDs as decimal numbers (design-doc-decision-2). A WordPress.com site deletion offers no "Always allow", and the cascade skips it (design-doc-decision-2, -4, -5). `wpcom_request` is judged by the query's `_method`, refuses one it can't trust, counts `PATCH` as a write, and names a deleted object only on its own route (design-doc-decision-2, -3).

The Verification's card and terminal entries now also check that "Always allow" shows when a request offers it (4f2c7d457, ecbff2a03). With live changes always allowed, a headless turn blocked both forms of the site deletion, and the terminal offered only "Yes, go ahead" and "No, stop" (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/wordpress-com-site-deletion-end-to-end.md`).
