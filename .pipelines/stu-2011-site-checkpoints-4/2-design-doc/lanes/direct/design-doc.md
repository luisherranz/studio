# Design Doc: Site checkpoints: whole-site save points with rollback

## Overview

A checkpoint is a save point of a local site's whole folder, its database included, kept outside the folder so it can be restored later. WordPress Studio saves one at the start of each Studio Code prompt, before a pull or an import into an existing site, before every restore, and when the user asks. The site lists its checkpoints with Restore and Delete, and each user message whose prompt saved one offers "Restore to before this". The spec asks for three things that shape the design: checkpoints share stored data, so a checkpoint saved with no change adds nothing; a few changed database rows add kilobytes, not a copy of the database; and a running site keeps serving pages while a checkpoint is saved.

The CLI owns checkpoints. Each site gets one SQLite file outside its folder, a content-addressed store. A checkpoint is a record that points at the site folder's listing. Each folder listing names its entries, and each file is stored as fixed-size chunks keyed by their hash. A checkpoint therefore adds only the chunks and listings that changed since the site's other checkpoints. The database is copied with SQLite's backup API, which reads it consistently while the site runs and keeps the source's page layout, so a few changed rows change a few chunks. Every path that saves or restores runs in the CLI: the `studio checkpoint` commands, the Studio Code turn, and the pull and import commands. The Desktop app and `studio ui` reach checkpoints the way they reach preview sites: a shared `@studio/common` module runs those commands, and the IPC handlers and `apps/local` routes are thin wrappers around it. The app adds a site-scope Checkpoints settings section, "Save checkpoint" in the site menu, the message action, the settings rows, and a storage row in Usage.

## Architecture

New components:

- **Checkpoint store** (`apps/cli/lib/checkpoints/`). It is the only code that reads or writes the store format. It saves a site into the site's store, lists the site's checkpoints with the space each one frees, writes a checkpoint back into the site's folder, deletes checkpoints, and cleans them up by age and by the storage cap. It also decides whether a site gets automatic checkpoints. It holds no site operation itself; its callers hold the one they need.
- **`checkpoint` command group** (`apps/cli/commands/checkpoint/`): `create`, `list`, `restore`, `delete` and `prune`. Each is a `runCommand` that never prompts, plus a yargs handler that asks for confirmation in a terminal. `restore` holds the site for the whole restore and stops and starts the site.
- **Shared checkpoint module** (`packages/common/sites/checkpoints.ts`). It holds the zod schema of a checkpoint as the CLI reports it, and functions that run the commands through an `ExecuteCliCommand`, as `sites/snapshots.ts` does for previews. It also holds the two functions that act on store folders as a whole: the disk space every store uses, and removing one site's store or all of them.
- **Checkpoints UI** (`apps/ui/src/features/checkpoints/` with `data/queries/use-checkpoints.ts`): the site's Checkpoints section, the dialog that saves a checkpoint with an optional name, and the restore and delete confirmations. The `chats`, `settings` and `sites` features use them.

Modified components:

- The Studio Code turn (`apps/cli/commands/ai/index.ts`) saves the prompt's checkpoint and records it on the prompt's session entry. It also builds its agent host so that the agent's pull and import run without their own checkpoint.
- `import`, `pull` and `pull-archive` save "Before import" or "Before pull" under their site operation, before they change the site. Each also takes a hidden `--no-checkpoint` flag.
- `site delete` removes the site's store. `apps/cli/index.ts` registers the `checkpoint` group at the top level and under the hidden `site` group.
- Site operations gain a `restore` kind with its labels. The `preferences` section gains the app settings. The site record and `siteDetailsSchema` gain the per-site setting, written through `sites/metadata.ts`.
- `StudioUserPromptData` gains the checkpoint reference and the save failure.
- Both connectors, the IPC handlers and preload, the `apps/local` routes, and the local connector's server-version gate.
- App settings: General and Usage. Usage is no longer hidden when the user is signed out.
- The site menu, the user message in the transcript, and the Add site flow, which passes `--no-checkpoint`.

Untouched, but relevant:

- The agent's tools, system prompt and skills don't change, so no eval changes. The agent reaches checkpoints only through `studio checkpoint` in its shell.
- Export and push read only the site folder, which checkpoints never write to.
- Archiving and deleting a chat don't touch checkpoints.

Data flow:

- Prompt: app → `studio code sessions resume` → `runAgentTurn` → checkpoint store (in process) → `studio.user_prompt` entry with the checkpoint reference → agent.
- Pull or import: app, terminal, or `studio mcp` → `import`/`pull` command → checkpoint store (in process) → pull or import. A Studio Code turn's agent → turn host → `runCommand` with the checkpoint skipped.
- App action: `apps/ui` → connector → IPC handler or `apps/local` route → `@studio/common/sites/checkpoints.ts` → `studio checkpoint …` → checkpoint store. Exceptions: storage size, "Delete all" and "Clear all" act on store folders through the shared module, and the per-site setting is written through `sites/metadata.ts`.

