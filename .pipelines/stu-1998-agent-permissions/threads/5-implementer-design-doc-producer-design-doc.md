---
status: open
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
