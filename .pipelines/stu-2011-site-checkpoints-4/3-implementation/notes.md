---
status: done
---

# Implementation notes

## Done

- Checkpoint store `apps/cli/lib/checkpoints.ts`: one SQLite file per site at `<config>/checkpoints/<siteId>/checkpoints.sqlite`, saves storing only what changed, exact restore, delete, cleanup by age and the 5 GB cap, with its tests (758803578).
- `studio checkpoint create|list|restore|delete|prune`, top level and under the hidden `site` group, and the `restore` site operation kind (7f84ba760).
- "Before pull" and "Before import" in `import`, `pull` and `pull-archive` (cfe2e06c5). Every surface runs them with no way to skip them: the Add site flow, `studio ui`'s routes, the IPC handlers, and both agent hosts, the Studio Code turn's included (25d418bd4).
- A checkpoint per Studio Code prompt in `runAgentTurn`, recorded on `studio.user_prompt` as `checkpoint` or `checkpointError` (5bc4bd33c).
- A save on a site unchanged since its latest checkpoint adds nothing and returns that checkpoint, for a prompt, a pull, an import, a restore or a manual save. A manual one makes it manual with the name given, and age cleanup counts from when it last served (9541a07d3, 5a50e47b3). Given no name, a manual checkpoint keeps its name (634367319, docs c38a272d5).
- The storage cap keeps the site's latest checkpoint after every save and on `prune` (a81b73b9d).
- `@studio/common/sites/checkpoints.ts`: the CLI-backed functions, and removing and measuring checkpoint folders; `site delete` removes the site's store (df4cf5dd4).
- The app and site checkpoint settings, read and written through `user-preferences.ts` and `sites/metadata.ts` (5d51ecc06).
- IPC handlers, preload, `apps/local` routes, the `ipc`, `local` and fake connectors, and the `/version` capability (7b85a5e31).
- UI: the site's Checkpoints section, Save checkpoint in the site menu, "Restore to before this" and the no-checkpoint note on messages, confirmations, the Usage group shown signed out, and the storage-limit notice (4010e987a). A checkpoint row's prompt and details are cut to two lines (7328d5a07). Two messages one checkpoint serves both offer the restore (e7dee1c7c).
- CLI e2e: `apps/cli/commands/checkpoint/tests/checkpoint.e2e.test.ts` and the extended `apps/cli/commands/tests/import.e2e.test.ts` (f9102d0b0, bc6c4f9ba).
- Desktop e2e: `apps/studio/e2e/checkpoints.test.ts` (9a21fcfe7).
- Documentation: `sites.md` (Checkpoints section, site menu, settings, delete, troubleshooting), `cli.md`, `import-export.md`, `sync.md`, `studio-code/index.md`, `debugging/index.md`, `apps/cli/README.md`, and the operation lists in `docs/design-docs/cli.md` and `cli-host-communication.md` (2cb3a42fb). Unchanged sites, sites added from a backup or a remote site, and the cap keeping the latest checkpoint (cd25b3f00).
- From reading the net diff as a reviewer: "Delete all" refuses a site id that doesn't name one folder in the checkpoints folder (1b92daca1, a117a42d7); each checkpoint row's Restore and Delete buttons are described by the row's details (0b2549688); restore reuses the store's not-found error and the delete functions are documented (846770b73); the retention fallback comes from `DEFAULT_CHECKPOINT_RETENTION`, and the storage-limit warning keeps the warnings' default duration (576471986).

## Remaining

- None.

## Decisions