## Decisions

design-doc-decision-1: One content-addressed SQLite store per site, outside the site folder

**Serves:** spec-requirement-1, spec-requirement-19, spec-requirement-20, spec-requirement-22, spec-requirement-23, spec-requirement-24
**Decision:** Each site's checkpoints live in one SQLite file in `<config dir>/checkpoints/<site-id>/`. A new `well-known-paths` helper names that folder. The store holds three kinds of data:

- **Chunks:** every file's content, split into fixed-size chunks and keyed by their hash. The chunk size is a multiple of the SQLite page size.
- **Folder listings:** each folder's entries, keyed by the listing's hash. An entry is a name, its kind (file, folder or symlink), its mode, and the hashes of its chunks or its listing. Symlinks are stored as links and not followed.
- **Checkpoint records:** an id, the time, the origin, and the hash of the site folder's listing.

Saving stores only the chunks and listings the store doesn't already hold. An unchanged folder keeps its listing, so a save with nothing changed adds only its record. Deleting a checkpoint deletes the data that no remaining checkpoint reaches, and the store shrinks on disk by about that much. A checkpoint frees what it reaches and no other checkpoint reaches; the list reports that size. A checkpoint appears only once its save is complete, and a save that fails leaves the store as it was. Concurrent operations on one store wait for each other instead of failing. The SQLite file and anything else in the folder belong to the store module. Every other component sees only the folder.
**Alternatives:**
- A full backup archive per checkpoint, reusing `studio export` and `studio import`. This is the simplest option, but every checkpoint is a copy of the site, which fails spec-requirement-19 and intent-constraint-5.
- Loose object files, as git keeps them. A first checkpoint would write thousands of small files: WordPress core alone is 3,783 files in 468 folders. Small files waste disk blocks, which makes "frees" inexact. Saves and cleanup would also need a lock of their own so that cleanup can't delete chunks a save is still writing. A SQLite transaction already gives both.
- The `git` binary or isomorphic-git. WordPress Studio doesn't bundle `git`, and Windows doesn't ship it. isomorphic-git is a new dependency, and it stores every version of a changed file whole, so every database change stores the database again.
- Filesystem clones (APFS `clonefile`, reflinks) or hardlinked snapshots. Clones aren't available on NTFS or ext4 and can't report what deleting one frees. Hardlinks copy the whole database on every change, and WordPress writing a file in place would change the snapshot too.
- One flat list of every file per checkpoint instead of folder listings. Its record would be hundreds of kilobytes for every change, so "50 CSS tweaks add a few KB" (intent-constraint-9) would fail.
- One store shared by every site, which would keep WordPress core once. It needs reference counting across sites for the per-site cap, for "frees", and for deleting a site. It's left out (Left out).

**Trade-offs:**
- Each site's first checkpoint stores the whole site: WordPress core alone is about 110 MB before compression. Compression is the implementer's choice.
- Every save reads and hashes every file of the site. WordPress core takes about 0.1 s, and a site with gigabytes of uploads takes seconds. The intent's answer for such sites is turning checkpoints off.
- A large first save holds the store's write lock until it ends, so a second save on the same site waits for it.

**Claims:**
- observed: WordPress core is 3,783 files, 110.1 MB, in 468 folders, hashed whole in 100–119 ms (`.pipelines/stu-2011-site-checkpoints-4/2-design-doc/lanes/direct/design-doc/probe-hash-wordpress-output.txt`).
- observed: `node:sqlite` is already a runtime dependency of the CLI (read `apps/cli/lib/static-export.ts:113-129`, `apps/cli/lib/site-versions.ts:105`).
- assumed: saving with no change adds no stored data, and a few-kilobyte change adds about that much (store test, Verification).

design-doc-decision-2: Copy the database with SQLite's backup API, in page-aligned chunks

**Serves:** spec-requirement-1, spec-requirement-2, spec-requirement-19
**Decision:** A save copies `wp-content/database/.ht.sqlite` with `node:sqlite`'s `backup()` while the site keeps running, and stores the copy as that file's content. The database's `-wal`, `-shm` and `-journal` files aren't stored, because the copy already includes them. A restore therefore leaves none of them, as with any file the checkpoint doesn't hold. Restoring writes the copy back as the database file while the site is stopped (design-doc-decision-5).
**Alternatives:**
- Copying the file as it is. A running site keeps the database in WAL mode, so recent commits live in `-wal` and the main file alone is stale.
- `VACUUM INTO`, as static export does. It is consistent, but it repacks the indexes. After one inserted row and two updated ones, 197 of 1,805 pages differed from the previous copy, against 9 of 1,839 with `backup()`.

