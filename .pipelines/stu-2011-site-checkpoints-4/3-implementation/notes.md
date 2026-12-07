---
status: done
---

# Implementation notes

## Done

- Checkpoint store `apps/cli/lib/checkpoints.ts`: one SQLite file per site at `<config>/checkpoints/<siteId>/checkpoints.sqlite`, saves storing only what changed, exact restore, delete, cleanup by age and the 5 GB cap, with its tests (758803578).
- `studio checkpoint create|list|restore|delete|prune`, top level and under the hidden `site` group, and the `restore` site operation kind (7f84ba760).
- "Before pull" and "Before import" in `import`, `pull` and `pull-archive`, with a hidden `--no-checkpoint`; the turn's host skips them, `studio mcp`'s host doesn't (cfe2e06c5). The turn's host skips them only for the site its prompt checkpointed and for a site its agent created in that turn (1995bc516).
- A checkpoint per Studio Code prompt in `runAgentTurn`, recorded on `studio.user_prompt` as `checkpoint` or `checkpointError` (5bc4bd33c).
- `@studio/common/sites/checkpoints.ts`: the CLI-backed functions, and removing and measuring checkpoint folders; `site delete` removes the site's store (df4cf5dd4).
- The app and site checkpoint settings, read and written through `user-preferences.ts` and `sites/metadata.ts` (5d51ecc06).
- IPC handlers, preload, `apps/local` routes, the `ipc`, `local` and fake connectors, and the `/version` capability (7b85a5e31).
- UI: the site's Checkpoints section, Save checkpoint in the site menu, "Restore to before this" and the no-checkpoint note on messages, confirmations, the Usage group shown signed out, the storage-limit notice, and the Add site flow importing and pulling without a checkpoint (4010e987a).
- CLI e2e: `apps/cli/commands/checkpoint/tests/checkpoint.e2e.test.ts` and the extended `apps/cli/commands/tests/import.e2e.test.ts` (f9102d0b0).
- Desktop e2e: `apps/studio/e2e/checkpoints.test.ts` (9a21fcfe7).
- Documentation: `sites.md` (Checkpoints section, site menu, settings, delete, troubleshooting), `cli.md`, `import-export.md`, `sync.md`, `studio-code/index.md`, `debugging/index.md`, `apps/cli/README.md`, and the operation lists in `docs/design-docs/cli.md` and `cli-host-communication.md` (2cb3a42fb).
- From reading the net diff as a reviewer: "Delete all" refuses a site id that doesn't name one folder in the checkpoints folder (1b92daca1, a117a42d7); each checkpoint row's Restore and Delete buttons are described by the row's details (0b2549688); restore reuses the store's not-found error, the delete functions are documented, and `--no-checkpoint` joins the import and pull builders without reshaping them (846770b73); the retention fallback comes from `DEFAULT_CHECKPOINT_RETENTION`, and the storage-limit warning keeps the warnings' default duration (576471986).

- A checkpoint row's prompt is cut to two lines, and its details (date, what deleting frees, then the chat's name, left out when the chat is named by that prompt) to two more, each shown whole on hover (7328d5a07).

## Remaining

- None.

## Decisions

