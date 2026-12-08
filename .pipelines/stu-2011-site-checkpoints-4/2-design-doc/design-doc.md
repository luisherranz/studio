# Design Doc: Site checkpoints: whole-site save points with rollback

## Overview

A Studio Code prompt, a pull or an import changes a local site's files and database for good. A checkpoint saves the site's whole folder, database included, outside that folder, so the site can go back to it later. WordPress Studio saves one at the start of every prompt, before every pull or import, before every restore, and when the user asks. The app and the CLI list, restore, delete and clean them up. Three demands of the spec shape the design. A save on a site unchanged since its most recent checkpoint adds no checkpoint, and that one serves instead. A few changed database rows add kilobytes, not a copy of the database. A running site keeps serving while a checkpoint is saved.

The CLI owns checkpoints. Each site has one SQLite file in Studio's config folder. The file keeps every version of every path in the site folder, each marked with the range of checkpoints that hold it, and the file contents as chunks keyed by their hash. A save compares the folder with what the most recent checkpoint holds and stores only the difference; when there is none, it adds nothing and returns that checkpoint. It copies the database with SQLite's backup API first, so a running site keeps serving and a few changed rows change a few chunks. Restore, delete, cleanup, and what each checkpoint frees are each a query over that file. The `studio checkpoint` commands, the Studio Code turn, and the pull and import commands call the store in process, and every surface runs pulls and imports through those commands. The Desktop app and `studio ui` run the checkpoint commands through a shared `@studio/common` module, as they do for previews. Studio Cloud shows checkpoint controls only when its server reports it has them. The app adds a Checkpoints section to each site's settings, "Save checkpoint…" to the site menu, "Restore to before this" on user messages, and a Checkpoints group in App settings → Usage.

## Architecture

New components:

- **Checkpoint store** (`apps/cli/lib/checkpoints`): the only code that reads or writes a store. It saves a site, or finds it unchanged and returns its most recent checkpoint. It lists a site's checkpoints with what deleting each one frees, writes a checkpoint back into the folder, deletes checkpoints, cleans them up by age and storage cap, and says whether a site gets automatic checkpoints. It holds no site operation; its callers hold the one they need.
- **`checkpoint` command group** (`apps/cli/commands/checkpoint/`): `create`, `list`, `restore`, `delete`, `prune`.
- **Shared checkpoint module** (`packages/common/sites/checkpoints.ts`): the checkpoint schema as the commands report it, and functions that run the commands through an `ExecuteCliCommand`, as `sites/snapshots.ts` does for previews. It also holds the functions that treat store folders as wholes: the space they use, removing one site's store, and removing every store.
- **Checkpoints UI** (`apps/ui/src/features/checkpoints/`, with its queries in `data/queries/`): the site's Checkpoints section, the save dialog, the confirmations, the Usage group and the storage-cap notice.

Modified components:

- The Studio Code turn (`apps/cli/commands/ai/index.ts`) saves the prompt's checkpoint and records it on the prompt's session entry.
- `import`, `pull` and `pull-archive` save "Before import" or "Before pull".
- `site delete` removes the site's store. `apps/cli/index.ts` registers the `checkpoint` group at the top level and under the hidden `site` group.
- Site operations gain a `restore` kind and its labels.
- The config gains optional fields: `preferences` gains the app settings and the cap notice, and the site record and `siteDetailsSchema` gain the per-site setting. They are written through `user-preferences.ts` and `sites/metadata.ts`.
- `StudioUserPromptData` gains the checkpoint reference and the save failure.
- The `ipc`, `local` and fake connectors, the IPC handlers and preload, the `apps/local` routes, and the server's `/version` capabilities.
- The site settings sections, App settings → Usage (shown when signed out), the site menu, and the user message.

Untouched, but relevant:

- The agent's tools, system prompt and skills don't change, so no eval changes. The agent reaches checkpoints only through `studio checkpoint` in its shell.
- The agent hosts' pull and import (`apps/cli/ai/host.ts`), which the Studio Code turn and `studio mcp` share, and the Add site flow. They run the `import` and `pull` commands as they do today, so the checkpoint those commands save covers them.
- Export and push read only the site folder, which checkpoints never write to.
- Archiving and deleting a chat don't touch checkpoints.

Data flow:

- Prompt: app or terminal → `runAgentTurn` → checkpoint store (in process) → `studio.user_prompt` entry with the checkpoint, new or the most recent one serving → agent.
- Pull or import: app (Add site flow included), terminal, `studio mcp`, or the turn's agent → `import`/`pull` command → checkpoint store (in process) → the pull or import.
- App action: `apps/ui` → connector → IPC handler or `apps/local` route → `@studio/common/sites/checkpoints.ts` → `studio checkpoint …` → checkpoint store. Three actions don't run a command. "Delete all", "Clear all" and the storage total act on store folders directly through the same shared module, and the per-site setting goes through `sites/metadata.ts`.

## Decisions

Claims cite the code at `cb038875`, before this change, unless they name a probe.

design-doc-decision-1: One SQLite file per site keeps each path's versions, marked with the checkpoints that hold them

**Serves:** spec-requirement-1, spec-requirement-19, spec-requirement-20, spec-requirement-22, spec-requirement-23, spec-requirement-24
**Decision:** Each site's checkpoints live in one SQLite file in `<config dir>/checkpoints/<site-id>/`. A new `well-known-paths` helper names that folder. The file holds:

- **Checkpoints:** id, time and origin, in the order they were saved, and when each last served a save (design-doc-decision-11).
- **Versions:** one row per version of a path in the site folder. A row holds the path's kind (file, folder or symlink), its mode, and its symlink target or its content's chunk hashes. It also holds the range of checkpoints that have this version: the first that has it, and the first that no longer does, which is empty while the latest checkpoint has it. A checkpoint holds exactly the versions whose range includes it. Symlinks are stored as links and not followed.
- **Chunks:** file contents in fixed-size pieces, keyed by hash, each stored once.

A save compares the folder with the versions the most recent checkpoint holds. It leaves an unchanged path alone and ends the version of a changed or removed one. It adds a version for a new or changed path, storing only the chunks the store doesn't already have. A change therefore adds about its own size, and a save that finds nothing changed adds nothing (design-doc-decision-11). A save writes nothing into the site folder.

