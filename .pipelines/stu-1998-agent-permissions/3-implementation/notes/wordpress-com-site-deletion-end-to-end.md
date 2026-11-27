# Deleting a WordPress.com site, with live changes always allowed (observed 2026-11-27)

Run in this worktree's isolated Studio (`node .pipelines/bin/env.mjs … --agent stu-1998-agent-permissions-implementer`),
with the scripted model of `end-to-end-with-a-scripted-model.md`. Destructive changes to live
WordPress.com sites were set to "Always allow" through `PATCH /api/user-preferences` of `studio ui`, the
route Settings writes through (`"alwaysAllowedTools":["wpcom_request"]`), and set back to none
afterwards. No WordPress.com login existed (`studio auth status`: "Authentication token is invalid or
expired"), so no request could reach WordPress.com; site ID 1 is a placeholder.

## `studio code --json` from a shell

```
CALL wpcom_request {"siteId":1,"method":"POST","path":"/delete","apiNamespace":""}
CALL wpcom_request {"siteId":1,"method":"POST","path":"!/sites/1/delete","apiNamespace":""}
CALL wpcom_request {"siteId":1,"method":"POST","path":"/plugins/jetpack/install","apiNamespace":""}
```

NDJSON, summarized (each `tool_execution_end`):

```
TOOL call_1 wpcom_request isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. Tell the user what you wanted to do."]
TOOL call_2 wpcom_request isError=false ["Not run: this action needs the user’s approval, and no one is here to give it. Tell the user what you wanted to do."]
TOOL call_3 wpcom_request isError=true  ["WP.com API request failed (POST /plugins/jetpack/install): Not logged in to WordPress.com. Ask the user to log in with `studio auth login`."]
turn.completed success
```

Both forms of the site deletion were blocked; the always-allowed plugin install was sent, and failed
only for want of a login.

## Terminal `studio code`, through `expect` in a 160×60 pty (ANSI stripped)

`CALL wpcom_request {"siteId":1,"method":"POST","path":"/delete","apiNamespace":""}`, then Escape:

```
 WordPress.com API POST /delete            ← the call's row, until the request arrived
 Delete the WordPress.com site “1”?
 The site and everything on it will be deleted — this cannot be undone.

   Yes, go ahead
   No, stop

 ↑↓ choose · enter confirm · esc No, stop
 × Live site change denied
 ⏺ Tool results: Not run: the user declined this action. Do not call it again. Acknowledge their decision and ask what they would like to do instead.
```

The request offered no "Always allow" although the tool was always allowed. The site is named by its
ID because the name lookup needs a login.
