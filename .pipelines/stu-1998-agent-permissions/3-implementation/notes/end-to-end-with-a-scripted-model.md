# Approval requests end to end, with a scripted model (observed 2026-11-27)

The owner's WordPress.com login had expired, so no real model could run (the evals say so and stop).
To drive real turns, a scripted OpenAI-compatible server stood in for the model: a user message's
lines `CALL <tool> <json args>` became one assistant message calling those tools, and once the tool
results came back its reply quoted them (`Tool results: …`). It was connected the way a user connects
a local server, in `studio ui` → Settings → Providers → Local LLM, which stored it and selected it:

```
{"configs":{"local-llm":{"method":"server","baseUrl":"http://127.0.0.1:11199/v1","models":[{"name":"scripted","images":false}]}},"selected":"local-llm"}
```

Everything ran in this worktree's isolated Studio (`node .pipelines/bin/env.mjs … --agent stu-1998-agent-permissions-implementer`),
on its site "Approvals Probe" and a throwaway "Delete Me Probe".

## `studio ui` (apps/ui over the `local` connector, apps/local, the run manager, the forked CLI)

1. `CALL site_delete {"nameOrPath":"Approvals Probe"}` → the card, focused as a whole, no tool row,
   the composer read-only with "Answer the request to continue" (`studio-ui-site-deletion-request.png`):
   ```
   {"focused":true,"title":"Delete site “Approvals Probe”?","text":"Delete site “Approvals Probe”?\n\nThis will remove the site from Studio. Its files will stay on your computer.\n\nYes, go ahead\nNo, stop","composerReadOnly":true,"placeholder":"Answer the request to continue","rows":[]}
   ```
2. Escape on the card → card gone, focus in the composer, composer editable again, the denied row
   alone, and the model got the declined result (`studio-ui-site-deletion-denied.png`); `studio list`
   still lists "Approvals Probe":
   ```
   {"card":false,"active":"Message WordPress Studio","readOnly":false,"rows":["Site deletion denied"],"transcript":"…Site deletion denied\n\nTool results: Not run: the user declined this action. Do not call it again. Acknowledge their decision and ask what they would like to do instead."}
   ```
3. `CALL site_delete {"nameOrPath":"Delete Me Probe"}`, then a page reload while it waited → the card
   came back; "Yes, go ahead" → "Site deletion approved", the tool result `Site "Delete Me Probe" deleted.`,
   the site gone from `studio list`, and its folder `<sites>/delete-me-probe` still on disk
   (`studio-ui-site-deletion-approved.png`).
4. `CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 1 --force"}` → the card read
   `Delete post ID 1 on “Approvals Probe”?` / `The post will be permanently deleted, skipping the trash — this cannot be undone.`
   with Yes, go ahead / Always allow / No, stop (`studio-ui-wp-cli-request.png`). "Always allow" → the
   command ran (`Success: Deleted post 1.`), the row read "WP-CLI command approved", the config's
   `preferences.alwaysAllowedTools` became `["site_push","wp_cli"]`, and Settings → Permissions showed
   "Destructive WP-CLI commands: Always allow".
5. `CALL site_delete {"nameOrPath":"Approvals Probe"}`, then `kill -9` of the forked
   `code sessions resume … --json` process while the card waited → the card became "Permission request
   expired", the same after a reload, and the site was still listed.

## `studio code --json` from a shell (no one to ask)

```
CALL site_delete {"nameOrPath":"Approvals Probe"}
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 2 --force"}
```

NDJSON, summarized (`turn.started`, each `tool_execution_end`, `turn.completed`):

```
turn.started
TOOL site_delete ["Not run: this action needs the user’s approval, and no one is here to give it. Tell the user what you wanted to do."]
TOOL wp_cli ["Success: Deleted post 2.\n"]
turn.completed success
```

The site deletion was blocked; the WP-CLI command, always allowed, ran; "Approvals Probe" was still listed.

## Terminal `studio code`, driven through `expect` in a 140×50 pty

`CALL site_delete {"nameOrPath":"Approvals Probe"}`, then Enter at once, then Escape (ANSI stripped):

```
 Delete site Approvals Probe            ← the call's row, drawn from the model's message, until the request arrived
 Delete site “Approvals Probe”?
   Yes, go ahead
   No, stop
 ↑↓ choose · enter confirm · esc No, stop
 × Site deletion denied
 ⏺ Tool results:
 Not run: the user declined this action. …
```

Enter with no answer chosen approved nothing; the site was still listed afterwards.
`studio code sessions resume latest` replayed `× Site deletion denied` with no row for the call, and
resuming the `studio ui` session above replayed:

```
 × Site deletion denied
 ✓ Site deletion approved
 Delete site Delete Me Probe
 ✓ WP-CLI command approved
 × Permission request expired
```

## `studio block-type list` (the WP-CLI command the plugin-recommendations skill now uses)

On a fresh site: 116 block types listed, 116 with `--namespace=core`, 108 with `--namespace=core --inserter`
(the ones whose `supports.inserter` is false left out), and none with `--namespace=nothing`.