Restoring a checkpoint reads the versions it holds. Deleting one also removes the versions and chunks no remaining checkpoint uses, and the store gives that space back to the disk. A checkpoint frees what only it holds, and the list reports that.

A save is one transaction: a checkpoint is either complete or absent, and two saves on one site run one after the other. Ids are never reused for a site, even after its store is removed, so a chat message from before "Delete all" can't point at a newer checkpoint. Only the store module reads the file; other components see only the folder.
**Alternatives:**
- A tree of folder listings keyed by hash, as git keeps them. It stores the same data, but saving builds the tree, and deleting and "frees" must work out what every checkpoint's tree still reaches. The versions table answers each with a query.
- A full list of the site's files for each checkpoint, as rows or as a manifest. Every save would add one entry per file: 3,783 for WordPress core alone, hundreds of kilobytes per checkpoint. "50 CSS tweaks add a few KB" (intent-constraint-9) and spec-requirement-19 would fail.
- Each checkpoint storing its differences from the previous one. Restoring an old checkpoint replays the chain, and deleting one in the middle rewrites its neighbor. The versions table holds the same facts without the chain.
- A backup archive per checkpoint, reusing `studio export` and `studio import`. Every checkpoint is a copy of the site, which fails spec-requirement-19.
- A hardlinked folder or filesystem clones per checkpoint. Every database change copies the whole database under hardlinks, which fails spec-requirement-19. Clones exist on neither NTFS nor ext4, and neither can report what deleting one frees.
- The `git` binary or isomorphic-git. WordPress Studio doesn't bundle `git`, and Windows doesn't ship it. isomorphic-git is a new dependency, and it stores each version of the database whole.
- One store shared by every site, which would keep WordPress core once (Left out).

**Trade-offs:**
- A site's first checkpoint stores the whole site, and WordPress core alone is about 110 MB before compression. Compression is the implementer's choice.
- Every save reads and hashes every file. WordPress core takes about 0.1 s with its files in the OS cache and 0.6 s without; gigabytes of uploads take seconds. The intent's answer for such sites is turning checkpoints off.
- A changed file's new version lists all of its chunk hashes. A few changed rows in a large database therefore add that list as well as the changed chunks. The chunk size sets this balance.
- Giving deleted space back to the disk costs SQLite writes in proportion to what is freed.

**Claims:**
- observed: WordPress core is 3,783 files, 110.1 MB, in 468 folders, hashed in 570 ms cold and 98 ms warm (ran `2-design-doc/design-doc/probe-hash-wordpress.mjs`, output in `2-design-doc/design-doc/probe-hash-wordpress-output.txt`).
- observed: `node:sqlite` is already a runtime dependency of the CLI (read `apps/cli/lib/static-export.ts:114`, `apps/cli/lib/site-versions.ts:105`). Studio already keeps per-site data in its config folder and removes it in `site delete` (read `apps/cli/lib/site-versions.ts:41-42`, `apps/cli/commands/site/delete.ts:441-450`).
- assumed: a few-kilobyte change adds kilobytes, and deleting any checkpoint leaves every other one restoring exactly (store tests, Verification).

design-doc-decision-2: Copy the database with SQLite's backup API and store the copy as the database file's content

**Serves:** spec-requirement-1, spec-requirement-2, spec-requirement-19
**Decision:** A save copies `wp-content/database/.ht.sqlite` with `node:sqlite`'s `backup()` while the site keeps running, to a place outside the site folder. It stores the copy as that path's content. The database's `-wal`, `-shm` and `-journal` files aren't stored, because the copy includes what they hold. A restore therefore removes them, like any file the checkpoint doesn't hold. A restore writes the database back only while the site is stopped (design-doc-decision-5).
**Alternatives:**
- Copying the file as it is. A running site keeps its database in WAL mode, so recent commits live in `-wal` and the main file alone is stale.
- `VACUUM INTO`, as static export does. Its copy is consistent but repacks the indexes. After one inserted option, one inserted postmeta row and two updated rows, 347 of 1,805 pages differed from the previous copy, against 9 of 1,842 with `backup()`.

**Trade-offs:** `backup()` needs Node 22.16 or later. The Desktop app bundles Node 24. A `studio` CLI run on Node 22.13–22.15 fails to save checkpoints (Risks).
**Claims:**
- observed: the SQLite driver connects in WAL mode by default (read `wp-files/sqlite-database-integration/wp-includes/database/sqlite/class-wp-sqlite-connection.php:119-121`). Studio switches to rollback mode only at site start and import (read `apps/cli/lib/wordpress-server-manager.ts:252`, `apps/cli/lib/import-export/import/import-manager.ts:144`).
- observed: the page counts above, on the `playground-backup.zip` database grown to 7.5 MB; an unchanged database gave 0 new pages (ran `2-design-doc/design-doc/probe-sqlite-pages.mjs`, output in `2-design-doc/design-doc/probe-sqlite-pages-output.txt`).
- observed: `backup()` is `@since v22.16.0`, and writes from other connections restart a copy in progress (read `node_modules/@types/node/sqlite.d.ts:650-672`). The CLI declares `node >=22.0.0` (read `apps/cli/package.json:18-20`), and the Desktop app bundles Node 24.22.1 (read `.nvmrc`).
- assumed: a copy made while the site serves pages and WP-CLI writes restores to a consistent database (spec-assumption-1). The copy completes without failing those requests (design-doc-assumption-1).

design-doc-decision-3: The CLI owns checkpoints through a `checkpoint` command group

**Serves:** spec-requirement-12, spec-requirement-26, spec-requirement-27, spec-requirement-28, spec-requirement-29
**Decision:**
- `create`, `list`, `restore`, `delete` and `prune` act on the site at `--path`.
- The group is registered at the top level, so `studio --help` lists it, and under the hidden `site` group with the same builders.
- Each command reports its result once with `logger.reportResult`, in the shared module's schema. `list` also prints a table, or JSON with `--format json`.
- In a terminal (`process.stdin.isTTY`), `restore` and `delete` ask to confirm first. Without one they don't prompt.
- The app's actions on single checkpoints (save, list, restore, delete) run these commands.

