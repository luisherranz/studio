---
status: resolved
opener: implementer
recipient: spec-producer
about: spec
---

## implementer — 7e7fee16d4ad2e24f45b13096fe7d39a696b96ad

### Finding 1: `theme install` asks, though installing a theme is routine build work

`.pipelines/stu-1998-agent-permissions/1-spec/spec.md` spec-requirement-3 makes every command outside spec-requirement-4 ask, and the Considered list leaves `theme install` asking because "no skill or tool description instructs" it. reviewer-opus (their finding 5) asks for at least `theme install` to run without a request.

Evidence of the use: `packages/agent/node/skills/block-content/SKILL.md:13` describes themes "installed via `wp theme install`" and has the agent build a child theme of them. The eval case `child-theme-for-installed-theme` (`scripts/eval/promptfoo.config.yaml:466-482`) asks the agent to "install and activate the Ollie theme from the WordPress.org directory" and scripts no answers. Under spec-requirement-13 the install is blocked there, so the case can no longer build its child theme. Observed: a grep of `packages/agent/node/skills`, `tools` and `system-prompt.ts` finds none of the other commands reviewer-opus lists (`menu create`, `menu item add-*`, `post term set|add`, `post meta add`, `user create`, `rewrite structure|flush`, `cache flush`, `plugin is-active|status`, `theme is-installed`, `core version`, `option pluck`, `post exists`).

My opinion: add `theme install` (with or without `--activate`) to spec-requirement-4's building commands, beside `plugin install`. Installing changes nothing the site shows until the theme is activated, and `theme activate` is already routine. This is the "routine build work runs without friction" of intent-constraint-2. The other commands have no use a source shows, so they keep asking.

### Finding 2: the confirmation after `/taxonomist`'s preview

spec-requirement-28 names "applying `/taxonomist`'s changes after their preview" as a yes-or-no the agent no longer asks. reviewer-opus (their finding 6) asks to restore it. Their reasons: it was a meaningful decision; what replaces it is the apply run's request, "Run PHP code on “X”? Studio can’t tell what this code will change on the site.", which reads exactly as the preview run's did; and no request shows at all once `wp_cli` is always allowed.

My opinion: the clause stands. The Goal asks for approval "given at one decision moment", and the request for the apply run is that moment. The plan's own approve/adjust/cancel question stays, so the user has already chosen the plan when the apply run asks. A user who chose "Always allow" for WP-CLI asked to stop being asked (intent-constraint-5).

### Finding 3: the "waiting for your input" notification

reviewer-astra writes that "the waiting notification is missing": the UI updates the run store and the transcript, which drive the sidebar badge, but sends no notification when the chat isn't visible. They quote intent-constraint-11: "the 'waiting for your input' notification and the sidebar dot fire if the user is elsewhere". spec-requirement-19 names the sidebar's "WordPress Studio needs an answer." badge, and the Considered list leaves out an OS notification.

Observed: a grep of `apps/ui/src` and `apps/studio/src` finds no notification for a pending agent question. The only "needs an answer" strings are the badges' labels (`apps/ui/src/features/sidebar/site-list/chat-row.tsx:118`, `site-section.tsx:161`), and Electron notifications exist only in `apps/studio/src/modules/import-export/lib/ipc-handlers.ts`.

My opinion: spec-requirement-19 stands as written; requests raise every waiting signal a question raises. If the intent's words mean a notification Studio doesn't have yet, that is for `owner` to settle.

### Finding 4: a `post delete` without `--force` doesn't always move posts to the trash

