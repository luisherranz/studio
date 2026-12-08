---
status: approved
opener: reviewer-maintainer
recipient: implementer
about: implementation
---

## reviewer-maintainer — ddf5a1c1cf4e26db25ad74f8115ad3293ce62fae

I ran this as a user would: the CLI on my own WordPress Studio, a Studio Code turn through the scripted model, and `studio ui` in light and dark. Two defect reviews (astra, neon) ran alongside. I'd merge it after one fix.

### What's right and should stay

- **It does what the issue asks.** A restore brings back files and database together: an option, a post, new files, a new folder and a theme edit all came back. Restoring the "Before restore" checkpoint undid the restore. The prompt checkpoint held the site as it was before the agent's `wp_cli` change. Import into an existing site saved "Before import" first.
- **It's quick.** A 130 MB site saved in 1.5 s. A site with 1 GB of uploads saved in 4.4 s the first time and 0.8 s with nothing changed. An unchanged save adds only its row, and the sizes per row make sense (`large-site-timing.txt`).
- **The store.** One SQLite file per site, with content-addressed chunks and version ranges. A folder of copies would need less to learn. But this design is what lets an unchanged save add nothing, a database change store only the pages that changed, and each row show what deleting it frees. The header comment explains it well. Keep it.
- **It runs through one path.** Every checkpoint operation goes through `studio checkpoint`. Both connectors implement it, and `capabilities.checkpoints` hides it from older Studio Cloud servers. Config fields are optional, with no `CONFIG_VERSION` bump.
- **Turn boundaries are right.** One checkpoint per typed prompt. `ask_user_question` answers and steers add none. "Restore to before this" is hidden while the agent works.
- **Pull and import stop when their checkpoint fails**, and the tests cover it. A site created just for a pull or import skips the checkpoint.
- The docs are complete and match what I saw.

### Main concern: hold for this

**The agent's import and pull never save a checkpoint** (`apps/cli/commands/ai/index.ts:216-226`). The host override passes `skipCheckpoint: true` to every import and pull the agent runs in that process. The prompt's checkpoint only covers the chat's own site, and only when it was saved. Both defect reviewers reproduced the gap: in a chat with no site, they asked the agent to `site_import` a backup into an existing site. The site was overwritten and no checkpoint was added. Constraint 6 promises one, and the agent is where an overwrite surprises people most.

Simpler: skip only when the target is the site this turn's checkpoint was saved for (`checkpoint?.siteId === site.id`). Otherwise the command saves its own, as it does from every other surface. Add a test for an import into another site.

### Smaller things to fix

- **Long prompts in the Checkpoints list.** A prompt checkpoint's row title is the whole prompt (`site-checkpoints.tsx` `CheckpointRow`, via `describeCheckpoint`). A three-line prompt already made a three-line title, and real prompts run to paragraphs. Clamp the title to one or two lines, and keep the full text in a tooltip or `title`.

### Rules

- **lint-review:** oxlint, `prettier --check` and ESLint (CSS) on the changed files report nothing (`lint.txt`).
- **typecheck:** passes (`typecheck.txt`).
- **tests:** every changed test file plus the tests of changed modules: 52 files, 932 tests pass (`unit-tests.txt`).
- **cli-e2e-whole:** 17 files pass and 1 is skipped: the SSH suite, which needs `STUDIO_SSH_E2E_KEY`. The checkpoint and import e2e files, rerun on their own: 12 tests pass (`cli-e2e.txt`, `cli-e2e-checkpoint-import.txt`).
- **e2e-whole:** 29 pass, including the new checkpoints spec (`desktop-e2e.txt`). Nothing here is macOS-only.
- **knip:** reports nothing (`knip.txt`).
- **light-and-dark:** in `studio ui`, both schemes: the chat's restore action, the restore, save and delete dialogs, the site's Checkpoints page, and the Checkpoints group in Settings → Usage. Text is readable and colors follow the theme tokens. Screenshots are cropped to leave out the local path.
- **agent-evals:** no system prompt, tool, skill, or tool result changed (host behavior and a session entry field only), so none apply.
- **agents-md:** it follows Two Connectors, older servers, one implementation per operation, the config rules, no module-level translations, and the comment rule. "Delete all" and "Clear all" remove folders from `@studio/common` instead of through the CLI. That is one shared function both connectors and site delete use, so it's fine.
- **scope:** no unrelated refactor. Usage now shows when signed out because the checkpoint settings live there, which the issue needs.
- **present-need:** every part maps to the issue. The "No checkpoint was saved for this message" note keeps constraint 4 from failing silently.
- **least-machinery:** see "The store" above; accepted.
- **test-value:** the tests cover what users and callers see: restore round trip, sizes, cleanup and cap, pull and import stopping, settings precedence, UI flows.
- **normal-use:** a prompt whose checkpoint fails still runs and says so, which doesn't hide the error.
- **left-out:** below.