**Alternatives:**
- The Desktop main process and `apps/local` opening the store through `@studio/common`. That makes a second implementation of restore, which stops and starts the site. AGENTS.md's "One Implementation Per Site Operation" rules it out.
- Agent tools for checkpoints. spec-exclusion-2 rules them out.

**Trade-offs:** each app action forks the CLI, as preview actions do.
**Claims:** observed: site verbs are registered at the top level, with the hidden `site` group kept for older scripts (read `apps/cli/index.ts:211-219`, `apps/cli/index.ts:341-357`). Commands hand results to the app through `reportResult`, which `runCliCommand` parses (read `apps/cli/logger.ts:135-140`, `packages/common/lib/cli-process.ts:366`). Commands confirm only in a terminal (read `apps/cli/commands/uninstall.ts:103`).

design-doc-decision-4: What a save requires, and the cleanup after it

**Serves:** spec-requirement-2, spec-requirement-12, spec-requirement-13, spec-requirement-14, spec-requirement-16, spec-requirement-17, spec-requirement-18, spec-requirement-30, spec-requirement-34
**Decision:**
- A save holds no site operation and never stops the site.
- Automatic checkpoints are the prompt, pull and import ones. They are saved only when checkpoints are on for the site and it isn't a MySQL site. On is the site's setting when it has one, and otherwise the app's, which defaults to on.
- A MySQL site is one Studio skips SQLite setup for (`needsSqliteSetup` is false). A manual save or a "Before restore" save on it fails with "MySQL sites aren't supported yet" and saves nothing.
- After every save, served ones included, in the same process, and on `prune`, the store cleans up that site:
  - It deletes each checkpoint that isn't manual and whose age passes the retention setting: 30 days by default, none for Forever. Age counts from the later of when the checkpoint was saved and when it last served a save (design-doc-decision-11).
  - While the store is larger than 5 GB, it deletes the oldest checkpoint that is neither manual nor the site's most recent.
  - It never deletes a manual checkpoint.
- The first time the cap deletes anything, the CLI records that site's name in `preferences`. It does so only when no notice is recorded yet, so the notice is written once. The app shows it once and marks it shown (design-doc-decision-10).

**Alternatives:**
- Holding a site operation while saving. A prompt sent while its site starts would then lose its checkpoint to "busy".
- Sparing only the checkpoint a save just added. A served save adds none, and `prune` adds none, so the cap could delete the checkpoint the latest prompt restores (spec-requirement-18).
- A timer that cleans up. The spec asks for cleanup no later than the next save or `prune`.
- A CLI event for the cap notice. An app that isn't open would miss it, and the app already rereads preferences on mount and on focus.

**Trade-offs:**
- A save while a restore, pull or import writes the site captures part of each state. The spec asks for no more, and the "Before" checkpoint holds the earlier state.
- The notice shows the next time the app reads preferences, not the moment the CLI deletes.

**Claims:** observed: `needsSqliteSetup` is false exactly for a folder with `wp-config.php` and no `db.php`, `.ht.sqlite` or SQLite mu-plugin (read `packages/common/lib/sqlite-integration.ts:41-51`). The app's queries refetch with `staleTime: 0`, on mount and on window focus (read `apps/ui/src/data/core/query-client.ts:12-14`).

design-doc-decision-5: Restore holds the site, saves "Before restore", and rewrites the folder exactly

**Serves:** spec-requirement-1, spec-requirement-2, spec-requirement-3, spec-requirement-31, spec-requirement-33, spec-requirement-34, spec-exclusion-3
**Decision:** `checkpoint restore <id>` holds the site under a new `restore` operation kind, whose labels name a restore. It refuses to start while another operation holds the site, and while it runs other operations are refused, both with the existing busy message. Under the operation:

- It saves a "Before restore" checkpoint before it touches the site, whatever the on/off setting. On a site unchanged since its most recent checkpoint, that one serves instead (design-doc-decision-11). When the save fails, as it does on a MySQL site, the command fails and the site is unchanged.
- It makes the folder hold exactly the checkpoint's entries: contents, modes, empty folders and symlinks. Anything else is removed.
- It rewrites the folder only while the site is stopped. A site that was running is started again afterward, prepared as `import` prepares it, even when the rewrite fails.

It reports the checkpoint that undoes it: the "Before restore" one, or the most recent one that served. It leaves Studio's settings for the site untouched: name, PHP, domain, HTTPS and connections.
**Alternatives:**
- Holding the site under `import`, as pull does. A pull refused during a restore would then name an import, and spec-requirement-31 asks for the operation in progress.
- Restoring under the running server. PHP would keep serving from a database that is being replaced.

**Trade-offs:** older builds' strict `siteOperationSchema` rejects the new kind. An older build sharing the config therefore leaves the site out of its reads while a restore runs (Risks).
**Claims:** observed: operation kinds are a strict enum on the site record, and busy refusals name the blocking kind's noun (read `packages/common/lib/site-operation.ts:22-46`, `apps/cli/lib/site-operations.ts:14-27`, `packages/common/lib/site-operation-labels.ts`). Import stops a running site under its operation, and in `finally` updates the SQLite integration and starts the site again (read `apps/cli/commands/import.ts:326-382`).

design-doc-decision-6: The turn saves the prompt's checkpoint and records it on the prompt's entry

**Serves:** spec-requirement-5, spec-requirement-6, spec-requirement-7, spec-requirement-9, spec-requirement-21, spec-requirement-34, spec-exclusion-4
**Decision:** `runAgentTurn` saves a checkpoint of the chat's site when that site is local, not remote, and has automatic checkpoints on. It saves before it records the prompt's `studio.user_prompt` entry and before the agent starts. A new checkpoint's origin records the displayed prompt and the chat's title at that moment: the title the user gave it, or else its first prompt.

The entry records `checkpoint: { siteId, id }` with the checkpoint the save returns, or `checkpointError` with the reason when the save failed. On a site unchanged since its most recent checkpoint, the save returns that one (design-doc-decision-11). The entry then records it like any other, with no note, so two prompts can share one checkpoint. On a failure the turn still runs, and a terminal chat prints a line saying no checkpoint was saved.