- Chunks are 16 KB minus 64 bytes and the store's pages 64 KB: four uncompressed chunks fill a page, and a few changed rows of a 6.5 MB database add about 36 KB (probe: `3-implementation/notes/probe-chunk-size.test.ts`, output `3-implementation/notes/probe-chunk-size-output.txt`). Chunks are deflated, except for files that are already compressed.
- The database is copied with `backup( source, dest, { rate: 2 ** 31 - 1 } )`, so all pages go in one step.
- Checkpoint ids are 8 random hex characters; an internal `seq` orders them, so ids aren't reused after the store folder is removed.
- Restore holds the `restore` operation, refuses a MySQL site before anything else, stops a running site, saves "Before restore" of the stopped site, rewrites only the paths whose versions differ and always the database (removing `-wal`, `-shm` and `-journal`), then starts the site again with `startWordPressServer( site, logger, 'restore' )`. `'restore'` joined `SiteStartCommand` and its row in `docs/design-docs/analytics-tracks.md`.
- "Before restore" checkpoints are cleaned up like automatic ones; only manual ones are kept forever.
- `saveCheckpoint` and `pruneCheckpoints` take a `storageCap` option (default 5 GB) so the store tests can exercise the cap with megabytes.
- Settings: `preferences.checkpointsEnabled`, `preferences.checkpointRetention` as `'7' | '30' | '90' | 'forever'` (`CHECKPOINT_RETENTIONS`), `preferences.checkpointCapNotice { siteName, shown }`, and the optional site field `checkpointsEnabled` (also in `siteDetailsSchema`). All are optional fields, so `CONFIG_VERSION` is unchanged.
- `SAVE_CHECKPOINT` joined the Site, Pull and Sync logger actions, and `CANCELLABLE_PULL_ACTIONS`: cancelling during the save leaves the site untouched.
- The existing pull, pull-archive and import unit suites replace `cli/lib/checkpoints` with a double, because their sites aren't real folders; the store has its own tests, and the CLI e2e tests run the real one.
- The turn's host overrides `sites.create`, `sites.import` and `sync.pull`. It notes, for the current turn, the id of the site the prompt's checkpoint holds and the folder of each site it creates, and `runAgentTurn` clears both as each turn starts, because a terminal chat runs every turn through one host. Its import and pull pass `skipCheckpoint` only for those sites to `importIntoSite` and `pullIntoSite` in `apps/cli/ai/host.ts`; `cliAgentHost` (`studio mcp`) always passes `skipCheckpoint: false`.
- The turn tests check the option the agent's import and pull pass, as the host tests do, with the commands replaced by doubles. That the commands save the checkpoint and stop when it fails is proven by the import and pull tests and the import e2e test.
- `ConnectorCapabilities.checkpoints` is optional: `ipc` sets it, `local` reads it from `/version`'s `capabilities.checkpoints`, and the in-memory connector sets it. Settings sections that need it carry `SectionCapabilities.checkpoints`.
- Signed out, Usage keeps today's sign-in notice and disabled AI and limit meters, and adds the Checkpoints group, which works; the design's "everything else there still needs a sign-in" is met by leaving the rest disabled.
- The storage-limit notice is the `useCheckpointCapNotice` hook in `data/queries/use-checkpoints.ts`, mounted once in `app-providers.tsx`.
- Agent skills in `skills/` and `wp-files/skills/` are unchanged: the spec leaves agent instructions about checkpoints out.
- `deleteAllCheckpoints` checks that the site id names one folder directly in the checkpoints folder, because `DELETE /sites/:id/checkpoints` passes the id from the request and `..` would otherwise remove the config folder. It doesn't look the site up in the config: `site delete` removes the site from the config before removing its checkpoints.
- `studio checkpoint restore` looks the id up before stopping the site, so a mistyped id leaves a running site running.
- Each checkpoint row's buttons take the row's description through `SettingsRow`'s function child, as the agent-apps rows do, rather than putting the prompt (which can be long) into their names.
- `SettingsRow` has `clampTitle`, which cuts the title to two lines and sets the whole title as its native tooltip. The project's ESLint rule forbids styling the field primitive's parts from a feature (`studio/no-primitive-overrides`), so the clamp is a class `SettingsRow` passes to `FieldTitle`. A row's details are a span clamped the same way, as the skills library clamps descriptions.

## Failed approaches

- `backup( …, { rate: -1 } )`: Node rejects a non-positive rate.
- Requiring the site in the config before "Delete all": `site delete` then left the store behind, because the site leaves the config first (caught by `apps/cli/commands/site/tests/delete.test.ts`).

## Assumptions

spec-assumption-1: observed: `checkpoint.e2e.test.ts` › "saves a running site while it serves pages and WP-CLI writes…" saves during page loads and a concurrent `wp option update`, restores that checkpoint, and gets 200 from the site and from wp-admin with an auto-login cookie; the restored title is the value before or during the save (`3-implementation/notes/cli-e2e-output.txt`). In `studio ui`, "Restore to before this" removed a file and reverted an option written after the message, and the site served 200 again.

design-doc-assumption-1: observed: on `ck-one`, three idle saves took 1093 ms (first), 390 ms and 391 ms; three saves during continuous page loads and two `wp option update` writes took 475, 461 and 462 ms, with every page load 200 (15–26 per save) and every write exit 0 (`3-implementation/notes/time-saves.mjs`, output `3-implementation/notes/save-timing-output.txt`). The e2e test above also asserts every page load during the save returns 200.