**Trade-offs:** `backup()` needs Node 22.16 or later. The Desktop app bundles Node 24. A `studio` CLI run on Node 22.13–22.15 fails to save checkpoints (Risks).
**Claims:**
- observed: the SQLite driver connects in WAL mode by default (read `wp-files/sqlite-database-integration/wp-includes/database/sqlite/class-wp-sqlite-connection.php:121`). Studio switches back to rollback mode only at site start and import (read `apps/cli/lib/wordpress-server-manager.ts:252`, `apps/cli/lib/import-export/import/import-manager.ts:144`).
- observed: the page counts above come from a probe on the `playground-backup.zip` database grown to 7.5 MB (`.pipelines/stu-2011-site-checkpoints-4/2-design-doc/lanes/direct/design-doc/probe-sqlite-pages.mjs`, output in `probe-sqlite-pages-output.txt`). An unchanged database gave 0 new pages.
- observed: `backup()` is `@since v22.16.0` (read `node_modules/@types/node/sqlite.d.ts:672`). The Desktop app bundles the Node in `.nvmrc` (24.22.1) (read `scripts/download-node-binary.ts:24-32`).
- assumed: a copy saved while the site serves pages and WP-CLI writes restores to a consistent database (spec-assumption-1), and those requests don't fail during the copy (design-doc-assumption-1).

design-doc-decision-3: The CLI owns checkpoints through a `checkpoint` command group

**Serves:** spec-requirement-12, spec-requirement-26, spec-requirement-27, spec-requirement-28, spec-requirement-29
**Decision:**
- The `create`, `list`, `restore`, `delete` and `prune` subcommands act on the site at `--path`. The group is registered at the top level, so `studio --help` lists it, and under the hidden `site` group with the same builders.
- Each command reports its result once with `logger.reportResult`, in the schema of the shared module (Interfaces). `list` also prints a table, or JSON with `--format json`.
- Run in a terminal (`process.stdin.isTTY`), `restore` and `delete` confirm first. Without a terminal they don't prompt.
- The app's per-checkpoint actions (save, list, restore, delete) run these commands. Only the CLI reads the store format.

**Alternatives:**
- The Desktop main process and `apps/local` open the store through `@studio/common`. That makes two implementations of restore, which has to stop and start the site, and AGENTS.md's "One Implementation Per Site Operation" rules it out.
- Agent tools for checkpoints. spec-exclusion-2 rules them out.

**Trade-offs:** Each app action forks the CLI, as preview actions do.
**Claims:** observed: site verbs are registered at the top level, with a hidden `site` group for older scripts (read `apps/cli/index.ts:211-219`, `341-357`). Commands report results to the app through `reportResult`, which `runCliCommand` parses (read `apps/cli/logger.ts:136-140`, `packages/common/lib/cli-process.ts:355-375`).

design-doc-decision-4: Saving: when it happens, what it holds, and the cleanup that follows

**Serves:** spec-requirement-2, spec-requirement-12, spec-requirement-13, spec-requirement-14, spec-requirement-16, spec-requirement-17, spec-requirement-18, spec-requirement-30
**Decision:**
- A save holds no site operation and never stops the site.
- Automatic checkpoints (prompt, pull, import) are saved only when the site has them on and isn't a MySQL site. On is the site's setting when it has one, and otherwise the app's, which defaults to on. A MySQL site is one where `needsSqliteSetup` is false. A manual save or a "Before restore" save on a MySQL site fails with "MySQL sites aren't supported yet" and saves nothing.
- After every save, and on `prune`, the store cleans up that site:
  - It deletes automatic checkpoints older than the retention setting. The default is 30 days; Forever deletes none.
  - While the store is larger than 5 GB, it deletes the oldest automatic checkpoint other than the one just saved.
  - Manual checkpoints are never deleted by cleanup.
- The first time the cap deletes anything, on any site, the CLI records that site's name in `preferences`. The app shows that notice once and records it as shown. The CLI records the notice only once, ever.

**Alternatives:**
- Holding a site operation while saving. A prompt that starts while the site is starting would then lose its checkpoint to "busy".
- A timer that cleans up. The spec only asks for cleanup no later than the next save or `prune`.
- A CLI event for the cap notice. The app reads `preferences` on focus and on mount, which tells the user once without a new event.

**Trade-offs:**
- A save running while a restore, pull or import writes the site captures part of each state. The spec doesn't require more; the "Before" checkpoint holds the earlier state.
- The cap notice appears the next time the app reads preferences, not the moment the CLI deletes checkpoints.

**Claims:** observed: `needsSqliteSetup` is false exactly for a folder with `wp-config.php` and no `db.php`, `.ht.sqlite` or SQLite mu-plugin (read `packages/common/lib/sqlite-integration.ts:41-51`). The app's query client refetches with `staleTime: 0` and on window focus (read `apps/ui/src/data/core/query-client.ts:12-13`).

design-doc-decision-5: Restore holds the site, saves "Before restore", and rewrites the folder exactly