Every prompt and every queued prompt starts in `runAgentTurn`, from the app or a terminal. Steered messages and answers to the agent's questions are recorded inside a running turn, so they save none. Because the checkpoint carries its own prompt and title, archiving or deleting the chat leaves its row intact.
**Alternatives:**
- A separate session entry type for the checkpoint. That adds a type and a transcript branch for a fact about the prompt.
- Storing the prompt's existing `inputId` in the checkpoint and matching messages to the list by it. The success case would need no entry change, but the link would be inferred rather than read. The failure note would still need one, and a chat whose site changed would look in the wrong list.
- Resolving the chat title when listing. A deleted chat's title would be lost (spec-requirement-21).
- Also recording the chat's session id in the origin. Nothing reads it (Left out).

**Trade-offs:** a chat renamed later still shows the old title on its checkpoints. A prompt starts only after its checkpoint is saved, which takes seconds on a site's first checkpoint.
**Claims:** observed: one function runs every turn on both paths. It refreshes the site record, then records the prompt's entry, then starts the agent (read `apps/cli/commands/ai/index.ts:614-713`). Steers are recorded inside the running turn with `source: 'steer'` (read `index.ts:722-753`), and answers too (read `index.ts:596-609`). The entry already carries `inputId` (read `index.ts:688-698`). The terminal adapter has `showInfo` (read `apps/cli/ai/output-adapter.ts:31`). The app shows a chat's title, or else its first prompt (read `apps/ui/src/features/chats/session-view/session-chat-actions.tsx:4-7`), and the config keeps the title the user gave (read `packages/common/lib/config/schema.ts:143-145`).

design-doc-decision-7: "Before pull" and "Before import" inside the commands, for every surface

**Serves:** spec-requirement-6, spec-requirement-10, spec-requirement-13
**Decision:**
- The `import`, Reprint `pull` and archive `pull` commands save "Before import" or "Before pull" first thing under their `import` operation, before they stop or write the site. They do so whenever the run will change the site, not on `--dry-run`, and take no option that skips it. On a site unchanged since its most recent checkpoint, that one serves instead (design-doc-decision-11).
- When that save fails, the command fails and the site is unchanged. When automatic checkpoints are off or the site is MySQL, the command runs as today.
- Every surface reaches that save by running the commands as it does today: the Desktop app and `studio ui`, their Add site flow included; `studio import` and `studio pull`; and the agent hosts' import and pull, which `studio mcp` and the Studio Code turn share. A pull or an import the agent runs during a turn therefore saves its checkpoint into any site, the chat's own and one it created in that turn included.

**Alternatives:**
- Skipping the checkpoint, through an option the turn's host and the Add site flow pass, for the site the prompt's checkpoint holds and for a site just created. `0-intent/constraint-1.md` drops the skipping. A pull at the start of a turn into the prompt's site already adds nothing, since the site is unchanged since the prompt's checkpoint.
- That option as a hidden `--no-checkpoint`, for scripts. No surface would pass it (Left out).
- Saving in each caller instead of the commands. Every surface would repeat it, and AGENTS.md's "One Implementation Per Site Operation" puts what an operation does in its command.

**Trade-offs:** a site the Add site flow or the agent has just created gets a checkpoint of its empty WordPress before the import or pull fills it. As the site's first checkpoint, it stores WordPress core whole, and the import or pull waits for it (design-doc-decision-1). The site's later checkpoints share that data.
**Claims:**
- observed: pull and import hold the site under `import` (read `apps/cli/commands/import.ts:285-287`, `apps/cli/commands/pull.ts:429`, `apps/cli/commands/pull-archive.ts:293`). Pull has `--dry-run` (read `apps/cli/commands/pull.command.ts:61`). The host's import and pull call the commands' `runCommand` (read `apps/cli/ai/host.ts:159-160`, `apps/cli/ai/host.ts:220-235`). The Add site flow creates the site, then imports or pulls (read `apps/ui/src/features/sites/add-site-dialog/import-panel.tsx:99-127`, `connect-site.ts:143-149`).
- observed: the turn builds its host by spreading `cliAgentHost` (read `apps/cli/commands/ai/index.ts:194-233`), and `studio mcp` uses `cliAgentHost` itself (read `apps/cli/ai/runtimes/mcp/index.ts:275`). `site_import` and `site_pull` take any local site by name or path (read `packages/agent/node/tools/import-site.ts:10`, `pull-site.ts:14`).

design-doc-decision-8: The settings are optional config fields, shaped like the admin-bar setting

**Serves:** spec-requirement-13, spec-requirement-14, spec-requirement-15, spec-requirement-16
**Decision:**
- `preferences` gains three optional fields, read and written through `user-preferences.ts`:
  - `checkpointsEnabled`, on when absent;
  - `checkpointRetention`, 30 days when absent, or 7 days, 90 days or Forever;
  - `checkpointCapNotice`, the site's name and whether the app has shown it.
- The site record and `siteDetailsSchema` gain an optional `checkpointsEnabled`, where absent means "Use app setting". It is written through `sites/metadata.ts` by a setter that takes true, false or null, like `setSiteFrontendAdminBar`.
- `CONFIG_VERSION` doesn't change.

**Alternatives:**
- A per-site `'on' | 'off'` field. It means the same, but the admin-bar setting already gives the reader the boolean-or-absent shape.
- Writing the per-site setting through `site set`. That command changes the settings the CLI owns and restarts the site.

**Trade-offs:** none beyond the fields' encoding, which the implementer chooses within these meanings.
**Claims:** observed: an added optional field needs no version change (read `packages/common/lib/config/README.md:30-32`). `hideFrontendAdminBar` is an app preference with the same field on the site record, absent meaning the app's. It has its own setter, connector method and route (read `packages/common/lib/config/schema.ts:124`, `packages/common/sites/metadata.ts:25-34`, `apps/ui/src/data/queries/use-frontend-admin-bar.ts:35-36`, `apps/local/src/index.ts:1064`, `apps/studio/src/ipc-handlers.ts:658`).

design-doc-decision-9: The apps reach checkpoints through one shared module, gated by a flag the server reports