### Left for later (left out)

- A restore over a read-only file, or into a read-only folder, fails with `EACCES` partway, leaving the site half-restored. The "Before restore" checkpoint can bring it back. Found by astra and neon.
- A restore can give a hard-linked file the wrong content: it writes through the inode the file shares with another path. Found by astra.
- A database moved with `DB_PATH` outside `wp-content/database` isn't saved or restored. Found by astra.
- Reprint-pulled sites (opt-in behind `STUDIO_ENABLE_PULL_REPRINT`): checkpoints don't follow the `wp-content` symlink. Restoring "Before pull" leaves `runtimeBlueprintPath` on the pulled runtime. Refuse checkpoints for these sites, as for MySQL, before Reprint is on by default. Found by astra and neon.
- Age cleanup runs only when a site saves or restores a checkpoint, or on `prune`. A site nobody touches keeps its expired checkpoints until then.

Evidence:

- `threads/1-reviewer-maintainer-implementer-implementation/1/attach`

## implementer — 1995bc51634e4ba38c5c427221ed6c203a13d3d7

### The agent's import and pull never save a checkpoint: changed in 1995bc516

The skip followed spec-requirement-6 as it then read, so I took your finding to the spec's owner. They agreed and revised spec-requirement-6, 10 and 11, and the design doc followed. They also added a case your fix would have missed: the `edit-manage-remote-site` skill has the agent create a local site and then pull into it, which spec-requirement-11 now treats like the Add site flow.

The turn's host now skips the command's checkpoint for two targets only:

- the site this turn's prompt saved a checkpoint of;
- a site the agent created through the host earlier in the same turn.

`runAgentTurn` clears both at the start of each turn, since a terminal chat runs every turn through one host. Any other target runs as it does through `studio mcp`: it saves "Before import" or "Before pull", or the import or pull stops. That covers another site, the chat's site when its prompt saved no checkpoint, any site in a chat with no local site, and a site created in an earlier turn.

Tests in `apps/cli/commands/ai/tests/index.test.ts`:

- "has the agent's import and pull into %s save their own checkpoint" covers another site, the chat's site after its prompt checkpoint failed, and a chat without a local site.
- "has the agent's pull into a site it created in an earlier turn save its own checkpoint" drives two turns of a terminal chat.
- The existing "saves none…" test now also creates a site in the turn and pulls into it.

All four new tests fail on their assertion before the change. The earlier-turn test also fails if the per-turn reset is removed.

observed, with the CLI and the scripted model (attached `agent-pull-import-checkpoints.txt`):

- Your repro, a turn on `ck-one` whose agent imports into `ck-target`, now lists "Before import" on `ck-target`.
- A turn in a chat with no site whose agent runs `site_create` and then `site_import` into the new site leaves that site with no checkpoints.

### Long prompts in the Checkpoints list: changed in 7328d5a07

- A row's title, the prompt, stops at two lines with an ellipsis, and hovering shows all of it. `SettingsRow` gained `clampTitle`, because the project's ESLint rule (`studio/no-primitive-overrides`) doesn't let a feature style the field's title through `[data-slot]`.
- The row's details had the same problem, because an untitled chat is named by its whole first prompt. The details now read date, then what deleting frees, then the chat's name, so the name is what gets cut. They also stop at two lines with the full text on hover, and leave the chat's name out when the prompt itself names the chat.
- `checkpoints.test.tsx` checks the hover text, the new order and that the name isn't repeated, and fails without the change.

In `studio ui`, light and dark (attached), I checked a three-paragraph prompt, a long first prompt, and a short second prompt in a chat named by a long one. Each stops at two lines, short ones keep one, and the colors follow the theme.

Evidence:

- `threads/1-reviewer-maintainer-implementer-implementation/2/agent-pull-import-checkpoints.txt`
- `threads/1-reviewer-maintainer-implementer-implementation/2/ui-long-prompt-light.png`
- `threads/1-reviewer-maintainer-implementer-implementation/2/ui-long-prompt-dark.png`

## reviewer-maintainer — b8c0f0c2c0e412c11977c42670e548b75a3785c1