**Serves:** spec-requirement-1, spec-requirement-2, spec-requirement-3, spec-requirement-31, spec-requirement-33, spec-exclusion-3
**Decision:** `checkpoint restore <id>` acquires the site with a new `restore` operation kind, whose labels name a restore. A restore refuses to start while another operation holds the site, and other operations are refused while it runs, with the existing busy message. Under the operation it does these steps in order:

1. Save a "Before restore" checkpoint, whatever the on/off setting. When that fails, as it does on a MySQL site, the command fails and nothing else happens.
2. Stop the site if it's running.
3. Make the folder hold exactly the checkpoint's entries: contents, modes, empty folders and symlinks. Anything the checkpoint doesn't hold is removed.
4. Start the site again if it was running, preparing it as `studio start` does. This also happens after a failure in step 3, as import does.

It reports the "Before restore" checkpoint. Studio's settings for the site (name, PHP, domain, HTTPS, connections) are untouched.
**Alternatives:**
- Reusing the `import` kind, as pull does. The refusal would then name an import, but spec-requirement-31 requires naming the operation in progress.
- Restoring under the running server. PHP would keep serving from a database being replaced.

**Trade-offs:** A new kind is a value older builds' strict `siteOperationSchema` rejects, so an older build leaves the site out of its reads while a restore runs (Risks).
**Claims:** observed: operation kinds are a strict enum on the site record (read `packages/common/lib/site-operation.ts:22-46`). Import stops a running site under its operation and starts it again in `finally` (read `apps/cli/commands/import.ts:326-379`).

design-doc-decision-6: The turn saves the prompt's checkpoint and records it on the prompt's entry

**Serves:** spec-requirement-5, spec-requirement-6, spec-requirement-7, spec-requirement-9, spec-requirement-21, spec-exclusion-4
**Decision:** `runAgentTurn` saves the checkpoint for a local, non-remote chat site with automatic checkpoints on. It saves before the agent starts, so the result goes on the prompt's `studio.user_prompt` entry. The checkpoint's origin records:

- the displayed prompt;
- the chat's title as WordPress Studio shows it at that moment: its title, or else its first prompt;
- the session id.

The `studio.user_prompt` entry records `checkpoint: { siteId, id }`, or, when the save failed, `checkpointError` with the reason. On a failure the turn still runs, and the terminal chat prints a line saying no checkpoint was saved. Every prompt and every queued prompt goes through `runAgentTurn`, from the app or a terminal. Steered messages and answers to the agent's questions don't, so they save none. The record carries its own prompt and title, so archiving or deleting the chat leaves the row intact.
**Alternatives:**
- A separate session entry type for the checkpoint. That adds a type and a transcript branch for what is a fact about the prompt.
- Resolving the chat title when listing. A deleted chat's title would be lost (spec-requirement-21).

**Trade-offs:** A chat renamed later still shows the old title on its checkpoints. The prompt starts only after its checkpoint is saved, which takes seconds on a site's first checkpoint.
**Claims:** observed: one function runs every turn on both paths, and it refreshes the site before recording the prompt and starting the agent (read `apps/cli/commands/ai/index.ts:614-713`). Steers are recorded inside the running turn (`index.ts:722-753`). The chat title is the title, or else the first prompt (read `apps/ui/src/features/chats/session-view/session-chat-actions.tsx:4-7`).

design-doc-decision-7: "Before pull" and "Before import" inside the commands, skipped for the agent's turn and the Add site flow

**Serves:** spec-requirement-6, spec-requirement-10, spec-requirement-11, spec-requirement-13
**Decision:**
- The `import`, Reprint `pull` and archive `pull` commands save "Before import" or "Before pull" first thing under their `import` site operation, before they stop the site or write to it, and only when the run will change the site (not on `--dry-run`). When the save fails, the command fails and the site is unchanged. When automatic checkpoints are off, or the site is MySQL, it runs as today.
- Each `runCommand` takes an option that skips this checkpoint. The yargs builders expose it as the hidden `--no-checkpoint`.
- The CLI agent host takes the same choice. `studio mcp` keeps the default and saves. The host the Studio Code turn builds skips it, because the prompt's checkpoint already holds the site.
- The Add site flow passes `--no-checkpoint` through `importSiteFromBackup` and `pullSite`.

**Alternatives:**
- Detecting a new site from its record. `importComplete` and `status` don't tell a just-created site from an existing one that is first connected.
- A process-wide "inside a turn" flag that the commands read. It is hidden state, and `STUDIO_TRACKS_ORIGIN` can't tell a turn from a terminal run.
- Checkpointing in the callers instead of the commands. Every surface would repeat it.

**Trade-offs:** `--suppress-tracks-event` already marks the Add site import. It stays separate instead of gaining a second meaning.
**Claims:** observed: pull and import take the site under `import` (read `apps/cli/commands/import.ts:287`, `apps/cli/commands/pull.ts:429`, `apps/cli/commands/pull-archive.ts:293`). The turn builds its own host from `cliAgentHost`, while `studio mcp` uses `cliAgentHost` itself (read `apps/cli/commands/ai/index.ts:194-233`, `apps/cli/ai/runtimes/mcp/index.ts:275`). The host's pull and import call the commands' `runCommand` (read `apps/cli/ai/host.ts:159-160`, `220-235`). The Add site flow creates the site, then imports or pulls (read `apps/ui/src/features/sites/add-site-dialog/import-panel.tsx:99-127`, `connect-site.ts:143-166`).