**Serves:** spec-requirement-20, spec-requirement-22, spec-requirement-24, spec-requirement-26, spec-requirement-32
**Decision:**
- `packages/common/sites/checkpoints.ts` runs `checkpoint list`, `create`, `restore` and `delete` through `runCliCommand`. It also measures the whole checkpoints folder, removes one site's store folder ("Delete all", and `site delete` with or without the site's files), and removes every store folder ("Clear all", including stores of sites no longer registered). The IPC handlers and `apps/local` routes are thin wrappers around it.
- Deleting one checkpoint goes through the CLI, because only the store knows what that checkpoint alone holds. Deleting all of them removes the folder.
- The `Connector` gains the methods in Interfaces and a `checkpoints` capability. The `ipc` connector sets it true. The server's `/version` reports `capabilities.checkpoints: true`, and the `local` connector sets the capability from it in `init()`, as it does for agent steering.
- Feature code hides every checkpoint control when the capability is false.

**Alternatives:**
- Gating on the server's version through a new check in `server-version.ts`, as skills do. That needs the number of the release that ships checkpoints, and a wrong guess shows controls whose routes don't exist. A flag the server reports can't be wrong, and feature code still reads only `ConnectorCapabilities`.
- "Delete all" and "Clear all" through `checkpoint delete`, one id at a time. That forks the CLI once per checkpoint, for what removing a folder does at once.
- A route in `apps/local` only. AGENTS.md says the Desktop app would then silently lack the feature.

**Trade-offs:** none.
**Claims:** observed: previews follow this pattern (read `packages/common/sites/snapshots.ts:96-104`, `apps/local/src/index.ts:2251`). `/version` reports server capabilities (read `apps/local/src/index.ts:655-667`), and the local connector reads them in `init()`, `agentSteering` among them, next to the version checks of `server-version.ts` (read `apps/ui/src/data/core/connectors/local/index.ts:282-302`, `apps/ui/src/data/core/connectors/local/server-version.ts:25-47`). Feature code reads only `ConnectorCapabilities` (read `docs/design-docs/studio-serve.md:63-64`).

design-doc-decision-10: Where the app shows checkpoints

**Serves:** spec-requirement-4, spec-requirement-7, spec-requirement-8, spec-requirement-9, spec-requirement-12, spec-requirement-17, spec-requirement-20, spec-requirement-21, spec-requirement-24, spec-requirement-25
**Decision:**
- **Checkpoints section.** Each site's settings get a Checkpoints section. It holds "Use app setting / On / Off", "Save checkpoint", "Delete all", and one row per checkpoint. Each row shows the date, the origin, what deleting it frees, Restore and Delete. Settings search finds it.
- **Site menu.** The site menu, which the sidebar's site menus reuse, gains "Save checkpoint…". It opens a dialog with an optional name.
- **Message action.** A user message offers "Restore to before this" when all of these hold:
  - its entry has a checkpoint;
  - that checkpoint is in its site's list;
  - the chat's agent isn't running, by the run state the session view already has.

  The action shows on every such message, not only the last in its group, and on each message one checkpoint serves (design-doc-decision-11). When a run ends, the action reflects the site's current list. A message whose entry has `checkpointError` shows a note that no checkpoint was saved for it.
- **Confirmations.** Restore, Delete, "Delete all" and "Clear all" confirm in an alert dialog. The restore confirmation says that everything changed since is undone, Site Editor and wp-admin changes included, and that the current state is saved first.
- **App settings.** App settings → Usage gains a Checkpoints group: the on/off switch, "Keep checkpoints for", the space all checkpoints use, and "Clear all". Usage shows, and its link opens it, when the user is signed out, with only this group; everything else there still needs a sign-in.
- **Cap notice.** When preferences hold a cap notice not yet shown, the app shows a toast naming the site and records it as shown.

**Alternatives:**
- A route under the site. The app routes only to a site's home, and a site's other destinations are settings sections.
- A "Checkpoints" item in the site menu too. The section is already reached through the menu's Settings item and through settings search (Left out).
- The switch and retention in App settings → General, with only the storage in Usage. That splits one feature's app settings across two tabs, while the settings README groups controls people change together, and retention and the switch are what a person changes when they look at the space used.

**Trade-offs:** none.
**Claims:** observed: the router has one site route, its home (read `apps/ui/src/router/router.tsx:12-20`), and a site's destinations are sections of the settings dialog (read `apps/ui/src/data/settings-sections.ts:501-623`). The site menu opens site settings (read `apps/ui/src/features/sites/site-menu/index.tsx:338-341`). User messages show their actions only on the last message in their group (read `apps/ui/src/features/chats/session-view/conversation/index.tsx:223-248`, `message/index.tsx:209`). Usage is filtered out, and its link redirected, when signed out (read `apps/ui/src/data/settings-sections.ts:498`, `apps/ui/src/features/settings/settings-dialog/index.tsx:256-260`). The settings README asks to group controls people change together (read `apps/ui/src/features/settings/README.md`). Toasts go through `data/app-messages.ts` (read `apps/ui/src/features/notifications/README.md`).

design-doc-decision-11: A save on a site unchanged since its most recent checkpoint adds nothing, and that checkpoint serves it

**Serves:** spec-requirement-3, spec-requirement-5, spec-requirement-7, spec-requirement-10, spec-requirement-12, spec-requirement-16, spec-requirement-19, spec-requirement-34, spec-requirement-35
**Decision:**
- Every save, for a prompt, a pull, an import, a restore or by hand, is the store's one save. It compares the folder, and the database's copy, path by path with the site's most recent checkpoint, as design-doc-decision-1's save already does. A path matches when its kind, mode, link target and content are the same.
- When every path matches, the save adds no checkpoint, version or chunk. It returns the most recent checkpoint, which serves the save. Otherwise it adds a checkpoint and returns it.
- Callers act the same either way. The turn records the returned checkpoint on the prompt's entry. Pull, import and restore go ahead. `create` and `restore` report it.
- A serving checkpoint keeps its date and its origin, with one exception. When it serves a manual save, it becomes manual if it isn't already, so no cleanup deletes it, and it takes the name given. With no name given, a manual checkpoint keeps its name, and an automatic one becomes manual with none.
- The store records when a checkpoint last served a save, and age cleanup counts from then (design-doc-decision-4).
- Only the most recent checkpoint is compared, not the one the site was last restored to.