Store growth and deletion (design-doc-decision-1's assumption): observed: `apps/cli/lib/tests/checkpoints.test.ts` › "adds no data when nothing changed, and kilobytes for a small change…" and "deleting the oldest/middle/latest checkpoint frees about what it reports and leaves every other one restoring exactly" pass.

## Checks

- observed: before 1995bc516, a `studio code --json --path ck-one` turn whose agent ran `site_import` into the existing site `ck-target` saved the prompt's checkpoint for `ck-one` and none for `ck-target`, which the import overwrote. After it, the same turn lists "Before import" on `ck-target`, and a turn in a chat with no site whose agent created "Agent Bakery" and imported into it leaves that site with no checkpoints (`3-implementation/notes/agent-pull-import-checkpoints.txt`).
- Light and dark, in `studio ui`: the Checkpoints list with a three-paragraph prompt, a long first prompt, and a short second prompt in a chat named by a long one. Titles and details stop at two lines with an ellipsis, short ones keep one, and colors follow the theme in both (`ui-long-prompt-light.png`, `ui-long-prompt-dark.png`).

- Light and dark, in `studio ui` (`node .pipelines/bin/env.mjs ui up`), emulating `prefers-color-scheme`, with real data from a scripted Studio Code turn:
  - "Restore to before this" beside a sent message, revealed on hover with Copy and Reply (`ui-message-restore-light.png`, `ui-message-restore-dark.png`);
  - the restore confirmation, its text and the destructive Restore button (`ui-restore-confirm-light.png`, `ui-restore-confirm-dark.png`);
  - the site's Checkpoints section: the automatic setting and the rows with origin, date and frees (`ui-site-checkpoints-light.png`, `ui-site-checkpoints-dark.png`);
  - Usage signed out with the Checkpoints group (`ui-usage-signed-out-light.png`, `ui-usage-signed-out-dark.png`);
  - the site menu's Save checkpoint… item (`ui-site-menu-light.png`, `ui-site-menu-dark.png`) and the save dialog (`ui-save-dialog-light.png`, `ui-save-dialog-dark.png`).
  - Every control used theme colors in both schemes; saving from the dialog listed "From the menu" in `studio checkpoint list`, and the restore from the message ran end to end.
- Desktop e2e in the container: `checkpoints.test.ts`, and `chat`, `import`, `import-export`, `sites` and `app-settings`, all passing; after the review fixes, `checkpoints`, `sites` and `import` again (9 tests passing); after the Checkpoints list change, `checkpoints`, `sites` and `app-settings` (10 tests passing); after the turn host's change, `chat` and `checkpoints` (4 tests passing). The container is Linux, so macOS-only behavior is untested; the change touches none.
- CLI e2e: `checkpoint`, `import`, `site-management`, `start-stop` and `sync-interactive`, 25 tests passing after the last change to the commands (`3-implementation/notes/cli-e2e-output.txt`). No CLI e2e file runs a Studio Code turn, so the turn host's change is checked by its unit tests and the CLI runs recorded above.
- Unit: 233 files, 3147 tests passing, covering every test file the change adds or modifies and the tests of the modules it changes; after the review fixes, the suites they touch again (common checkpoints, `apps/local` routes, site delete, the checkpoint commands and store, import, pull, `apps/ui` checkpoints, settings and data).
- With the CLI: deleting a site removes its checkpoints folder, with no warning.
- `npm run typecheck`, `npm run knip`, oxlint, Prettier and ESLint on the changed files: clean.
- agent-evals: not affected. The change adds no agent tool, changes no tool result shape, and leaves the system prompt and skills alone; `studio.user_prompt` entries gain fields the agent doesn't read.

## Failures not caused by the change

- An import into a site switched to MySQL as the FAQ describes, with no MySQL server configured, fails with "Could not locate the SQLite integration plugin.". observed: the message comes from `wp-files/sqlite-command/src/SQLiteDatabaseIntegrationLoader.php:68`, which the change doesn't modify (`git diff --stat cb038875 -- wp-files apps/cli/lib/import-export` is empty), and a MySQL site skips the checkpoint block in `apps/cli/commands/import.ts`, so its import runs today's path. The MySQL e2e test asserts only that the import saves no checkpoint and reports no checkpoint error.

## Left out

From the spec and design doc, kept out here too:

- Progress in the chat while a prompt waits for its checkpoint; updating an open Checkpoints list when the CLI or the agent adds one; telling the agent its site was restored; checkpoint settings in `studio config set`; `studio checkpoint delete --all`; a per-site breakdown in Usage; opening the chat from a row; checkpoints before other operations that overwrite a site; agent instructions or skills about checkpoints; a time limit on a prompt's checkpoint (spec, scope and present-need).
- A size-and-time check that skips reading unchanged files; one store shared by every site; the chat's session id on prompt checkpoints; a "Checkpoints" item in the site menu; raising `engines.node` to 22.16; following symlinks; lenient parsing of unknown operation kinds (design doc, least-machinery, scope and present-need).

Kept out while building:

- Reloading the site preview after a restore. It would show the restored site at once; the preview shows it on its next load. The spec doesn't ask for it (present-need).
- Refusing a cancel while the "Before pull" checkpoint saves. A cancel then stops the pull before it changes the site, which is what a cancel promises, so nothing guards it (least-machinery).
- Reporting the restore's own error when the restart after a failed restore also fails. The restart's error is shown instead; both failing at once is rare, and "Before restore" still returns the site (normal-use).
- One byte-size formatter shared by `studio checkpoint list` and the app. The CLI and `apps/ui` each keep a short one, since sharing it would add a module both import for a few lines (least-machinery).
- One schema for the storage-limit notice. `config/schema.ts` and `user-preferences.ts` each spell its two fields, as they do for other preferences: the config schema can't import `user-preferences.ts`, which reads the config (least-machinery).
- Screenshots of the storage-limit notice and the signed-in Usage panel. The notice needs a site past 5 GB, and signed-in Usage a WordPress.com login, which this Studio doesn't have; `checkpoints.test.tsx` covers the notice's behavior.