design-doc-decision-8: Settings are optional config fields that the CLI resolves at save time

**Serves:** spec-requirement-13, spec-requirement-14, spec-requirement-15, spec-requirement-16
**Decision:**
- `preferences` gains three optional fields, read and written through `user-preferences.ts`:
  - `checkpointsEnabled`, on when absent;
  - `checkpointRetention`, 30 days when absent, also able to say 7 days, 90 days or Forever;
  - `checkpointCapNotice`, written by the CLI.
- The site record and `siteDetailsSchema` gain an optional `checkpoints` field, on or off. Absent means "Use app setting". It is written through `sites/metadata.ts` like `hideFrontendAdminBar`.
- `CONFIG_VERSION` doesn't change.
- The app shows the on/off switch and "Keep checkpoints for" in a Checkpoints group of App settings → General. "Use app setting / On / Off" sits at the top of the site's Checkpoints section.

**Alternatives:**
- A new App settings tab. The settings README says to try an existing tab first.
- Writing the per-site setting through `site set`. That command changes CLI-owned settings and restarts the site.

**Trade-offs:** none beyond the fields' encoding, which the implementer chooses inside these meanings.
**Claims:** observed: added optional fields need no version change (read `packages/common/lib/config/README.md:30-32`). Studio's own per-site settings are written through `sites/metadata.ts` (read `packages/common/sites/metadata.ts:8-34`).

design-doc-decision-9: The apps reach checkpoints through one shared module and connector methods, gated for older servers

**Serves:** spec-requirement-20, spec-requirement-24, spec-requirement-26, spec-requirement-32
**Decision:**
- `packages/common/sites/checkpoints.ts` runs `checkpoint list`, `create`, `restore` and `delete` through `runCliCommand`. It also computes the total size of the checkpoints folder and removes one or every store. The IPC handlers and `apps/local` routes are thin wrappers around it.
- The `Connector` gains the methods in Interfaces and a `checkpoints` capability. The `ipc` connector sets it true. The `local` connector sets it from the server version, with a check in `server-version.ts` for the release that ships checkpoints.
- Feature code hides every checkpoint control when the capability is false: the menu items, the section, the message action, the settings rows, and the Usage row.

**Alternatives:** A route in `apps/local` only. AGENTS.md says the Desktop app would then silently lack the feature.
**Trade-offs:** none.
**Claims:** observed: previews follow this pattern (read `packages/common/sites/snapshots.ts:96-104`, `apps/local/src/index.ts:2251-2255`). The local connector gates features on the server version (read `apps/ui/src/data/core/connectors/local/server-version.ts:28-36`).

design-doc-decision-10: Where the app shows checkpoints

**Serves:** spec-requirement-4, spec-requirement-7, spec-requirement-8, spec-requirement-12, spec-requirement-20, spec-requirement-21, spec-requirement-24, spec-requirement-25
**Decision:**
- **Checkpoints section.** The site-scope settings get a Checkpoints section. It shows the per-site setting, "Save checkpoint", "Delete all", and one row per checkpoint: date, origin, the space deleting it frees, Restore and Delete.
- **Site menu.** The site menu, which the sidebar's site menus reuse, gets "Save checkpoint…" and "Checkpoints". "Save checkpoint…" opens a dialog with an optional name; "Checkpoints" opens the section.
- **Message action.** A user message offers "Restore to before this" when all of these hold:
  - its entry has a checkpoint;
  - the checkpoint is in that site's list;
  - the chat's agent isn't running, by the run state the session view already has.

  The action is shown on every such message, not only the last in its group. The site's list is refetched when a run ends. A message whose entry has `checkpointError` shows a note that no checkpoint was saved for it.
- **Confirmations.** Restore, Delete, "Delete all" and "Clear all" confirm in an `AlertDialog`. The restore confirmation says that everything changed since is undone, including Site Editor and wp-admin changes, and that the current state is saved first.
- **Usage.** Usage shows the checkpoint storage with "Clear all", and is shown when the user is signed out. Everything else in Usage still shows only when the user is signed in.

**Alternatives:**
- A route under the site. The app routes only to a site's home, and a site's other destinations (General, Development, Skills, Instructions) are settings sections.
- A dialog of its own. That would duplicate the settings dialog's layout.

**Trade-offs:** none.
**Claims:** observed: the router has one site route, its home (read `apps/ui/src/router/router.tsx:12-20`), and the site-scope sections live in the settings dialog (read `apps/ui/src/data/settings-sections.ts:501-623`). User messages render their actions only for the last message in their group (read `apps/ui/src/features/chats/session-view/conversation/index.tsx:223-248`, `message/index.tsx:209`). Usage is filtered out, and its link redirected, when the user is signed out (read `apps/ui/src/data/settings-sections.ts:498`, `apps/ui/src/features/settings/settings-dialog/index.tsx:256-260`).