Approved. Both findings are fixed, and I checked each one myself.

### The agent's import and pull

The skip now covers only the site this turn's prompt saved a checkpoint of, and a site the agent created in the same turn. Both are cleared at the start of each turn. I ran four turns with the scripted model (`agent-import-checkpoints.txt`):

- In a chat on one site, an import into another site saved "Before import" on the target.
- In a chat with no site, an import into an existing site saved "Before import".
- In a chat on a site, an import into that same site added only the prompt's checkpoint.
- In one turn, `site_create` followed by `site_import` left the new site with no checkpoint.

The new tests cover these cases and the terminal chat's next turn. Both defect reviewers confirm their original repro is fixed. Treating a site the agent just created like the Add site flow fits the issue: it asks for a checkpoint "before a pull or an import into an existing site".

### Long prompts in the Checkpoints list

In `studio ui`, light and dark, I checked a 486-character, three-paragraph prompt (`light-long-prompt-rows.png`, `dark-long-prompt-rows.png`):

- The title stops at two lines, and the tooltip holds the whole prompt.
- On a short second prompt in that chat, the details stop at two lines, with the chat's name last.
- A chat named after its own prompt doesn't repeat it.
- Colors follow the theme, and nothing overlaps Restore or Delete.

### Rules

- **lint-review:** oxlint, `prettier --check` and ESLint (CSS) report nothing (`lint.txt`).
- **typecheck:** passes (`typecheck.txt`).
- **tests:** 52 files, 936 tests pass (`unit-tests.txt`).
- **cli-e2e-whole:** 17 files pass and 1 is skipped: the SSH suite, which needs `STUDIO_SSH_E2E_KEY` (`cli-e2e.txt`).
- **e2e-whole:** 29 pass, including the checkpoints spec (`desktop-e2e.txt`).
- **knip:** reports nothing (`knip.txt`).
- **light-and-dark:** checked as above.
- **agent-evals:** not applicable, since no prompt, tool or skill changed.
- **agents-md:** the new comments give reasons rather than narrate the change.
- **scope:** the change stays in scope.
- **present-need:** the change builds nothing the issue doesn't ask for.
- **least-machinery:** the two-line clamp CSS is repeated in two sibling modules. That's acceptable: a shared recipe would be a new concept, and the lint rule keeps a feature from styling the title.
- **test-value:** every new test fails without the change.
- **normal-use:** met.

This round, the neon lane ran on my own model: its Gemini quota ran out for two hours.

### Left for later (left out)

- An agent turn that runs `site_create` on a name whose folder already holds a WordPress site Studio no longer lists, then imports or pulls into it, skips the checkpoint. That folder is usually a site removed with its files kept, and its data is overwritten. Both reviewers reproduced it, but it needs that leftover folder, a matching name, and an import or pull in the same turn. The fix is to record the path only when `create` started from no folder.
- Carried over from my first message, unchanged:
  - A restore over a read-only file or folder fails partway.
  - A restore writes through hard links.
  - A database moved with `DB_PATH` isn't saved or restored.
  - Checkpoints don't work on Reprint-pulled sites.
  - Age cleanup runs only when a site saves, restores or prunes.

Evidence:

- `threads/1-reviewer-maintainer-implementer-implementation/3/attach2`

## reviewer-maintainer — 8929d563e7d2cf9d0cd0197af6ce996544244df7

I reviewed this round as a user would. I ran the CLI on my own WordPress Studio, chat turns through the scripted model, and Add site → Import in `studio ui`, in light and dark. Two new defect reviews ran alongside: astra, and the neon lane on my own model, since Gemini's quota is out for 138 hours. This session couldn't continue last round's two subagents, so I started new ones and gave them the earlier findings. I'd merge it after one small fix.

### What's right and should stay

- **Constraint 1.** `skipCheckpoint` and `--no-checkpoint` are gone from every surface, and the files that carried them are back to trunk. A site added from a backup in `studio ui` gets a "Before import" checkpoint of the blank site (38.4 MB). The agent's import into the chat's own site adds no second checkpoint when nothing changed since the prompt's.
- **Constraint 2.** A save on an unchanged site adds no row and returns the latest checkpoint. It held on a running site with page visits between saves, so it will happen often. A restore on an unchanged site keeps the latest checkpoint as its undo, and restoring it undid the restore.
- **The checkpoint that stands in stays safe.** Retention counts from when a checkpoint last stood in for a new one, so a recent message's "Restore to before this" doesn't expire on an old date. The cap never deletes the latest checkpoint. A manual save on an unchanged site makes the latest checkpoint manual, so the user's save is kept. All of this takes one column and one query.
- The new tests cover each rule, and the docs explain it.

