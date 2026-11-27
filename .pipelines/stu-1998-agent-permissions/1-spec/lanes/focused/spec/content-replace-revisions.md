# Replacing a page's whole content: what WordPress keeps (observed 2026-11-27)

Probe: `mcp-probe.mjs` (beside this file) against this worktree's `studio mcp`, as the pipeline agent
`stu-1998-agent-permissions-spec-producer-focused`, on a fresh local site (admin password elided).

```
CALL site_create {"name":"Revision Probe"} 3650ms
CALL wp_cli {"nameOrPath":"Revision Probe","command":"post list --post_type=revision --fields=ID,post_parent --format=count"} 385ms
RESULT "0"
CALL wp_cli {"nameOrPath":"Revision Probe","command":"post update 2 --post_content=<!-- wp:paragraph --><p>Replaced whole content</p><!-- /wp:paragraph -->"} 460ms
RESULT "Success: Updated post 2.\n"
CALL wp_cli {"nameOrPath":"Revision Probe","command":"post list --post_type=revision --post_parent=2 --fields=ID,post_parent,post_content"} 479ms
RESULT "ID\tpost_parent\tpost_content\n4\t2\t<!-- wp:paragraph --><p>Replaced whole content</p><!-- /wp:paragraph -->\n"
CALL wp_cli {"nameOrPath":"Revision Probe","command":"eval 'echo defined(\"WP_POST_REVISIONS\") ? var_export(WP_POST_REVISIONS, true) : \"undefined\";'"} 636ms
RESULT "true"
CALL site_delete {"nameOrPath":"Revision Probe"} 492ms
```

## What it shows

- Revisions are on (`WP_POST_REVISIONS` is `true`), and the update ran at once, with no question.
- The update stored one revision, holding the new content. The Sample Page's original content,
  written by the WordPress install, was not kept as a revision, so this replacement could not be
  undone from the page's revisions.