design-doc-decision-11: Deleting one checkpoint goes through the CLI; deleting a whole store removes its folder

**Serves:** spec-requirement-20, spec-requirement-22, spec-requirement-24
**Decision:**
- Deleting one checkpoint runs `checkpoint delete`, because only the store knows which data that checkpoint alone reaches.
- Deleting every checkpoint of a site removes the site's store folder, through the shared module's removal function. That covers `site delete` (with or without its files, next to its email and version cleanup), the list's "Delete all", and the app's "Clear all", which removes every store folder, including those of sites no longer registered.
- The total in Usage is the size of the checkpoints folder.

**Alternatives:**
- "Delete all" and "Clear all" through `checkpoint delete`, one id at a time. That is two forks per site, for an effect a folder removal gives at once.
- A `delete --all` flag. The spec leaves it out.

**Trade-offs:** A store being written while its folder is removed loses that save. On Windows, the removal fails with the file in use, and the error is shown (Risks).
**Claims:** observed: `site delete` removes the site's data in Studio's folder after its record, whether or not it deletes the files (read `apps/cli/commands/site/delete.ts:441-450`).

## Interfaces

CLI (`--path` selects the site; `studio site checkpoint …` runs the same):

```
studio checkpoint create [--name <name>]       reports the checkpoint
studio checkpoint list [--format table|json]   reports and prints the checkpoints, newest first
studio checkpoint restore <id>                 confirms in a terminal; reports the "Before restore" checkpoint
studio checkpoint delete <id>                  confirms in a terminal
studio checkpoint prune                        reports the checkpoints it deleted
studio import … --no-checkpoint                hidden; the Add site flow only
studio pull … --no-checkpoint                  hidden; the Add site flow only
```

A checkpoint, as every command reports it (zod schema in `packages/common/sites/checkpoints.ts`):

```ts
type Checkpoint = {
	id: string;
	createdAt: string; // ISO 8601
	origin:
		| { kind: 'prompt'; prompt: string; chatTitle: string; sessionId: string }
		| { kind: 'manual'; name?: string }
		| { kind: 'pull' }
		| { kind: 'import' }
		| { kind: 'restore' };
	frees: number; // bytes deleting it would free
};
```

Session entry (`packages/agent/protocol/sessions/entry-types.ts`), `StudioUserPromptData` gains:

```ts
checkpoint?: { siteId: string; id: string };
checkpointError?: string;
```

Config:

- `preferences.checkpointsEnabled?`, `preferences.checkpointRetention?` (7, 30 or 90 days, or Forever), `preferences.checkpointCapNotice?` (the site's name, and whether the app has shown it).
- `sites[].checkpoints?: 'on' | 'off'`, also in `siteDetailsSchema`.
- `SITE_OPERATIONS` gains `'restore'`.

Connector (`apps/ui/src/data/core/types.ts`), implemented by both connectors and the fake connector:

```ts
capabilities.checkpoints: boolean;
getCheckpoints( siteId: string ): Promise< Checkpoint[] >;
createCheckpoint( siteId: string, name?: string ): Promise< Checkpoint >;
restoreCheckpoint( siteId: string, checkpointId: string ): Promise< void >;
deleteCheckpoint( siteId: string, checkpointId: string ): Promise< void >;
deleteAllCheckpoints( siteId: string ): Promise< void >;
getCheckpointStorage(): Promise< number >; // bytes
clearAllCheckpoints(): Promise< void >;
setSiteCheckpoints( siteId: string, mode: 'on' | 'off' | null ): Promise< void >;
// importSiteFromBackup and pullSite options gain skipCheckpoint?: boolean
```

The `checkpointsEnabled` and `checkpointRetention` preferences go through the existing `getUserPreferences` and `setUserPreferences`.

`apps/local` routes, one per connector method: `GET|POST /sites/:id/checkpoints`, `POST /sites/:id/checkpoints/:checkpointId/restore`, `DELETE /sites/:id/checkpoints/:checkpointId`, `DELETE /sites/:id/checkpoints`, `PATCH /sites/:id/checkpoints-setting`, `GET /checkpoints/storage`, `DELETE /checkpoints`. The existing import route and pull route accept `skipCheckpoint`.

## Dependencies

- `node:sqlite` (`DatabaseSync`, `backup()`), already used by the CLI.
- `node:crypto` for hashing. No new package, tool or build step.
- Internal modules:
  - `@studio/common`: the config store, `well-known-paths`, `cli-process` (`runCliCommand`), `sites/metadata.ts`, `user-preferences.ts`, `sqlite-integration`.
  - CLI: `site-operations`, the WordPress server manager, the daemon client.

## Failure modes and observability

- **A prompt's checkpoint fails** (disk full, store locked past its timeout, `backup()` missing): the turn runs. The entry records the reason, the app shows the note, and the terminal prints it.
- **A "Before" checkpoint fails** (pull, import, restore): the command fails, saying the checkpoint couldn't be saved and why, and the site is unchanged. The app shows the command's error as it does today, and the CLI exits non-zero.
- **A restore fails after stopping the site:** the command fails with the error and starts the site again if it was running. The folder may be half restored, and "Before restore" can return it.
- **The store is damaged:** `list` and saves fail with SQLite's error. "Delete all" removes the store.
- **Busy site:** a restore refused for a busy site, and operations refused during a restore, report the existing `site_busy` error, which names "a restore".
- **The cap deletes checkpoints:** the first time, the app shows the notice once. `prune` reports what it deleted.

## Verification

- new test at the checkpoint store boundary (`apps/cli/lib/checkpoints`, real folders and `node:sqlite`) — design-doc-decision-1, design-doc-decision-2, spec-acceptance-criterion-1 — restoring a checkpoint returns the folder to exactly its files, modes, empty folders and symlinks, and the database to its rows, with none of the database's companion files left.
- new test at the checkpoint store boundary — design-doc-decision-1, spec-acceptance-criterion-22 — the store doesn't grow for a save with no change, and grows by kilobytes, not by the site's or the database's size, for a few-kilobyte theme-file change or a few changed rows.
- new test at the checkpoint store boundary — design-doc-decision-1, spec-acceptance-criterion-23 — the store shrinks by about each checkpoint's reported `frees` when it is deleted.
- new test at the checkpoint store boundary — design-doc-decision-4, spec-acceptance-criterion-19, spec-acceptance-criterion-20, spec-acceptance-criterion-21 — age cleanup deletes old automatic checkpoints and keeps manual ones, Forever keeps all, and the cap deletes the oldest automatic checkpoints until the store is 5 GB or less, keeping manual ones and the one just saved even on a site larger than the cap. The cap notice is recorded once.
- new CLI e2e test of `studio checkpoint` on a running site — design-doc-decision-3, design-doc-decision-5, spec-acceptance-criterion-2, spec-acceptance-criterion-3, spec-acceptance-criterion-4, spec-acceptance-criterion-26, spec-acceptance-criterion-29, spec-acceptance-criterion-30, spec-acceptance-criterion-31, spec-assumption-1, design-doc-assumption-1 — saving keeps a running site serving pages and adds nothing to its folder, and a checkpoint saved under load restores to a working site. A restore leaves the site running with the restored content and lists "Before restore", whose restore undoes it. A restore whose safety checkpoint can't be saved leaves the site unchanged and gives the reason. `list --format json` gives id, date, origin and frees. `studio checkpoint` and `studio site checkpoint` print the same. Without a terminal, `restore` and `delete` don't prompt.
- new CLI e2e test of a restore against a busy site — design-doc-decision-5, spec-acceptance-criterion-33 — a restore during an import is refused naming the import, and an import during a restore is refused naming the restore.
- new CLI e2e test on a site switched to MySQL as the FAQ describes — design-doc-decision-4, spec-acceptance-criterion-32, spec-acceptance-criterion-35 — `create` says MySQL sites aren't supported and saves nothing. An import saves nothing and works. Existing checkpoints list and delete, and a restore is refused with the site unchanged.
- existing CLI e2e `apps/cli/commands/tests/import.e2e.test.ts`, extended — design-doc-decision-7, spec-acceptance-criterion-13, spec-acceptance-criterion-14 — `studio import` into a site lists "Before import" holding the site as it was. With `--no-checkpoint` none is saved, and a failing save stops the import with the site unchanged.
- new tests in `apps/cli/commands/tests/pull.test.ts` and `pull-archive.test.ts` — design-doc-decision-7, spec-acceptance-criterion-13 — both pulls save "Before pull" under their operation before changing the site, stop when it fails, save none on `--dry-run`, `--no-checkpoint` or with checkpoints off.
- new tests in `apps/cli/commands/ai/tests/index.test.ts` (`studio code` `runCommand`, JSON mode) — design-doc-decision-6, spec-acceptance-criterion-6, spec-acceptance-criterion-7, spec-acceptance-criterion-8, spec-acceptance-criterion-12, spec-acceptance-criterion-16, spec-exclusion-4 — each prompt saves one checkpoint before the agent runs and records it on its entry. Steering, answering, and the agent's import and pull through the turn's host save none. A failed save records its reason and the turn runs. Checkpoints off, a remote site, or no site save none.
- new test in `apps/cli/ai/tests/host.test.ts` — design-doc-decision-7, spec-acceptance-criterion-13 — the host `studio mcp` uses saves "Before pull" and "Before import"; the turn's host doesn't.
- new test in `apps/cli/commands/site/tests/` for `site delete` — design-doc-decision-11, spec-acceptance-criterion-25 — deleting a site with or without its files removes its store.
- new tests at the `@studio/common` boundary for user preferences and site metadata — design-doc-decision-8, spec-acceptance-criterion-18 — the settings round-trip with their defaults (on, 30 days, use app setting). Inspection confirms `CONFIG_VERSION` is unchanged.
- new `apps/ui` behavior tests over the fake connector — design-doc-decision-7, design-doc-decision-10, spec-acceptance-criterion-5, spec-acceptance-criterion-9, spec-acceptance-criterion-10, spec-acceptance-criterion-11, spec-acceptance-criterion-14, spec-acceptance-criterion-15, spec-acceptance-criterion-17, spec-acceptance-criterion-23, spec-acceptance-criterion-24, spec-acceptance-criterion-27, spec-acceptance-criterion-28 — they cover:
  - the confirmations and their restore text;
  - the Add site flow's import and pull asking for no checkpoint;
  - "Restore to before this" on every message with a listed checkpoint, on none with a deleted or missing one, none while the agent runs, and still on an archived chat;
  - the no-checkpoint note;
  - the list's rows and actions, with "Save checkpoint" from the menu and the list;
  - a site set to Off still listing and saving;
  - Usage's total and "Clear all", shown when signed out.
- new `apps/ui` behavior test with the `checkpoints` capability off — design-doc-decision-9, spec-acceptance-criterion-34 — no checkpoint control shows, and Usage is hidden when signed out as today.
- new route test `apps/local/src/tests/checkpoint-routes.test.ts` with the local connector's contract test — design-doc-decision-9, spec-acceptance-criterion-34 — `studio ui` runs the same commands and shared functions behind each connector method, including `skipCheckpoint` on import and pull.
- new Desktop e2e flow in `apps/studio/e2e` — design-doc-decision-9, spec-acceptance-criterion-1, spec-acceptance-criterion-15, spec-acceptance-criterion-34 — in the Desktop app, a checkpoint saved from the site menu and restored from the Checkpoints list returns the site's content.
- type system — design-doc-decision-9 — every connector implements the new `Connector` methods.

## Risks

- **Mixed installs and the `restore` kind.** An older WordPress Studio sharing the config with a newer CLI (for example an npm `studio` newer than the Desktop app) leaves the site out of its reads while a restore runs, because its `siteOperationSchema` rejects the new kind (observed: `packages/common/lib/site-operation.ts:39-46`; a site entry that doesn't parse is left out of reads, `packages/common/lib/config/README.md:15`).
- **`backup()` on older Node.** A `studio` CLI run on Node 22.13–22.15 has no `backup()`. Checkpoints then fail with a runtime error: prompts run with the note, and pulls and imports into existing sites stop until checkpoints are turned off.
- **Reprint pulls.** A site pulled with the opt-in Reprint pull (`STUDIO_ENABLE_PULL_REPRINT`) links its `wp-content` to Studio's pull folder (observed: `packages/common/lib/sync/reprint-pull.ts:5-11`, `apps/cli/commands/pull.ts:749-751`). Its checkpoints hold the link, not what it points to, so a restore doesn't return its content. Its pull state also stays as after the pull.
- **Saves are unguarded.** A save during a restore, pull or import captures a mix. Two chats' prompts on one site save one after the other.
- **Removing a store while it's in use.** "Delete all" or "Clear all" during a save in progress loses that save. On Windows, they fail while a CLI process has the store open.
- **Slow first saves.** A site's first checkpoint, and every save on a site with gigabytes of uploads, delays the prompt's start by seconds or more (design-doc-decision-1).

## Left out

- **A file-stat cache that skips reading unchanged files.** It would speed up saves on very large sites. It stays out because hashing all of WordPress core takes about 0.1 s, the cache could miss a same-size change within one timestamp, and the intent offers turning checkpoints off for large sites (least-machinery, normal-use).
- **One store shared by every site.** It would keep WordPress core once. It stays out because the per-site cap, "frees" and site deletion would need references counted across sites (least-machinery).
- **Raising the CLI's `engines.node` to 22.16.** It would turn the `backup()` failure into a startup message. It stays out because it changes requirements for every CLI user, which the intent doesn't ask for (scope).
- **Following Reprint's `wp-content` link into the pull folder.** It would cover opt-in Reprint sites. It stays out because the Reprint pull is off unless an environment variable enables it (normal-use).
- **Lenient parsing of unknown operation kinds in the config schema.** It would spare older builds the brief disappearance. It stays out because it changes existing schema behavior, and older builds don't get it anyway (scope).

## Open assumptions

spec-assumption-1: A checkpoint saved while the site serves pages, or while WP-CLI writes the database, restores to a working site whose database is consistent. — assumed: confirmed by the CLI e2e test of `studio checkpoint` on a running site.

design-doc-assumption-1: Copying the database with `backup()` while the site serves pages doesn't make those requests fail. — assumed: confirmed by the same CLI e2e test.
