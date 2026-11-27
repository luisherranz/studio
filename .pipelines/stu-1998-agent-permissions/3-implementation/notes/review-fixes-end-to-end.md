# The review's fixes, end to end (observed 2026-11-27)

Run in this worktree's isolated Studio (`node .pipelines/bin/env.mjs … --agent stu-1998-agent-permissions-implementer`),
on its site "Approvals Probe" and a throwaway "Delete Me Probe 2", with the scripted model of
`end-to-end-with-a-scripted-model.md` (its lines may now also be joined with ` ;; ` to call several
tools in one message). The always-allowed tools were set back to none through `PATCH /api/user-preferences`
of `studio ui`, the route Settings writes through.

## What `post delete` without `--force` does to a post already in the trash

`wp post create` made posts 5 and 6; `wp post delete 6` trashed 6. Then:

```
wp eval '<the lookup wp_cli runs, for [ 5, 6, 7, 999 ]>'  →  [6]
wp post delete 5 6                                       →  Success: Trashed post 5.
                                                            Success: Deleted post 6.
wp post list --post__in=5,6,7 --post_status=any,trash    →  5,trash   (6 is gone)
```

## `studio code --json` from a shell

Post 10 fresh, post 11 already in the trash:

```
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 10"}
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 11"}
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"plugin delete hello"}
```

```
TOOL call_1 wp_cli isError=false ["Success: Trashed post 10.\n"]
TOOL call_2 wp_cli isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. …"]
TOOL call_3 wp_cli isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. …"]
```

Afterwards post 10 and post 11 were both in the trash, and Hello Dolly was still installed.

Later, with `theme install` among the routine commands:

```
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"theme install twentytwentyfour"}
TOOL wp_cli isError=false ["Success: Theme already installed.\n\nstderr: Warning: twentytwentyfour: Theme already installed.\n"]
```

The command reached WP-CLI with no request (Twenty Twenty-Four was already installed, so WP-CLI said so).

## A post named twice, and an ID with a leading zero

What WordPress does, run directly with `wp`:

```
wp post delete 17 17          →  Success: Trashed post 17.
                                 Success: Deleted post 17.     (gone: count 0)
wp eval 'var_dump( 015 );'    →  int(13)                       (PHP reads 015 as octal)
wp post get 015 --field=ID    →  15                            (WP-CLI reads it as post 15)
```

Then a headless turn, with post 14 published and post 15 already in the trash:

```
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 14 14"}
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 015"}
TOOL call_1 wp_cli isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. …"]
TOOL call_2 wp_cli isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. …"]
```

Afterwards post 14 was still published and post 15 still in the trash.

## Terminal `studio code`, through `expect` in a 160×60 pty (ANSI stripped)

`post delete 11`, then Escape:

```
 Delete post wp post delete 11          ← the call's row, drawn from the model's message, until the request arrived
 Delete post ID 11 on “Approvals Probe”?
 The post will be permanently deleted, not moved to the trash — this cannot be undone.
   Yes, go ahead
   Always allow
   No, stop
 × WP-CLI command denied
```

`plugin delete hello`, `site_delete "Delete Me Probe 2"` and `option delete blogdescription` in one
message. The requests came site first, then the plugin, then the option. "Yes, go ahead" on the site,
then "Always allow" on the plugin:

```
 Delete site “Delete Me Probe 2”?            → Yes, go ahead   → ✓ Site deletion approved
 Delete the plugin “hello” from “Approvals Probe”?
 The plugin files will be removed from the site.
                                             → Always allow    → ✓ WP-CLI command approved (×2)
 Deleted 'hello' plugin. Success: Deleted 1 of 1 plugins.
 Site "Delete Me Probe 2" deleted.
```

"Always allow" ran the option deletion, which waited behind the plugin's, with no prompt of its own.
No other prompt showed. `studio site list` no longer listed "Delete Me Probe 2", its folder
`<sites>/delete-me-probe-2` was still on disk, and the preferences read `"alwaysAllowedTools":["wp_cli"]`.
An earlier run, answered in another order, showed the option request's words:
`Delete the option “blogdescription” on “Approvals Probe”?` / `The setting will be permanently deleted — this cannot be undone.`

## `studio mcp`'s `tools/list`, over stdio

```
site_delete    | approves: false | …Its files stay on disk unless deleteFiles is true.
preview_delete | approves: false | …Requires WordPress.com authentication.
wp_cli         | approves: false | …or with `sqlite3 <site-path>/wp-content/database/.ht.sqlite` (pre-installed on macOS).
wpcom_request  | approves: false | …Always confirm destructive operations with the user, including deleting posts or deactivating plugins, before sending them.
site_push      | approves: false | …Never call it without explicit user confirmation of the target remote site, even when only one site is attached.
site_pull      | approves: false | …It overwrites the local site. Never call it without explicit user confirmation.
site_import    | approves: false | …restarted afterward if it was running.
```
