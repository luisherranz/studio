# Destructive tools run the moment they are called (observed 2026-11-27)

Probe: `mcp-probe.mjs` (beside this file) drives this worktree's CLI (`studio mcp`, built from
`41b5483cd`) over stdio and calls the agent's tools directly, with no model and no user in the loop.
Run as the pipeline agent `stu-1998-agent-permissions-spec-producer-focused`, so every site lives in
that agent's isolated Studio home:

```sh
node .pipelines/bin/env.mjs run --agent stu-1998-agent-permissions-spec-producer-focused -- \
  node mcp-probe.mjs "$PWD/apps/cli/dist/cli/main.mjs" '<calls as JSON>'
```

## The tools' declared annotations (`tools/list`)

```
TOOL site_delete {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":false}
TOOL preview_delete {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":true}
TOOL wp_cli {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":true}
TOOL wpcom_request {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":true}
TOOL site_push {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":true}
TOOL site_pull {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":true}
TOOL site_import {"readOnlyHint":false,"destructiveHint":true,"openWorldHint":false}
```

## Calls and results, in order (admin password and the long search-replace table elided)

Two probe runs against the same site, the second starting at the `eval` call. A first `eval`
attempt in the first run, quoted wrongly, failed with a PHP parse error and is left out.

```
CALL site_create {"name":"Probe Site"} 6116ms
RESULT ... "name": "Probe Site", "path": ".../Studio/probe-site", "url": "http://localhost:11043" ... "isError":false
CALL wp_cli {"nameOrPath":"Probe Site","command":"post list --post_type=post,page --post_status=any --fields=ID,post_title,post_status"} 528ms
RESULT "ID\tpost_title\tpost_status\n3\tPrivacy Policy\tdraft\n2\tSample Page\tpublish\n1\tHello world!\tpublish\n"
CALL wp_cli {"nameOrPath":"Probe Site","command":"post delete 1"} 398ms
RESULT "Success: Trashed post 1.\n"
CALL wp_cli {"nameOrPath":"Probe Site","command":"post delete 2 --force"} 392ms
RESULT "Success: Deleted post 2.\n"
CALL wp_cli {"nameOrPath":"Probe Site","command":"post list --post_type=post,page --post_status=any --fields=ID,post_title,post_status"} 1096ms
RESULT "ID\tpost_title\tpost_status\n3\tPrivacy Policy\tdraft\n"
CALL wp_cli {"nameOrPath":"Probe Site","command":"search-replace Probe Changed --dry-run"} 827ms
RESULT "Table\tColumn\tReplacements\tType\n ... wp_options\toption_value\t1\tPHP ..."
CALL wp_cli {"nameOrPath":"Probe Site","command":"eval 'echo get_option(\"blogname\");'"} 1342ms
RESULT "Probe Site"
CALL wp_cli {"nameOrPath":"Probe Site","command":"post list --post_status=trash --fields=ID,post_title,post_status"} 701ms
RESULT "ID\tpost_title\tpost_status\n1\tHello world!\ttrash\n"
CALL site_delete {"nameOrPath":"Probe Site"} 606ms
RESULT "Site \"Probe Site\" deleted." "isError":false
CALL site_list {} 4ms
RESULT {"local":[],"wordpressCom":{"signedIn":false,"sites":[]}}
```

The agent's trash shim log after `site_delete` (`<agent home>/.rp/trash.log`):

```
2026-11-27T07:00:10.363Z deleted <agent home>/Studio/probe-site
```

## What it shows

- `site_delete` called without `deleteFiles` removed the site from Studio and moved its folder to the
  trash, in 606 ms, with no question asked.
- `wp_cli` `post delete 1` moved the post to the trash (still listed under `--post_status=trash`);
  `post delete 2 --force` deleted the Sample Page outright (gone from every listing). Both ran at once.
- `wp_cli` ran `eval` PHP and `search-replace` with no question asked.