**Alternatives:**
- Adding a checkpoint row on every save, sharing all its data with the previous one. `0-intent/constraint-2.md` and spec-requirement-19 rule it out.
- Moving the serving checkpoint's date to the moment it served, so that age cleanup needs no other record. The row of a prompt would then show the date of a later prompt, while the list shows when each checkpoint was saved (spec-requirement-20).
- Telling callers whether the save added a checkpoint. No caller acts on it: a served prompt shows no notice (spec-requirement-34), and pull, import and restore go ahead either way.
- Each caller comparing before it saves. Every caller would repeat the comparison the save already makes.

**Trade-offs:**
- A save on an unchanged site still reads and hashes every file, as any save does.
- Writes WordPress makes by itself between saves, such as the one a page load makes when it starts cron, make the site changed. The next save then adds a small checkpoint (Risks).
- A manual save on a site unchanged since an automatic checkpoint replaces that checkpoint's origin. Its row shows the name, or that it was saved by hand, rather than the prompt or "Before pull" it was saved for. A message that checkpoint serves still offers it.

**Claims:**
- observed: two `backup()` copies of an unchanged database are identical, and a change of the database's journal mode between them changes its first page only (ran `2-design-doc/design-doc/probe-unchanged-copy.mjs`, output in `2-design-doc/design-doc/probe-unchanged-copy-output.txt`; the unchanged copy in `2-design-doc/design-doc/probe-sqlite-pages-output.txt` has 0 new pages).
- observed: when a cron event is due, a page load starts cron and writes the `doing_cron` transient (read `wp-files/latest/wordpress/wp-includes/cron.php:899-959`, `1020-1030`).
- assumed: a save on an unchanged site adds no checkpoint and leaves the store's size unchanged, a manual one names the most recent checkpoint, and a checkpoint that served a save outlives age cleanup for the retention counted from then (store tests, Verification).

## Interfaces

CLI (`--path` selects the site; `studio site checkpoint …` runs the same):

```
studio checkpoint create [--name <name>]       reports the checkpoint: new, or the most recent one made manual
studio checkpoint list [--format table|json]   reports and prints the checkpoints, newest first
studio checkpoint restore <id>                 confirms in a terminal; reports the checkpoint that undoes it
studio checkpoint delete <id>                  confirms in a terminal; reports the deleted id
studio checkpoint prune                        reports the checkpoints it deleted
```

A checkpoint, as every command reports it (zod schema in `packages/common/sites/checkpoints.ts`):

```ts
type Checkpoint = {
	id: string; // never reused for the site
	createdAt: string; // ISO 8601, when it was saved; serving a later save leaves it
	origin:
		| { kind: 'prompt'; prompt: string; chatTitle: string }
		| { kind: 'manual'; name?: string }
		| { kind: 'pull' }
		| { kind: 'import' }
		| { kind: 'restore' };
	frees: number; // bytes deleting it gives back
};
```

Session entry (`packages/agent/protocol/sessions/entry-types.ts`). `StudioUserPromptData` gains:

```ts
checkpoint?: { siteId: string; id: string };
checkpointError?: string;
```

Config:

- `preferences.checkpointsEnabled?`, `preferences.checkpointRetention?` (7, 30 or 90 days, or Forever), `preferences.checkpointCapNotice?` (site name, shown).
- `sites[].checkpointsEnabled?: boolean`, also in `siteDetailsSchema`.
- `SITE_OPERATIONS` gains `'restore'`.

Connector (`apps/ui/src/data/core/types.ts`), implemented by the `ipc`, `local` and fake connectors:

```ts
capabilities.checkpoints: boolean;
getCheckpoints( siteId: string ): Promise< Checkpoint[] >;
createCheckpoint( siteId: string, name?: string ): Promise< Checkpoint >;
restoreCheckpoint( siteId: string, checkpointId: string ): Promise< void >;
deleteCheckpoint( siteId: string, checkpointId: string ): Promise< void >;
deleteAllCheckpoints( siteId: string ): Promise< void >;
getCheckpointStorage(): Promise< number >; // bytes
clearAllCheckpoints(): Promise< void >;
setSiteCheckpointsEnabled( siteId: string, enabled: boolean | null ): Promise< void >;
```

The app preferences, including marking the cap notice shown, go through the existing `getUserPreferences` and `setUserPreferences`.

`apps/local` routes, one per connector method:

- `GET` and `POST /sites/:id/checkpoints`
- `POST /sites/:id/checkpoints/:checkpointId/restore`
- `DELETE /sites/:id/checkpoints/:checkpointId`
- `DELETE /sites/:id/checkpoints`
- `PATCH /sites/:id/checkpoints-enabled`
- `GET /checkpoints/storage`
- `DELETE /checkpoints`

`GET /version` reports `capabilities.checkpoints: true`. The import and pull routes, connector methods and IPC handlers stay as they are.

## Dependencies

- `node:sqlite` (`DatabaseSync`, `backup()`), already used by the CLI.
- `node:crypto` for hashing.
- No new package, tool or build step.
- Internal modules:
  - `@studio/common`: the config store, `well-known-paths`, `cli-process` (`runCliCommand`), `sites/metadata.ts`, `user-preferences.ts`, `sqlite-integration`.
  - CLI: `site-operations`, the WordPress server manager, the daemon client.

## Failure modes and observability

- **A prompt's checkpoint fails** (disk full, store busy past its timeout, no `backup()`): the turn runs. The entry records the reason, the app shows the note, and the terminal prints it.
- **A "Before" checkpoint fails** (pull, import, restore): the command fails, saying the checkpoint couldn't be saved and why, and the site is unchanged. The app shows the command's error as it shows those commands' errors today, the agent's pull or import tool returns it, and the CLI exits non-zero.
- **A restore fails after stopping the site:** the command reports the error and starts the site again if it was running. The folder may be half restored, and "Before restore" returns it.
- **A damaged store:** `list` and saves fail with SQLite's error, and "Delete all" removes the store.
- **A busy site:** a refused restore, and an operation refused during a restore, report the existing `site_busy` error, which names the operation.
- **The cap deletes checkpoints:** the app shows the notice once, and `prune` reports what it deleted.

## Verification

