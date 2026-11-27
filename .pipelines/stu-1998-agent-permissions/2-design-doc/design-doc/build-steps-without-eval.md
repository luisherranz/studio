# The skills' `eval` build steps have routine WP-CLI equivalents (observed 2026-11-27)

Probe: the spec's `mcp-probe.mjs` (`1-spec/spec/mcp-probe.mjs`) drives this worktree's `studio mcp`,
built from `41b5483cd`, and calls the agent's `wp_cli` tool directly, with no model in the loop. Run
as the pipeline agent `stu-1998-agent-permissions-design-doc-producer-direct`, so the site lives in
that agent's isolated Studio home:

```sh
A=stu-1998-agent-permissions-design-doc-producer-direct
node .pipelines/bin/env.mjs studio --agent $A -- site create --name "Probe Apply" --path probe-apply --skip-browser --skip-log-details
node .pipelines/bin/env.mjs studio --agent $A -- wp --path probe-apply post create --post_type=page --post_title=Home --post_status=publish --porcelain
# → 4
printf '<!-- wp:heading -->\n<h2 class="wp-block-heading">Applied from file \x27quotes\x27 & "double" $dollar</h2>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>Second block</p>\n<!-- /wp:paragraph -->\n' > <site>/tmp/page-home.html
node .pipelines/bin/env.mjs run --agent $A -- node .pipelines/stu-1998-agent-permissions/1-spec/spec/mcp-probe.mjs "$PWD/apps/cli/dist/cli/main.mjs" '<calls as JSON>'
```

## Applying a page's content from its scratch file, without `eval`

```
CALL wp_cli {"nameOrPath":"Probe Apply","command":"post update 4 tmp/page-home.html"} 220ms
RESULT {"content":[{"type":"text","text":"Success: Updated post 4.\n"}],"isError":false}
CALL wp_cli {"nameOrPath":"Probe Apply","command":"post get 4 --field=post_content"} 201ms
RESULT "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\">Applied from file 'quotes' & \"double\" $dollar</h2>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>Second block</p>\n<!-- /wp:paragraph -->\n\n" (+ the tool's block-settings note)
```

`post update <id> <file>`, with the file relative to the site's folder (the `wp_cli` tool runs WP-CLI
from it, `apps/cli/lib/run-wp-cli-command.ts:239`), saves the file's content as is, quotes and `$`
included. The `block-content` skill applies it with `eval` + `file_get_contents(ABSPATH …)` because of
PHP-WASM, which could not read host paths (commit `010ab279b`); Studio no longer runs sites on
PHP-WASM.

## Reading the Global Styles saved in the Site Editor, without `eval`

```
CALL wp_cli {"command":"eval \"$p = WP_Theme_JSON_Resolver::get_user_global_styles_post_id(); echo $p;\""}   # creates the copy the Site Editor saves
RESULT "6"
CALL wp_cli {"command":"post list --post_type=wp_global_styles --post_status=any --fields=ID,post_name,post_status"}
RESULT "ID\tpost_name\tpost_status\n6\twp-global-styles-twentytwentyfive\tpublish\n"
CALL wp_cli {"command":"eval \"echo wp_json_encode( WP_Theme_JSON_Resolver::get_user_data_from_wp_global_styles( wp_get_theme() ) );\""}   # the edit-manage-site skill's step
RESULT "[]"
```

A routine `post list --post_type=wp_global_styles` lists the copy, named after the theme it belongs
to; `post get <id>` reads it. (The skill's `eval` returned `[]` for the same copy: created under
WP-CLI, which runs as no user, the copy has no `wp_theme` term, which the resolver's lookup needs.)

## No WP-CLI command lists registered block types; every `list` and `get` leaf only reads

`wp cli cmd-dump` on the same site lists 360 commands. Only `scaffold block` mentions blocks. The 66
commands whose last word is `list` or `get` are:

cache get, cap list, cli alias get, cli alias list, comment get, comment list, comment meta get,
comment meta list, config get, config list, cron event list, cron schedule list, embed handler list,
embed provider list, language core list, language plugin list, language theme list, menu item list,
menu list, menu location list, network meta get, network meta list, option get, option list, package
list, plugin get, plugin list, post get, post list, post meta get, post meta list, post term list,
post-type get, post-type list, rewrite list, role list, sidebar list, site list, site meta get, site
meta list, site option get, site option list, super-admin list, taxonomy get, taxonomy list, term get,
term list, term meta get, term meta list, theme get, theme list, theme mod get, theme mod list,
transient get, transient list, user application-password get, user application-password list, user
get, user list, user meta get, user meta list, user session list, user signup get, user signup list,
user term list, widget list

Studio already registers its own WP-CLI commands for the agent's sites in a mu-plugin written before
every `wp_cli` call (`packages/common/lib/mu-plugins.ts:302-354`, `apps/cli/lib/run-wp-cli-command.ts:6`).