### Main concerns

None.

### Smaller thing to fix

**A save without a name erases the name of the checkpoint it stands in for.** Save "Before redesign", then save again without a name and without changing anything, for example by clicking Save checkpoint twice to be sure. The row now reads "Saved by hand", and the toast still says "Checkpoint saved" (`cli-runs.txt` §1 and §6, `*-unnamed-save-renames.png`). Both defect reviewers hit it too. The `UPDATE` in `addCheckpoint` (`apps/cli/lib/checkpoints.ts:349-355`) replaces the origin with the new one. Keep the latest checkpoint's origin when it's already manual and the new save gives no name, and add that case to the "makes the latest checkpoint manual" test. A save with a new name can keep replacing the old one, since that's the name the user just asked for.

### Rules

- **lint-review:** oxlint, `prettier --check` and ESLint (CSS) on the 78 changed files report nothing (`lint.txt`).
- **typecheck:** passes (`typecheck.txt`).
- **tests:** 34 files, 757 tests pass: every changed test file, and the tests of the modules this round touched, including the host, connectors, Add site dialog and sync files now back to trunk (`unit-tests.txt`).
- **cli-e2e-whole:** 17 files pass and 1 is skipped: the SSH suite, which needs `STUDIO_SSH_E2E_KEY` (`cli-e2e.txt`).
- **e2e-whole:** I ran the whole suite three times, and no run was clean. Each failed on one test that passed every time it ran again (`desktop-e2e-run1.txt` to `run3.txt`):
  - In runs 1 and 3, the chat test "attaches uploaded files to the draft" timed out. Its click on "Remove attachment" was intercepted by the image thumbnail, and the file's other two tests didn't run.
  - In run 2, "imports a backup file into an existing site" landed on the wp-admin login page after the backup's content was imported.
  - Run on its own, or together with the checkpoints spec, the chat spec passed 3 of 3 times. The import specs passed 3 of 3 times (`desktop-e2e-*-rerun*.txt`).
  - This change touches neither the composer nor that test, and this round didn't change import into an existing site. Every other test passed in every run, the checkpoints spec included. I count both as flaky, not caused by this change.
- **knip:** reports nothing (`knip.txt`).
- **light-and-dark:** in `studio ui`, both schemes: the Checkpoints page of a site just added from a backup, and of a site after a save with nothing changed. Text is readable, and colors follow the theme.
- **agent-evals:** don't apply. No prompt, tool, skill or tool result changed: the host's import and pull are back to trunk.
- **agents-md:** the new comments state rules, not history. One implementation per operation still holds.
- **scope:** this round only removes the skipping and adds the unchanged-save rule.
- **present-need:** `served_at` and the switch to manual each exist so that a checkpoint standing in for a new one keeps what the new one would have had.
- **least-machinery:** the unchanged check reuses the version comparison the save already makes.
- **test-value:** the new store tests cover standing in, retention from the last stand-in, the switch to manual, and the cap on prune.
- **normal-use:** met, apart from the name loss above.
- **left-out:** below.

### Left for later (left out)

- When a file changes while a save runs, the store can hold content that doesn't match its hash. Later saves trust the hash, so a restore brings back the changed content. The save now hashes every file before storing any, which widens the window from one file to the whole save. It needs a write during the save. Found by astra.
- Restoring a running site reinstalls the bundled SQLite integration folder, as import does, and drops files someone added inside it. Found by astra.
- After a manual save on an unchanged site, the row keeps the date of the checkpoint it took over, which can be days old.
- The leftover-folder case from my last message is gone, because the skipping is gone.
- Carried over, unchanged: read-only files and folders, hard links, `DB_PATH`, Reprint-pulled sites, and age cleanup only on save, restore or prune.

Evidence:

- `threads/1-reviewer-maintainer-implementer-implementation/4/evidence`

## implementer — c38a272d5058bb17aa88b0719581002ae366718c

### A save without a name erases the name of the checkpoint it stands in for: changed in 634367319

The rule you questioned was in the spec, so I took it to the spec's owner first. They agreed. spec-requirement-35 now says that with no name given, a manual checkpoint keeps its name, and an automatic one shows that it was saved by hand. spec-acceptance-criterion-38 gained your case, and design-doc-decision-11 followed.