- Chunks are 16 KB minus 64 bytes and the store's pages 64 KB: four uncompressed chunks fill a page, and a few changed rows of a 6.5 MB database add about 36 KB (probe: `3-implementation/notes/probe-chunk-size.test.ts`, output `3-implementation/notes/probe-chunk-size-output.txt`). Chunks are deflated, except for files that are already compressed.
- The database is copied with `backup( source, dest, { rate: 2 ** 31 - 1 } )`, so all pages go in one step.
- Checkpoint ids are 8 random hex characters; an internal `seq` orders them, so ids aren't reused after the store folder is removed.
- A save hashes every path first, then compares them with the versions the latest checkpoint holds. When every path matches and none is gone, it sets that checkpoint's `served_at` in the save's transaction and returns it. A manual save also sets its origin, unless the save gives no name and the checkpoint is already manual. Otherwise it adds a checkpoint as before.
- `served_at` is a nullable column of `checkpoints`. Age cleanup compares `COALESCE( served_at, created_at )` with the cutoff. `createdAt` in what the commands report stays the time the checkpoint was saved.
- The cap deletes the oldest non-manual checkpoint below `MAX( seq )`, so `cleanUp` takes no "just saved" argument and `prune` spares the latest too. Age cleanup spares no checkpoint by position: a served one has `served_at` of now.
- Restore holds the `restore` operation, refuses a MySQL site before anything else, stops a running site, saves "Before restore" of the stopped site (or lets the latest serve), rewrites only the paths whose versions differ and always the database (removing `-wal`, `-shm` and `-journal`), then starts the site again with `startWordPressServer( site, logger, 'restore' )`. `'restore'` joined `SiteStartCommand` and its row in `docs/design-docs/analytics-tracks.md`.
- "Before restore" checkpoints are cleaned up like automatic ones; only manual ones are kept forever.
- `saveCheckpoint` and `pruneCheckpoints` take a `storageCap` option (default 5 GB) so the store tests can exercise the cap with megabytes.
- Settings: `preferences.checkpointsEnabled`, `preferences.checkpointRetention` as `'7' | '30' | '90' | 'forever'` (`CHECKPOINT_RETENTIONS`), `preferences.checkpointCapNotice { siteName, shown }`, and the optional site field `checkpointsEnabled` (also in `siteDetailsSchema`). All are optional fields, so `CONFIG_VERSION` is unchanged.
- `SAVE_CHECKPOINT` joined the Site, Pull and Sync logger actions, and `CANCELLABLE_PULL_ACTIONS`: cancelling during the save leaves the site untouched.
- The existing pull, pull-archive and import unit suites replace `cli/lib/checkpoints` with a double, because their sites aren't real folders; the store has its own tests, and the CLI e2e tests run the real one.
- The turn tests run the real store at the `studio code` `runCommand` boundary. The agent's pull and import go through `cliAgentHost` as `studio mcp`'s do, so no turn test covers them: the import and pull tests and the import e2e test prove the commands save their checkpoint, and the scripted-model runs under Checks prove the turn reaches it.
- `ConnectorCapabilities.checkpoints` is optional: `ipc` sets it, `local` reads it from `/version`'s `capabilities.checkpoints`, and the in-memory connector sets it. Settings sections that need it carry `SectionCapabilities.checkpoints`.
- Signed out, Usage keeps today's sign-in notice and disabled AI and limit meters, and adds the Checkpoints group, which works; the design's "everything else there still needs a sign-in" is met by leaving the rest disabled.
- The storage-limit notice is the `useCheckpointCapNotice` hook in `data/queries/use-checkpoints.ts`, mounted once in `app-providers.tsx`.
- Agent skills in `skills/` and `wp-files/skills/` are unchanged: the spec leaves agent instructions about checkpoints out.
- `deleteAllCheckpoints` checks that the site id names one folder directly in the checkpoints folder, because `DELETE /sites/:id/checkpoints` passes the id from the request and `..` would otherwise remove the config folder. It doesn't look the site up in the config: `site delete` removes the site from the config before removing its checkpoints.
- `studio checkpoint restore` looks the id up before stopping the site, so a mistyped id leaves a running site running.
- Each checkpoint row's buttons take the row's description through `SettingsRow`'s function child, as the agent-apps rows do, rather than putting the prompt (which can be long) into their names.
- `SettingsRow` has `clampTitle`, which cuts the title to two lines and sets the whole title as its native tooltip. The project's ESLint rule forbids styling the field primitive's parts from a feature (`studio/no-primitive-overrides`), so the clamp is a class `SettingsRow` passes to `FieldTitle`. A row's details are a span clamped the same way, as the skills library clamps descriptions.
- `studio checkpoint create` and `restore` keep their messages when the latest checkpoint serves ("Checkpoint <id> saved" names that one): the design gives callers no way to tell, and nothing acts on it.
- A store saved by a build of this branch before 9541a07d3 has no `served_at` column, so saves and `prune` on it fail with SQLite's "no such column". No released build wrote one. "Delete all" or "Clear all" removes it.

## Failed approaches

- `backup( …, { rate: -1 } )`: Node rejects a non-positive rate.
- Requiring the site in the config before "Delete all": `site delete` then left the store behind, because the site leaves the config first (caught by `apps/cli/commands/site/tests/delete.test.ts`).

## Assumptions

spec-assumption-1: observed: `checkpoint.e2e.test.ts` › "saves a running site while it serves pages and WP-CLI writes…" saves during page loads and a concurrent `wp option update`, restores that checkpoint, and gets 200 from the site and from wp-admin with an auto-login cookie; the restored title is the value before or during the save. It passes in the latest run (`3-implementation/notes/cli-e2e-output.txt`). In `studio ui`, "Restore to before this" removed a file and reverted an option written after the message, and the site served 200 again.