- new test at the checkpoint store boundary (`apps/cli/lib/checkpoints`) — design-doc-decision-1, design-doc-decision-2, spec-acceptance-criterion-1 — restoring a checkpoint returns the folder to exactly its files, modes, empty folders and symlinks, and the database to its rows, with none of the database's companion files left.
- new test at the checkpoint store boundary — design-doc-decision-1, design-doc-decision-11, spec-acceptance-criterion-22 — a save on a site unchanged since its most recent checkpoint, database included, adds no checkpoint, returns that one, and leaves the store's size unchanged. After a few-kilobyte theme-file change or a few changed rows, a save adds a checkpoint and grows the store by kilobytes, not by the site's or the database's size.
- new test at the checkpoint store boundary — design-doc-decision-11, spec-acceptance-criterion-38 — a manual save on a site unchanged since an automatic checkpoint adds none, and that checkpoint lists as manual with the name given and survives age and cap cleanup. A save with no name on a site unchanged since a named manual checkpoint adds none and leaves that name.
- new test at the checkpoint store boundary — design-doc-decision-5, design-doc-decision-11, spec-acceptance-criterion-3 — restoring an older checkpoint of a site unchanged since its most recent one adds no checkpoint and returns that most recent one, whose restore brings back the state before the restore.
- new test at the checkpoint store boundary — design-doc-decision-1, spec-acceptance-criterion-23 — deleting a checkpoint, whether the oldest, a middle one or the latest, shrinks the store by about its reported `frees`, and every other checkpoint, and every one saved after, still restores exactly. Ids aren't reused after the store is removed.
- new test at the checkpoint store boundary — design-doc-decision-4, design-doc-decision-11, spec-acceptance-criterion-19, spec-acceptance-criterion-20, spec-acceptance-criterion-21, spec-acceptance-criterion-37 — it covers:
  - age cleanup deletes old checkpoints other than manual ones, keeps manual ones, and Forever keeps all;
  - an automatic checkpoint saved 8 days ago that serves a save today outlives a 7-day retention for 7 more days;
  - the cap deletes the oldest non-manual checkpoints until the store is 5 GB or less;
  - the cap keeps manual checkpoints and the site's most recent one, after a save and on `prune`, even on a site larger than the cap;
  - the cap notice is recorded once.
- new CLI e2e test of `studio checkpoint` on a running site — design-doc-decision-2, design-doc-decision-3, design-doc-decision-5, spec-acceptance-criterion-2, spec-acceptance-criterion-3, spec-acceptance-criterion-15, spec-acceptance-criterion-26, spec-acceptance-criterion-29, spec-acceptance-criterion-30, spec-acceptance-criterion-31, spec-assumption-1, design-doc-assumption-1 — it covers:
  - saving under page loads and a WP-CLI write keeps the site serving and adds nothing to its folder, and that checkpoint restores to a working site;
  - a restore of a site changed since its most recent checkpoint leaves the site running with the restored content and lists "Before restore", whose restore undoes it;
  - `create --name` lists the name;
  - `list --format json` gives id, date, origin and frees, and `studio checkpoint` and `studio site checkpoint` print the same;
  - without a terminal, `restore` and `delete` don't prompt.
- new unit tests of the `restore` and `delete` handlers — design-doc-decision-3, spec-acceptance-criterion-31 — in a terminal they act only after the user confirms.
- new CLI e2e test of a restore against a busy site — design-doc-decision-5, spec-acceptance-criterion-33 — a restore during an import is refused naming the import, and an import during a restore is refused naming the restore.
- new CLI e2e test on a site switched to MySQL as the FAQ describes — design-doc-decision-4, design-doc-decision-5, spec-acceptance-criterion-4, spec-acceptance-criterion-32, spec-acceptance-criterion-35 — `create` says MySQL sites aren't supported and saves nothing. An import saves nothing and works. Existing checkpoints list and delete, and a restore is refused with the reason and the site unchanged.
- existing CLI e2e `apps/cli/commands/tests/import.e2e.test.ts`, extended — design-doc-decision-7, spec-acceptance-criterion-13 — `studio import` into a site lists "Before import" holding the site as it was. A failing save stops the import with the site unchanged.
- new tests in `apps/cli/commands/tests/pull.test.ts` and `pull-archive.test.ts` — design-doc-decision-7, spec-acceptance-criterion-13, spec-acceptance-criterion-16 — both pulls save "Before pull" under their operation before changing the site, and stop when it fails. They save none on `--dry-run` or with checkpoints off.
- new tests in `apps/cli/commands/ai/tests/index.test.ts`, at the `studio code` `runCommand` boundary — design-doc-decision-6, spec-acceptance-criterion-6, spec-acceptance-criterion-7, spec-acceptance-criterion-8, spec-acceptance-criterion-12, spec-acceptance-criterion-16, spec-acceptance-criterion-32, spec-acceptance-criterion-36, spec-exclusion-4 — they cover:
  - each prompt on a site changed since its most recent checkpoint saves one before the agent runs, with its prompt and the chat's title, and records it on its entry;
  - a prompt on a site unchanged since then, as after a turn that only asked a question, adds none and records that most recent checkpoint, with no error and no note;
  - steering and answering save none;
  - a failed save records its reason and the turn runs;
  - the app off with the site on saves, and the site off, a MySQL site, a remote site, or no site save none.
- end-to-end flow, a `studio code` turn on the scripted model — design-doc-decision-7, spec-acceptance-criterion-8, spec-acceptance-criterion-13 — an agent that changes the chat's site and then imports into it, and one that creates a site and imports into it in the same turn, each leave "Before import" listed on that site. An agent that imports into the chat's site before changing anything leaves none, and restoring the prompt's checkpoint undoes the import.
- inspection — design-doc-decision-7 — the Add site flow, `studio ui`'s import and pull routes, and both agent hosts run the `import` and `pull` commands with nothing that skips their checkpoint.
- new test in `apps/cli/commands/site/tests/` for `site delete` — design-doc-decision-9, spec-acceptance-criterion-25 — deleting a site, with or without its files, removes its store.
- new tests at the `@studio/common` boundary — design-doc-decision-8, design-doc-decision-9, spec-acceptance-criterion-18, spec-acceptance-criterion-27 — they cover:
  - the settings round-trip with their defaults: on, 30 days, use app setting;
  - the storage total counts every store;
  - "Clear all" removes every store, and "Delete all" removes one.

  Inspection confirms `CONFIG_VERSION` is unchanged.
