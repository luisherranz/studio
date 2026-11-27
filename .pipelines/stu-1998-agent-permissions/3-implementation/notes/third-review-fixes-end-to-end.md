# The third review's fixes, end to end (observed 2026-11-27)

Run in this worktree's isolated Studio (`node .pipelines/bin/env.mjs … --agent stu-1998-agent-permissions-implementer`),
on its site "Approvals Probe" and a throwaway "Multisite Probe", with the scripted model of
`end-to-end-with-a-scripted-model.md`. No tool was always allowed.

## A multisite network's subsite

"Multisite Probe" was made a network with `wp core multisite-convert`, and `wp site create --slug=sub`
added `http://localhost:11044/sub/`. Each site has its own post 1; the subsite's was trashed. The lookup
`wp_cli` runs before a `post delete` without `--force`, run directly with `wp eval`:

```
main site post 1: publish        subsite post 1: trash
lookup without --url           →  []
lookup with --url=…/sub/       →  [1]
```

So a lookup that drops the command's `--url` judges the main site's post, and lets the command delete the
subsite's for good unasked.

What WP-CLI does with an option a command doesn't take:

```
wp post delete 1 --porcelain                →  Error: Parameter errors: unknown --porcelain parameter   (exit 1, post unchanged)
wp eval 'echo 1;' --defer-term-counting     →  Error: Parameter errors: unknown --defer-term-counting parameter
wp eval 'echo 1;' --url=…/sub/ --user=admin --skip-plugins --quiet  →  1
```

## WordPress refusing to delete for good, in the process that runs the command

`--exec` runs before WordPress loads, so the hook goes through WP-CLI's `WP_CLI::add_wp_hook`. Post 19
published, post 20 already in the trash:

```
wp post delete 19 20 19 '--exec=WP_CLI::add_wp_hook( "pre_delete_post", function () { return false; } );'
Success: Trashed post 19.
Warning: Failed deleting post 20.
Warning: Failed deleting post 19.
exit 1;  afterwards 19: trash, 20: trash
```

## `studio code --json` from a shell

Post 23 published on "Approvals Probe"; on the subsite, post 1 in the trash and post 5 published:

```
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 23"}
CALL wp_cli {"nameOrPath":"Approvals Probe","command":"post delete 23"}
CALL wp_cli {"nameOrPath":"Multisite Probe","command":"post delete 1 --url=http://localhost:11044/sub/"}
CALL wp_cli {"nameOrPath":"Multisite Probe","command":"post delete 5 --url=http://localhost:11044/sub/"}
```

```
TOOL call_3 wp_cli isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. …"]
TOOL call_2 wp_cli isError=false ["Success: Trashed post 23.\n"]
TOOL call_1 wp_cli isError=true  ["Failed to run WP-CLI command: stderr: Warning: Failed deleting post 23.\n\nExit code: 1"]
TOOL call_4 wp_cli isError=false ["Success: Trashed post 5.\n"]
turn.completed success
```

Afterwards post 23 was in the trash; on the subsite, post 1 and post 5 were in the trash; the main site's
post 1 was still published. The two calls for post 23 in one message both read it as published before
either ran; the second found it trashed and failed instead of deleting it for good.

## Settings when the stored list can't be read (`studio ui`)

Settings → Permissions open with Push and Pull always allowed. A write outside Settings, through the
route Settings writes through, set the list to `["site_push"]`, as `/permissions` would. The browser then
blocked `GET /api/user-preferences`, and Push was set to Ask:

```
GET  /api/user-preferences   (aborted)
no PATCH sent
Settings: "An error occurred while saving settings. Please try again."
stored afterwards: "alwaysAllowedTools":["site_push"]
```

Pull stayed revoked. Shown in light and dark: `settings-permissions-read-failed-light-dark.png`. With the
read unblocked, the same choice sent `PATCH` and stored `[]`, keeping Pull revoked.

## The card's warning text (the `apps/ui` playground's `chat.html`, light and dark side by side)

Contrast against the card, measured from the rendered colors:

| | light before | light after | dark before | dark after |
| --- | --- | --- | --- | --- |
| consequences ("… this cannot be undone.") | 4.07:1 | 4.79:1 | 3.34:1 | 4.81:1 |
| "Always allow" | 5.32:1 | 6.3:1 | 4.06:1 | 5.18:1 |
| title | 9.63:1 | 9.63:1 | 6.58:1 | 6.58:1 |

After: `approval-card-contrast-light-dark.png`.

## The subsite named in the request (terminal `studio code`, through `expect` in a 160×60 pty, ANSI stripped)

The subsite's post 1 in the trash, the main site's post 1 published.
`CALL wp_cli {"nameOrPath":"Multisite Probe","command":"post delete 1 --url=http://localhost:11044/sub/"}`, then Escape:

```
 Delete post ID 1 on “localhost:11044/sub”?
 The post will be permanently deleted, not moved to the trash — this cannot be undone.

   Yes, go ahead
   Always allow
   No, stop

 ↑↓ choose · enter confirm · esc No, stop
 × WP-CLI command denied
```

Afterwards the subsite's post 1 was still in the trash and the main site's still published.

## Which API a `wpcom_request` reaches (read)

`node_modules/wpcom/src/lib/util/send-request.js:41-46` takes `apiNamespace` from the query when it is set,
and `node_modules/wpcom-xhr-request/dist/esm/index.js:222-256` sends to `/rest/v<apiVersion>` (v1.1 by
default) when there is none, and to `/<apiNamespace>` otherwise. The tool sets the query's `apiNamespace`
from its own argument unless that is empty, which leaves one set in `query` in place. So
`apiNamespace: "rest/v1.1"` reaches the same v1.1 endpoint as `apiNamespace: ""`, and `apiNamespace: ""`
with `query.apiNamespace: "wp/v2"` reaches `wp/v2`.

## A shared plugin deleted from a network's site (terminal `studio code`, same setup)

`CALL wp_cli {"nameOrPath":"Multisite Probe","command":"plugin delete hello --url=http://localhost:11044/sub/"}`, then Escape:

```
 Delete the plugin “hello” from “Multisite Probe”?
 The plugin files will be removed from the site.
 Every site on the network shares these files and will lose them.

   Yes, go ahead
   Always allow
   No, stop

 ↑↓ choose · enter confirm · esc No, stop
 × WP-CLI command denied
```

`wp plugin list --name=hello` read `hello inactive` before and after.

## A forced deletion of every theme (terminal `studio code`, same setup, on "Approvals Probe")

`CALL wp_cli {"nameOrPath":"Approvals Probe","command":"theme delete --all --force"}`, then Escape:

```
 Delete every theme on “Approvals Probe”, including the active one?
 The theme files will be removed from the site, including the active theme’s.

   Yes, go ahead
   Always allow
   No, stop

 ↑↓ choose · enter confirm · esc No, stop
 × WP-CLI command denied
```

`wp theme list` read twentytwentyfive (active), twentytwentyfour and twentytwentythree before and after.

## An uninstall that keeps the files, on a network's site (terminal `studio code`, same setup)

`CALL wp_cli {"nameOrPath":"Multisite Probe","command":"plugin uninstall hello --skip-delete --url=http://localhost:11044/sub/"}`, then Escape:

```
 Uninstall the plugin “hello” on “localhost:11044/sub”?
 Any data the plugins delete when they uninstall will be permanently deleted — this cannot be undone.
 The plugin files will stay.

   Yes, go ahead
   Always allow
   No, stop

 ↑↓ choose · enter confirm · esc No, stop
 × WP-CLI command denied
```

`wp plugin list --name=hello --url=…/sub/` read `hello inactive` before and after.

## A repeated option (WP-CLI run directly, on "Multisite Probe")

WP-CLI takes the last value of an option a command repeats:

```
wp option get blogname                                              →  Multisite Probe
wp option get blogname --url=…/sub/                                 →  Sub
wp option get blogname --url=http://localhost:11044/ --url=…/sub/   →  Sub
wp option get blogname --url=…/sub/ --url=http://localhost:11044/   →  Multisite Probe
wp plugin activate --all --exclude=akismet --exclude=hello          →  Plugin 'akismet' activated. (hello left inactive)
```

Both plugins were deactivated again afterwards.