design-doc-assumption-1: observed: on `ck-one`, three idle saves took 1093 ms (first), 390 ms and 391 ms; three saves during continuous page loads and two `wp option update` writes took 475, 461 and 462 ms, with every page load 200 (15–26 per save) and every write exit 0 (`3-implementation/notes/time-saves.mjs`, output `3-implementation/notes/save-timing-output.txt`). The e2e test above also asserts every page load during the save returns 200.

Store growth and deletion (design-doc-decision-1's assumption): observed: `apps/cli/lib/tests/checkpoints.test.ts` › "adds nothing when nothing changed, database included, and kilobytes for a small change…" and "deleting the oldest/middle/latest checkpoint frees about what it reports and leaves every other one restoring exactly" pass.

Unchanged saves (design-doc-decision-11's assumption): observed: `apps/cli/lib/tests/checkpoints.test.ts` › "adds nothing when nothing changed, database included…", "makes the latest checkpoint manual, with the name given, when saved by hand with nothing changed…", "lets the latest checkpoint undo a restore of a site unchanged since it…" and "keeps an automatic checkpoint that serves a save for the retention counted from then" pass, and each fails against the store before 9541a07d3. On a running site, a second `studio checkpoint create`, a named one, and a restore of an unchanged site added none (`3-implementation/notes/cli-unchanged-saves.txt`).

## Checks

- A save with no name on an unchanged site, after 634367319:
  - With the CLI on `ck-rename`: `create --name "Before redesign"` then `create` kept "Before redesign"; `create --name "After review"` replaced it; after a prompt's checkpoint, `create` listed it as "Saved by hand" (`3-implementation/notes/cli-unnamed-save-keeps-name.txt`).
  - In `studio ui`, light and dark: Save checkpoint… named "Before launch", then twice with no name. The store's row served each save and kept the name, and the site's Checkpoints list shows "Before launch" (`3-implementation/notes/ui-unnamed-save-keeps-name.txt`, `ui-unnamed-save-keeps-name-light.png`, `ui-unnamed-save-keeps-name-dark.png`).
  - Unit tests of the CLI's lib, checkpoint, ai, command and site tests, `packages/common/sites`, the checkpoint routes and the app's checkpoints: 114 files, 1072 tests passing. CLI e2e `checkpoint` and `import`: 12 tests passing. Desktop e2e `checkpoints`: passing. Typecheck, knip, oxlint and Prettier: clean.
- The Studio Code agent's imports on the scripted model, in my own WordPress Studio: an agent that renamed the chat's site and then imported into it left "Before import" holding the rename; one that imported into the chat's site before changing anything left only the prompt's checkpoint, whose restore undid the import; one that created "Agent Cafe" in a chat with no site and imported into it left "Before import" on that site (`3-implementation/notes/agent-pull-import-checkpoints.txt`).
- Inspection: `git grep` finds no `skipCheckpoint`, `--no-checkpoint`, `importIntoSite` or `pullIntoSite` outside `.pipelines`. The Add site flow, `studio ui`'s import and pull routes, the IPC handlers and both agent hosts run `import` and `pull` as at `cb038875`.
- Light and dark, in `studio ui`, emulating `prefers-color-scheme`:
  - after Add site → Import with `local-backup.zip`, the new site's Checkpoints settings list "Before import", below the checkpoint of the chat's prompt that came after (`ui-add-site-before-import-light.png`, `ui-add-site-before-import-dark.png`);
  - a chat whose scripted agent asked a question and changed nothing: the answer added no checkpoint, both the question's prompt and the answer offer "Restore to before this" (`ui-shared-checkpoint-light.png`, `ui-shared-checkpoint-dark.png`), and restoring from the answer showed "Added Bakery restored" and added no checkpoint (`3-implementation/notes/ui-unchanged-answer.txt`);
  - the Checkpoints list with a three-paragraph prompt, a long first prompt, and a short second prompt in a chat named by a long one. Titles and details stop at two lines with an ellipsis, short ones keep one (`ui-long-prompt-light.png`, `ui-long-prompt-dark.png`);
  - "Restore to before this" beside a sent message, revealed on hover with Copy and Reply (`ui-message-restore-light.png`, `ui-message-restore-dark.png`);
  - the restore confirmation, its text and the destructive Restore button (`ui-restore-confirm-light.png`, `ui-restore-confirm-dark.png`);
  - the site's Checkpoints section: the automatic setting and the rows with origin, date and frees (`ui-site-checkpoints-light.png`, `ui-site-checkpoints-dark.png`);
  - Usage signed out with the Checkpoints group (`ui-usage-signed-out-light.png`, `ui-usage-signed-out-dark.png`);
  - the site menu's Save checkpoint… item (`ui-site-menu-light.png`, `ui-site-menu-dark.png`) and the save dialog (`ui-save-dialog-light.png`, `ui-save-dialog-dark.png`).
  - Every control used theme colors in both schemes.
- Desktop e2e in the container, after this turn's changes: `checkpoints`, `import`, `import-formats`, `import-export` and `chat`, 9 tests passing on the last run (`3-implementation/notes/desktop-e2e-output.txt`). Earlier: `sites` and `app-settings` too. The container is Linux, so macOS-only behavior is untested; the change touches none.
- CLI e2e: `checkpoint`, `import` and `sync-interactive`, 15 tests passing; `ssh` skips itself without a key (`3-implementation/notes/cli-e2e-output.txt`). Earlier: `site-management` and `start-stop`.
- Unit: 353 files, 4067 tests passing, covering every test file the change adds or modifies and the tests of the modules it changes (`apps/cli` commands, lib and ai, `apps/local`, `packages/common` sites and lib, `apps/ui` checkpoints, settings, sites, chats and data, `apps/studio` modules).
- With the CLI: deleting a site removes its checkpoints folder, with no warning.
- `npm run typecheck`, `npm run knip`, oxlint, Prettier and ESLint on the changed files: clean.
- agent-evals: not affected. The change adds no agent tool, changes no tool result shape, and leaves the system prompt and skills alone; `studio.user_prompt` entries gain fields the agent doesn't read, and the agent's import and pull return what they did.

## Failures not caused by the change

- An import into a site switched to MySQL as the FAQ describes, with no MySQL server configured, fails with "Could not locate the SQLite integration plugin.". observed: the message comes from `wp-files/sqlite-command/src/SQLiteDatabaseIntegrationLoader.php:68`, which the change doesn't modify (`git diff --stat cb038875 -- wp-files apps/cli/lib/import-export` is empty), and a MySQL site skips the checkpoint block in `apps/cli/commands/import.ts`, so its import runs today's path. The MySQL e2e test asserts only that the import saves no checkpoint and reports no checkpoint error.
- Desktop e2e `import-formats.test.ts` › "imports a backup file into an existing site" failed once, run with four other files: after "Import finished", the auto-login URL to `wp-admin/edit.php` landed on the login form, and the test took 37 s. The import and its checkpoint finished without error (admin credentials set in 1406 ms). observed: it passed alone (8.6 s) and with the same four files (8.6 s) on unchanged code (`3-implementation/notes/desktop-e2e-output.txt`).

## Left out

From the spec and design doc, kept out here too:

- Progress in the chat while a prompt waits for its checkpoint; updating an open Checkpoints list when the CLI or the agent adds one; telling the agent its site was restored; checkpoint settings in `studio config set`; `studio checkpoint delete --all`; a per-site breakdown in Usage; opening the chat from a row; checkpoints before other operations that overwrite a site; agent instructions or skills about checkpoints; a time limit on a prompt's checkpoint (spec, scope and present-need).
- A size-and-time check that skips reading unchanged files; one store shared by every site; the chat's session id on prompt checkpoints; a "Checkpoints" item in the site menu; raising `engines.node` to 22.16; following symlinks; lenient parsing of unknown operation kinds; a hidden `--no-checkpoint` on `import` and `pull`; ignoring the writes WordPress makes by itself when comparing with the latest checkpoint (design doc, least-machinery, scope and present-need).

Kept out while building:

- Reloading the site preview after a restore. It would show the restored site at once; the preview shows it on its next load. The spec doesn't ask for it (present-need).
- Refusing a cancel while the "Before pull" checkpoint saves. A cancel then stops the pull before it changes the site, which is what a cancel promises, so nothing guards it (least-machinery).
- Reporting the restore's own error when the restart after a failed restore also fails. The restart's error is shown instead; both failing at once is rare, and "Before restore" still returns the site (normal-use).
- One byte-size formatter shared by `studio checkpoint list` and the app. The CLI and `apps/ui` each keep a short one, since sharing it would add a module both import for a few lines (least-machinery).
- One schema for the storage-limit notice. `config/schema.ts` and `user-preferences.ts` each spell its two fields, as they do for other preferences: the config schema can't import `user-preferences.ts`, which reads the config (least-machinery).
- Screenshots of the storage-limit notice and the signed-in Usage panel. The notice needs a site past 5 GB, and signed-in Usage a WordPress.com login, which this Studio doesn't have; `checkpoints.test.tsx` covers the notice's behavior.
- Adding `served_at` to stores saved by earlier builds of this branch. It would let them keep working; no released build wrote one, and "Delete all" removes one (present-need, normal-use).
- Saying in `create` or `restore` output that the latest checkpoint served. It would tell a script nothing was added; the design gives callers no such signal and no caller acts on it (present-need).
- Observing the Add site flow's pull from a remote site in the app. It needs a WordPress.com or SSH account this Studio doesn't have; the Add site flow pulls through the same `pull` command, whose "Before pull" the pull and pull-archive tests prove.