- new `apps/ui` behavior tests over the fake connector — design-doc-decision-10, spec-acceptance-criterion-5, spec-acceptance-criterion-9, spec-acceptance-criterion-10, spec-acceptance-criterion-11, spec-acceptance-criterion-15, spec-acceptance-criterion-17, spec-acceptance-criterion-20, spec-acceptance-criterion-23, spec-acceptance-criterion-24, spec-acceptance-criterion-27, spec-acceptance-criterion-28, spec-acceptance-criterion-36 — they cover:
  - the confirmations and their restore text;
  - "Restore to before this" on every message with a listed checkpoint, two messages sharing one included, on none with a deleted or missing one, on none while the agent runs, and still on an archived chat;
  - the no-checkpoint note;
  - the list's rows and actions, and "Save checkpoint" from the menu and from the list;
  - a site set to Off still listing and saving;
  - Usage's group and "Clear all", shown when signed out;
  - the cap notice shown once.
- new `apps/ui` behavior test with the `checkpoints` capability off — design-doc-decision-9, spec-acceptance-criterion-34 — no checkpoint control shows, and Usage stays hidden when signed out, as today.
- new route test `apps/local/src/tests/checkpoint-routes.test.ts`, with the local connector's contract test — design-doc-decision-9, spec-acceptance-criterion-34 — `studio ui` runs the same commands and shared functions behind each connector method. `/version` reports the capability.
- new Desktop e2e flow in `apps/studio/e2e` — design-doc-decision-9, spec-acceptance-criterion-1, spec-acceptance-criterion-15, spec-acceptance-criterion-34 — in the Desktop app, a checkpoint saved from the site menu and restored from the Checkpoints section returns the site's content.
- type system — design-doc-decision-9 — every connector implements the new `Connector` methods, and every operation label covers `restore`.

## Risks

- **Mixed installs and the `restore` kind.** Suppose an older WordPress Studio shares the config with a newer CLI, such as an npm `studio` newer than the Desktop app. The older build leaves the site out of its reads while a restore runs, because its schema rejects the new kind (observed: `packages/common/lib/site-operation.ts:39-46`; a site entry that doesn't parse is left out of reads, `packages/common/lib/config/README.md:15`).
- **`backup()` on older Node.** A `studio` CLI run on Node 22.13–22.15 has no `backup()`. Prompts then run with the note, and pulls and imports stop until checkpoints are turned off.
- **Symlinked content.** Checkpoints hold links, not what they point to. A plugin or theme symlinked from another folder, which the docs describe (observed: `docs/user/docs/developer-tools/studio/php-runtimes.md:53`), doesn't get its content back on a restore. Nor does a site pulled with the opt-in Reprint pull, whose `wp-content` links to the pulled copy (observed: `packages/common/lib/sync/reprint-pull.ts:4-11`, `apps/cli/commands/pull.ts:749-751`).
- **Unguarded saves.** A save during a restore, pull or import captures a mix of states. Two chats' prompts on one site save one after the other.
- **Changes no one asked for.** A page load that starts WordPress's cron writes the database, and a site restart changes the database's journal mode until the site's next request; the agent's own page loads during a turn count too. Either makes the site differ from its most recent checkpoint, so the next prompt adds a checkpoint of a few kilobytes and a row to the list, where the user expected the earlier one to serve (design-doc-decision-11; observed: `wp-files/latest/wordpress/wp-includes/cron.php:899-959`, `2-design-doc/design-doc/probe-unchanged-copy-output.txt`, and the journal-mode switches cited in design-doc-decision-2).
- **Removing a store in use.** "Delete all" or "Clear all" during a save loses that save. On Windows they fail while a CLI process has the store open, and the error is shown.
- **Slow saves.** A site's first checkpoint, and every save on a site with gigabytes of uploads, unchanged or not, delays the prompt, pull or import by seconds or more (design-doc-decision-1).
- **A copy under constant writes.** `backup()` restarts when another connection writes, so a site under a steady stream of writes could hold up a save (design-doc-assumption-1).

## Left out

- **A size-and-time check that skips reading unchanged files**, as `site-versions.ts` does. It would make saves fast on very large sites. It stays out because hashing WordPress core takes about 0.1 s warm, and the check could miss a same-size change with the same timestamp, which a restore would then silently lose. The intent's answer for large sites is turning checkpoints off (least-machinery, normal-use).
- **One store shared by every site.** It would keep WordPress core once. It stays out because the per-site cap, "frees" and site deletion would need data counted across sites (least-machinery).
- **The chat's session id on prompt checkpoints.** It would let a row open its chat. It stays out because nothing reads it, and the spec leaves opening the chat from a row out (present-need).
- **A "Checkpoints" item in the site menu.** It would reach the list in one click. It stays out because the menu's Settings item and settings search already reach it (least-machinery).
- **Raising the CLI's `engines.node` to 22.16.** It would turn the `backup()` failure into a message at startup. It stays out because it changes the requirements of every CLI user, which the intent doesn't ask for (scope).
- **Following symlinks, including Reprint's `wp-content` link.** It would return linked content. It stays out because links can lead anywhere outside the site, and spec-requirement-1 asks for the files in the site's folder (scope).
- **Lenient parsing of unknown operation kinds.** It would spare older builds the brief disappearance. It stays out because it changes existing schema behavior, and the older builds that need it can't get it (scope).
- **A hidden `--no-checkpoint` on `import` and `pull`.** It would let a script pull or import without a checkpoint. It stays out because no surface passes it once every pull and import saves one, and the intent asks for no way around that (present-need).
- **Ignoring the writes WordPress makes by itself, such as cron's, when comparing with the most recent checkpoint.** More prompts would then be served by it. It stays out because the store would need to know WordPress's tables to tell those writes apart, and an extra checkpoint costs kilobytes (least-machinery).

## Open assumptions

spec-assumption-1: A checkpoint saved while the site serves pages, or while WP-CLI writes the database, restores to a working site whose database is consistent. — assumed: confirmed by the CLI e2e test of `studio checkpoint` on a running site.

design-doc-assumption-1: Copying the database with `backup()` while the site serves pages and WP-CLI writes finishes in about the time of an idle copy and doesn't make those requests fail. — assumed: confirmed by the same CLI e2e test.