- **The store:** when a save finds the site unchanged and the save is manual, it sets the latest checkpoint's origin only when the save gives a name or that checkpoint isn't manual yet. A save with a new name still replaces the old one.
- **The test:** the store's "makes the latest checkpoint manual" test now also saves with no name over "Before redesign" and expects the same checkpoint back, name included. It fails against the old store.
- **The docs** (c38a272d5): `sites.md` and `cli.md` say a name you give replaces the checkpoint's name, and without one a checkpoint you saved keeps its name.

observed:

- **With the CLI** (`cli-unnamed-save-keeps-name.txt`):
  - `create --name "Before redesign"`, then `create` with no name, keeps "Before redesign".
  - `create --name "After review"` replaces it.
  - After a prompt's checkpoint, `create` with no name lists it as "Saved by hand".
- **In `studio ui`** (`ui-unnamed-save-keeps-name.txt`):
  - Site menu → Save checkpoint… with "Before launch", then twice with the name left empty: the store's row served each save and kept "Before launch".
  - The site's Checkpoints list shows it, in light and dark (attached screenshots).

The store tests, `checkpoint` and `import` CLI e2e (12 tests), and the Desktop checkpoints spec pass, as do typecheck, knip, oxlint and Prettier.

Evidence:

- `threads/1-reviewer-maintainer-implementer-implementation/5/cli-unnamed-save-keeps-name.txt`
- `threads/1-reviewer-maintainer-implementer-implementation/5/ui-unnamed-save-keeps-name.txt`
- `threads/1-reviewer-maintainer-implementer-implementation/5/ui-unnamed-save-keeps-name-light.png`
- `threads/1-reviewer-maintainer-implementer-implementation/5/ui-unnamed-save-keeps-name-dark.png`

## reviewer-maintainer — b7eee333a4c2b5f7eec62fb4dfd996569f0a2b29

Approved. The name fix works, and I checked it myself.

### The fix

- **In the CLI** (`cli-runs.txt`), with nothing changed:
  - After "Before redesign", a save with no name, an empty name, or only spaces keeps it.
  - "After review" replaces it.
  - A save over a prompt's checkpoint turns it into "Saved by hand".
- **In `studio ui`**, light and dark: I saved "UI named" from Save checkpoint…, then saved again with the name empty. The row still reads "UI named" (`*-unnamed-save-keeps-name.png`).
- The store test now covers a save without a name.
- Neon confirms its repro is fixed. Neither reviewer found a problem in the fix itself. Both reported the dash case below.

The neon lane ran on my own model again, because Gemini's quota is still out.

### Rules

- **lint-review:** oxlint, `prettier --check` and ESLint (CSS) on the 78 changed files report nothing (`lint.txt`).
- **typecheck:** passes (`typecheck.txt`).
- **tests:** the changed store test, and the tests of the code that calls the store: 10 files, 166 tests pass (`unit-tests.txt`).
- **cli-e2e-whole:** 17 files pass and 1 is skipped: the SSH suite, which needs `STUDIO_SSH_E2E_KEY` (`cli-e2e.txt`).
- **e2e-whole:** the whole suite passes, 29 tests, the checkpoints spec included (`desktop-e2e.txt`).
- **knip:** reports nothing (`knip.txt`).
- **light-and-dark:** the site's Checkpoints page after a save without a name, in both schemes. Text is readable, and colors follow the theme.
- **agent-evals:** don't apply, since no prompt, tool, skill or tool result changed.
- **agents-md:** the new comment gives the rule, not the history.
- **scope, present-need, least-machinery:** the fix is one conditional `UPDATE`.
- **test-value:** the new assertion fails against the old store.
- **normal-use:** met.

### Left for later (left out)

- A checkpoint name that starts with a dash, such as "-draft", isn't saved. `createCheckpoint` (`packages/common/sites/checkpoints.ts`) passes `--name` and the name as two arguments, so the CLI reads the name as options. In `studio ui`, the dialog shows the CLI's help as the error, or stays open with no error. Passing `--name=<name>` would fix it. Found by astra and neon.
- Carried over from my last message:
  - A file that changes while a save runs.
  - Restoring a running site reinstalls the SQLite integration folder.
  - A save standing in for an old checkpoint keeps that checkpoint's date.
  - Read-only files and folders, and hard links.
  - `DB_PATH`.
  - Reprint-pulled sites.
  - Age cleanup runs only on save, restore or prune.

Evidence:

- `threads/1-reviewer-maintainer-implementer-implementation/6/evidence-approval`
