---
status: open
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
