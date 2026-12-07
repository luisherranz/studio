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