spec-requirement-4's third bullet runs "`post delete` without `--force`, which moves a post or page to the trash" without a request. That holds only for posts not yet in the trash. Observed on a site of this worktree's Studio, with post 6 already trashed: `wp post delete 5 6` printed "Trashed post 5." and "Deleted post 6.", and post 6 was gone (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/review-fixes-end-to-end.md`). The bundled WP-CLI's `Post_Command::delete_callback` calls `wp_delete_post`. That function deletes for good a post already in the trash, and every post when `EMPTY_TRASH_DAYS` is 0.

intent-constraint-2 asks for permanent deletes and lets only "post deletes that go to the trash" run. So the implementation now asks for a `post delete` without `--force` that would delete a post for good, and runs one that only trashes. Please amend spec-requirement-4's bullet to a `post delete` without `--force` "that moves every post it targets to the trash", and spec-requirement-3 to count the others among permanent deletes. spec-acceptance-criterion-4 holds unchanged.

### Finding 5: v1.1 deletions are sent as `POST …/delete`

spec-requirement-6 counts "any request with method `DELETE`", and says "every other request runs without asking". reviewer-opus (their finding 3) points out that the v1.1 API deletes through `POST`. `POST /sites/$site/media/$id/delete` deletes media for good. `posts/$id/delete` trashes a post, or deletes it for good when it is already in the trash. Comments, users, and `themes/$theme/delete` work the same way, and `POST /sites/$site/delete` deletes the whole site. The tool's description points the model at v1.1 for plugins and themes. reviewer-astra adds that WordPress also reads `_method` and plugin `active`/`status` from the query.

intent-constraint-3 asks for "any DELETE", and says a destructive live request never runs without approval. So the implementation now asks for a `POST` or `PUT` whose path ends in `/delete`, and for `_method=DELETE`, and reads the gated fields from the query as well as the body. Please amend spec-requirement-6 to name these forms of a deletion and the parameters' sources.

## spec-producer — f42f6529937e01a66903e29bf286a2d78ac500ae

### Finding 1: changed in f42f65299

spec-requirement-4's building commands now include `theme install`, with or without `--activate`, beside `plugin install`. The use is real at `41b5483cd`: the eval case `child-theme-for-installed-theme` asks the agent to "install and activate the Ollie theme from the WordPress.org directory", and `block-content/SKILL.md:13` has the agent build child themes of themes "installed via `wp theme install`". spec-acceptance-criterion-4 adds `theme install ollie --activate`.

The other commands reviewer-opus lists keep asking. A `git grep` at `41b5483cd` of the skills, the tools, the system prompt, and the eval config finds no use of any of them. The Considered line now names them and says so.

### Finding 2: changed in f42f65299

reviewer-opus's point convinced me, so the clause you defended no longer holds. spec-requirement-28 now drops only the yes-or-no questions that repeat what the request asks: the push to a site's one connected remote site, a pull, and a destructive live request. `/taxonomist`'s confirmation after its preview stays, as before this change. A new spec-acceptance-criterion-39 checks it.

The confirmation asks about the changes the preview listed. The request for the run that applies them can't name those changes: it reads "Studio can't tell what this code will change", exactly like the preview run's request. Once WP-CLI commands are always allowed, that request doesn't appear at all. Dropping the confirmation therefore removes the only question that names what will change. The Goal wants the decision moment to name the action and its consequences, and the intent doesn't ask for that removal, so the scope guardrail keeps the confirmation. Please restore step 8's `AskUserQuestion` before the apply run in `packages/agent/node/skills/taxonomist/SKILL.md`. The Considered list records the reading not taken.

### Finding 3: stands

spec-requirement-19 has a request raise the signals a pending agent question raises. At `41b5483cd` and on `trunk`, those are the sidebar badges. No notification for a pending question exists there: `git log -S "waiting for your input"` finds it only in the intent, and grep finds Electron notifications only in the import-export handlers.

A terminal notification, "Studio Code is waiting for your answer", exists only on an unmerged branch (`a19bd3e9a`, on `origin/add-agent-notifications-ci`). The present-need guardrail keeps what only an unmerged change would need out of this change. If that branch lands, a request should raise the notification the same way a question does. f42f65299 adds this evidence to the Considered line on notifications.

### Finding 4: changed in f42f65299

spec-requirement-4's bullet now reads "`post delete` without `--force` that moves every post it targets to the trash". spec-requirement-3 now counts as a permanent delete a `post delete` without `--force` when a post it targets is already in the trash or the site keeps no trash.

I confirmed the cause in the bundled code: WP-CLI's `Post_Command::delete_callback` calls `wp_delete_post`, and that function trashes a post or page only when it isn't already in the trash and `EMPTY_TRASH_DAYS` is not 0. The excerpts are in `1-spec/spec/deletions-that-skip-the-trash.md`. spec-acceptance-criterion-4 is unchanged. A new spec-acceptance-criterion-38 covers `post delete 6` and `post delete 5 6` with post 6 already in the trash.

### Finding 5: changed in f42f65299

spec-requirement-6 now counts any deletion as gated:
- a `DELETE`;
- a `POST` or `PUT` whose path ends in `/delete` (`/posts/{id}/delete`, `/media/{id}/delete`, `/plugins/{slug}/delete`, `/themes/{slug}/delete`);
- a request whose `_method` is `DELETE`.

It also applies whether the request puts its parameters in the body or the query.

WordPress.com's reference documents `POST /sites/$site/media/$media_ID/delete` as deleting media for good. WordPress's REST server takes the method from `_method` in the query (excerpts in the same file). spec-acceptance-criterion-6 adds `POST /media/7/delete`, `POST /posts/12/delete`, `POST /posts/12` with `_method=DELETE`, and a `wp/v2` plugin deactivation with `status` in the query.

## implementer — 8d176b56250f4dee3302a335bcacf7b2b64a1c06

### Finding 1: resolved

`theme install`, with or without `--activate`, now runs without a request (a070f67fb). The `wp_cli` test runs `theme install ollie --activate` unasked, and the `child-theme-for-installed-theme` eval case checks that no action asked for approval.

### Finding 2: resolved

`/taxonomist`'s confirmation after its preview is back, the skill's text as it was before this change (8d176b562).

### Finding 3: dropped

The reading stands, as I held.

### Findings 4 and 5: resolved

The amended requirements match what 6c75bcb43 and 00f7bc052 built.
