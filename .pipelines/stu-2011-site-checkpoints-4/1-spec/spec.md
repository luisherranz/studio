# Spec: Site checkpoints: whole-site save points with rollback

## Overview

A Studio Code prompt, a pull, or an import changes a local site's files and database for good. WordPress Studio has no way back short of a backup the user made themselves. Nothing named checkpoint, rewind or rollback exists in the apps or packages, and "snapshot" already names preview sites.

The change adds checkpoints: save points of a local site's whole folder and database. They are taken automatically at the start of each Studio Code prompt and before every pull or import, or saved by hand. When the site hasn't changed since its last checkpoint, no new one is saved, and that last one serves instead. Each site lists its checkpoints with Restore and Delete. Every restore first saves the current state, so it can be undone. Checkpoints are available in the Desktop app, in `studio ui`, in Studio Cloud, and in the CLI. They belong to the site, are cleaned up by age and by a per-site storage cap, and can be turned off for the app or for one site.

## Requirements

spec-requirement-1: A checkpoint holds every file in the site's folder and the site's database. Restoring it returns both together. Afterward the folder holds exactly the checkpoint's files with their contents: files added since are gone, and removed or changed files are back. WordPress shows the content and settings it had then.

origin: from-intent intent-constraint-1

observed: a site's database is the file `wp-content/database/.ht.sqlite` inside its folder (read `packages/common/lib/sqlite-integration.ts:14-17`, `apps/cli/lib/import-export/import/importers/importer.ts:222-223`).

spec-requirement-2: Saving a checkpoint leaves a running site running and serving pages. A site that was running before a restore is running after it and serves the restored site.

origin: derived intent-constraint-4: checkpoints are saved at the start of every prompt, while the user works on a running site.

observed: before each turn the CLI only asks the daemon whether the chat's site is running (read `apps/cli/commands/ai/index.ts:637-660`). Pull and import stop a running site and start it again afterward (read the tool descriptions in `packages/agent/node/tools/pull-site.ts:11` and `import-site.ts:7`).

spec-requirement-3: Before every restore, from any surface, WordPress Studio saves a checkpoint of the site's current state, listed as "Before restore", unless the site is unchanged since its most recent checkpoint (spec-requirement-34). Restoring that checkpoint undoes the restore. When it can't be saved, the restore doesn't start, the site is unchanged, and the user is told why.

origin: from-intent intent-constraint-2

spec-requirement-4: In the app, restoring a checkpoint, deleting one, "Delete all", and "Clear all" each ask the user to confirm first. The restore confirmation says two things. Everything changed since the checkpoint is undone, including changes made outside the chat, such as in the Site Editor or wp-admin. The site's current state is saved first.

origin: from-intent intent-constraint-3, intent-constraint-4

spec-requirement-5: At the start of each Studio Code prompt, before the agent changes anything, WordPress Studio saves one checkpoint of the chat's local site, unless the site is unchanged since its most recent checkpoint (spec-requirement-34). This includes the first prompt of a chat and each queued prompt when it starts. It applies in the Desktop app, in `studio ui`, and in `studio code` in a terminal. The checkpoint holds the edits made since the previous prompt, by hand or in other chats.

origin: from-intent intent-constraint-4

observed: the apps run one turn per message by forking `studio code sessions resume` (read `packages/agent/node/run-manager.ts:217-243`). The turn records the user's prompt before the agent runs (read `apps/cli/commands/ai/index.ts:688-713`). A terminal `studio code` runs the same turn in-process (read `apps/cli/commands/ai/index.ts:899-913`). A queued prompt starts its own run after the previous one ends (read `apps/ui/src/data/agent-runs/use-agent-run.ts:124-144`).

spec-requirement-6: Answering a question the agent asked, or a message steered into the running turn, saves no checkpoint: both belong to the turn whose prompt's checkpoint holds the state before them. Within a turn, checkpoints are added only before the agent's pulls and imports (spec-requirement-10) and by the `studio site checkpoint` commands the agent runs itself.

origin: derived intent-constraint-4 ("No checkpoint is taken partway through a run: restoring undoes everything the agent did in answer to that message"), intent-constraint-11 ("so the agent and scripts can use checkpoints too"): a message steered into a running turn, and the agent's question.

observed: Steer is offered in the composer while the agent works (read `apps/ui/src/features/composer/submit-button/index.tsx:43`) and delivers the message into the same turn (read `apps/cli/commands/ai/index.ts:722-733`). The agent's question waits inside the same run (read `apps/cli/ai/output-adapter.ts:203-232`).

spec-requirement-7: Every user message whose prompt has a checkpoint, saved at its start or serving it (spec-requirement-34), shows "Restore to before this", not only the latest message. It restores that checkpoint, which undoes everything the agent did in answer to the message and every later change to the site. The action doesn't appear on a message without one. That covers a steered message, a message sent before this change, a prompt sent while checkpoints were off for the site, one whose checkpoint couldn't be saved, and one whose checkpoint was deleted.

origin: from-intent intent-constraint-4

observed: user messages today offer Copy, Reply and "Branch in new chat" on the latest message only (read `apps/ui/src/features/chats/session-view/conversation/index.tsx:227`, `message/index.tsx:24-64`).

spec-requirement-8: While a chat's agent is working, none of that chat's messages offers "Restore to before this". The action returns once the agent stops.

origin: derived intent-constraint-4 ("restoring undoes everything the agent did in answer to that message"): during a run the user sees their messages, and a restore at that point would be followed by more edits from the agent.

observed: the transcript renders user messages during a run (read `apps/ui/src/features/chats/session-view/conversation/index.tsx:225-241`). The app already blocks archiving a chat while its agent works (read `apps/ui/src/features/chats/chat-actions/index.tsx:108-127`).

spec-requirement-9: When a prompt's checkpoint can't be saved, the prompt still runs as it does today. Its message offers no "Restore to before this", and the chat tells the user that no checkpoint was saved for it.

origin: derived intent-constraint-4: a checkpoint that can't be saved, a case the intent names for pulls and imports (intent-constraint-6). The intent stops only those.

observed: a prompt runs today with no checkpoint step (read `apps/cli/commands/ai/index.ts:614-713`).

spec-requirement-10: Before every pull or import into a local site, WordPress Studio saves a checkpoint listed as "Before pull" or "Before import", unless the site is unchanged since its most recent checkpoint (spec-requirement-34). This applies from any surface: the app, its Add site flow included; `studio pull` and `studio import`; an agent through `studio mcp`; and the Studio Code agent's pull and import tools during a turn, into any site, the chat's own and one the agent created in that turn included. When the checkpoint can't be saved, the pull or import doesn't start, the site is unchanged, and the user is told why.

origin: from-intent intent-constraint-6, `0-intent/constraint-1.md`

observed: pull and import always run into a site already registered (read `apps/cli/commands/pull.ts:2-3`, `apps/cli/commands/import.ts:312`). The Add site flow creates the site and then imports or pulls into it (read `apps/ui/src/features/sites/add-site-dialog/import-panel.tsx:101-127`, `apps/ui/src/features/sites/add-site-dialog/connect-site.ts:143-149`), and the agent is told to "create a local site with `site_create`, then `site_pull` the WordPress.com site into it" (read `packages/agent/node/skills/edit-manage-remote-site/SKILL.md:9`). The agent's `site_pull` and `site_import` tools take any local site by name or path (read `packages/agent/node/tools/pull-site.ts`, `import-site.ts`). The Desktop app, `studio ui` and the agent run pulls and imports through the CLI commands (read `apps/studio/src/modules/sync/lib/ipc-handlers.ts:181`, `apps/local/src/index.ts:2354`, `apps/cli/ai/host.ts:159-160`, `apps/cli/ai/host.ts:220-235`).

spec-requirement-12: "Save checkpoint", in the site menu and in the site's Checkpoints list, saves a checkpoint now, with an optional name. `studio site checkpoint create --name "Before redesign"` does the same. Manual checkpoints are never deleted automatically.

origin: from-intent intent-constraint-7, intent-constraint-9

observed: the sidebar's site menus reuse the site header menu's items (read `apps/ui/src/features/sites/site-menu/index.tsx:164-360`, `apps/ui/src/features/sidebar/site-list/site-row-menu.tsx:48`).

spec-requirement-13: App settings has a Checkpoints on/off setting, on by default. Each site's settings has "Use app setting / On / Off", set to "Use app setting" by default. The site's choice wins over the app's. While checkpoints are off for a site, it gets no automatic checkpoints, and its prompts, pulls and imports work as they do today.

origin: from-intent intent-constraint-8

spec-requirement-14: Turning checkpoints off for a site stops only automatic checkpoints. Its existing checkpoints stay listed and can be restored or deleted, and "Save checkpoint" still saves one.

origin: derived intent-constraint-8: the intent's case for turning a site off is a site with very large uploads, where each automatic checkpoint is costly. Its user still restores what they saved and saves deliberately (Goal: "a moment they saved").

spec-requirement-15: The Desktop app, `studio ui` and the CLI share these settings, and they survive restarts. After they are set, an older WordPress Studio build still opens the config instead of asking the user to update.

origin: from-intent intent-constraint-8

observed: a build that finds a newer config version refuses it with an "update Studio" message, and an added optional field needs no version change (read `packages/common/lib/config/README.md:30-32`).

spec-requirement-16: App settings has "Keep checkpoints for 7 days / 30 days / 90 days / Forever", set to 30 days by default. Automatic checkpoints older than that are deleted without the user acting, apart from what spec-requirement-34 keeps. This happens no later than the next time a checkpoint is saved for that site or `studio site checkpoint prune` runs for it. Manual checkpoints are kept whatever their age.

origin: from-intent intent-constraint-9

spec-requirement-17: Once a site's checkpoints hold more than 5 GB, its oldest automatic checkpoints are deleted first until they hold 5 GB or less. Manual checkpoints are never deleted this way. The first time this deletes checkpoints, WordPress Studio tells the user which site it was. It doesn't tell them again.

origin: from-intent intent-constraint-9

spec-requirement-18: The storage cap never deletes a site's most recent checkpoint. Each prompt on a site whose own files pass 5 GB still has its checkpoint.

origin: derived intent-constraint-9: the intent names sites with very large uploads. On a site over 5 GB the most recent checkpoint alone passes the cap, and it is the one the latest prompt restores, whether saved for it or serving it (spec-requirement-34).

observed: the cleanup built so far spares only a checkpoint it has just saved, and `prune` spares none (read `apps/cli/lib/checkpoints.ts:479-494`, `apps/cli/lib/checkpoints.ts:585-589`).

spec-requirement-19: When a checkpoint would be saved, at a prompt's start, before a pull, an import or a restore, or by hand, and the site's files and database are the same as in its most recent checkpoint, no checkpoint is added. The site's Checkpoints list keeps only that most recent one, and the site's checkpoint storage doesn't grow. Otherwise the new checkpoint adds about the size of what changed, in the files and in the database: a change of a few kilobytes to a theme file, or to a few database rows, adds kilobytes, not a copy of the site or of its database.

origin: from-intent `0-intent/constraint-2.md`, intent-constraint-5, intent-constraint-9 ("50 CSS tweaks add a few KB"), intent-constraint-10 ("checkpoints share stored data")

observed: the checkpoints built so far add a row to the list on every save, also when nothing changed (read `apps/cli/lib/checkpoints.ts:320-340`).

spec-requirement-20: The app gives each local site a Checkpoints list, opened from that site. Each row shows the checkpoint's date and where it came from:

- the prompt and its chat's title;
- the manual name, or that it was saved by hand;
- "Before pull", "Before import", or "Before restore".

Each row also shows how much disk space deleting it frees, with Restore and Delete. The list has "Save checkpoint" and "Delete all". "Delete all" deletes every checkpoint of the site, manual ones included.

origin: from-intent intent-constraint-10

spec-requirement-21: Archiving or deleting a chat deletes none of its checkpoints. Their rows keep showing the prompt and the chat's title, and an archived chat's messages keep offering them.

origin: from-intent intent-constraint-12

observed: chats are archived in the app (read `apps/ui/src/features/chats/chat-actions/index.tsx:123-141`). They are deleted with `studio code sessions delete` (read `apps/cli/commands/ai/sessions/delete.ts:35-36`) or with the `studio ui` server's `DELETE /sessions/:id` (read `apps/local/src/index.ts:2518-2524`).

spec-requirement-22: Deleting a site, from any surface, deletes all its checkpoints, whether or not the site's files are deleted with it.

origin: from-intent intent-constraint-12

observed: the app's delete dialog keeps the site's files unless the user ticks its box (read `apps/ui/src/features/sites/delete-site-dialog/index.tsx:54`). `site delete` removes the site's chats and Studio's other data about it either way (read `apps/cli/commands/site/delete.ts:420-450`).

spec-requirement-23: Checkpoints add nothing to the site's folder. The site's files, its exports, and what a push sends are the same as without checkpoints.

origin: derived intent-constraint-12: a site deleted with its files kept leaves its folder behind, and that folder must not carry the deleted checkpoints. A full export archives all of `wp-content`, and a push sends that same export.

observed: read `apps/ui/src/features/sites/delete-site-dialog/index.tsx:54`, `apps/cli/lib/import-export/export/exporters/default-exporter.ts:198-238`, `apps/cli/commands/push.ts:677`.

spec-requirement-24: App settings → Usage shows the disk space that all sites' checkpoints use together, with "Clear all". "Clear all" deletes every checkpoint of every site.

origin: from-intent intent-constraint-10

spec-requirement-25: App settings shows Usage when the user isn't signed in to WordPress.com, with the checkpoint storage and "Clear all". When the user is signed in, Usage also shows what it shows today.

origin: derived intent-constraint-10: a user who isn't signed in still gets checkpoints, because they chat through another provider, import, and save checkpoints by hand.

observed: Usage is hidden when signed out (read `apps/ui/src/data/settings-sections.ts:498`). Chatting through Anthropic or another provider doesn't need a WordPress.com account (read `docs/design-docs/providers.md:21`).

spec-requirement-26: `studio site checkpoint create`, `list`, `restore`, `delete` and `prune` act on the checkpoints of the site at `--path`, which defaults to the current folder. They work on the same checkpoints the app shows, and each does what the same action does in the app.

origin: from-intent intent-constraint-11

observed: `--path` is the CLI's global site option and defaults to the current folder (read `apps/cli/index.ts:95-103`).

spec-requirement-27: `studio site checkpoint list` shows each checkpoint's id, date, origin, and how much deleting it frees. It prints a table, or JSON with `--format json`. `restore` and `delete` take an id from that list. `prune` runs the age and storage-cap cleanup now.

origin: derived intent-constraint-11 ("so the agent and scripts can use checkpoints too"): scripts read `studio list --format json`.

observed: read `apps/cli/commands/site/list.command.ts:6-11`.

spec-requirement-28: `studio --help` lists the checkpoint commands as `studio checkpoint …`. `studio site checkpoint …` runs the same commands.

origin: derived intent-constraint-11: `studio --help` lists every site command at the top level and keeps the `site` group hidden for older scripts, so a command that exists only under `site` would be missing from the help.

observed: read `apps/cli/index.ts:211-219` and `apps/cli/index.ts:341-357`.

spec-requirement-29: Run in a terminal, `studio site checkpoint restore` and `delete` ask the user to confirm. Run without a terminal, as the apps, scripts, and the agent's shell run them, they don't prompt and do what they were asked.

origin: derived intent-constraint-3, intent-constraint-11: the agent and scripts run the CLI without a terminal.

observed: CLI commands confirm only when `process.stdin.isTTY` (read `apps/cli/commands/uninstall.ts:103`, `apps/cli/commands/pull-archive.ts:476`). The agent's `Bash` tool runs commands without one (read `packages/agent/node/runtime/index.ts:606`).

spec-requirement-30: A MySQL site gets no checkpoints, and its prompts, pulls and imports work as they do today. When the user chooses "Save checkpoint" or runs `studio site checkpoint create` for it, they are told MySQL sites aren't supported yet, and nothing is saved. A MySQL site is one with a `wp-config.php` and none of these: `wp-content/db.php`, `wp-content/database/.ht.sqlite`, or the `sqlite-database-integration` mu-plugin. It is either a site added from an existing WordPress folder configured for MySQL or a site switched as the FAQ describes.

origin: from-intent intent-constraint-13

observed: Studio skips SQLite setup for exactly these sites (read `packages/common/lib/sqlite-integration.ts:29-51`). The FAQ tells users how to set one up (read `docs/user/docs/developer-tools/studio/frequently-asked-questions.md:44-56`).

spec-requirement-31: A restore doesn't start while a pull, an import, or another site operation holds the site, and it says which operation is in progress. While a restore runs, the site's other operations are refused the same way.

origin: derived intent-constraint-1: a pull runs for minutes, and the user can open the site's Checkpoints list during it.

observed: pull and import hold the site while they run (read `apps/cli/commands/pull.ts:429`, `apps/cli/commands/import.ts:287`). A blocked operation is refused with "Cannot run %1$s: %2$s is already in progress for this site" (read `apps/cli/lib/site-operations.ts:14-27`).

spec-requirement-32: The checkpoint features of the app work the same in the Desktop app, in `studio ui`, and in Studio Cloud. Where Studio Cloud's server runs a WordPress Studio older than checkpoints, the app shows no checkpoint controls, and the rest of it works as today.

origin: derived intent-constraint-10: the same `apps/ui` app runs in all three through its two connectors, and Studio Cloud serves one build of it to servers older than itself.

observed: read `AGENTS.md` ("Two Connectors, One Feature", "The `local` Connector Supports Older Servers"), `docs/design-docs/studio-serve.md` ("One UI for every server version"), and `apps/ui/src/data/core/connectors/local/index.ts:265-300`, which turns features off for a server older than them.

spec-requirement-33: A site switched to MySQL after it had checkpoints keeps them listed, and they can be deleted. Restoring one is refused with the message that MySQL sites aren't supported yet, and the site is unchanged, because its safety checkpoint can't be saved.

origin: derived intent-constraint-13, intent-constraint-2: the FAQ tells users how to switch an existing WordPress Studio site to MySQL, and with checkpoints on by default such a site already has checkpoints.

observed: read `docs/user/docs/developer-tools/studio/frequently-asked-questions.md:44-56`.

spec-requirement-34: When a prompt, a pull, an import or a restore adds no checkpoint because the site is unchanged since its most recent one (spec-requirement-19), that most recent checkpoint serves it instead:

- the prompt runs, and its message offers "Restore to before this", which restores that checkpoint. The chat shows no notice that no checkpoint was saved.
- the pull, import or restore runs, and restoring that checkpoint undoes it.
- age cleanup keeps that checkpoint at least as long as it would keep one saved at that moment.

origin: derived intent-constraint-4, intent-constraint-2, intent-constraint-6, intent-constraint-9, `0-intent/constraint-2.md`: a turn that ends by asking the user leaves the site unchanged, and the user's answer starts the next prompt, the one that changes the site. A pull the agent runs at the start of a turn finds the site unchanged since the prompt's checkpoint. A site left alone longer than "Keep checkpoints for" finds its most recent checkpoint already past it.

observed: the agent is told to end its turn right after asking, "the answer arrives as the user's next message" (read `packages/agent/node/system-prompt.ts:137`), and to answer questions about a site (read `packages/agent/node/system-prompt.ts:145`). The cleanup built so far counts a checkpoint's age from when it was saved (read `apps/cli/lib/checkpoints.ts:496-498`).

spec-requirement-35: When the user saves a checkpoint by hand, in the app or with `studio site checkpoint create`, and the site is unchanged since its most recent checkpoint, no checkpoint is added. That most recent checkpoint becomes a manual one instead, if it isn't one already, and no age or storage cleanup deletes it. Its row shows the name given. With no name given, a manual checkpoint keeps its name, and an automatic one shows that it was saved by hand.

origin: derived intent-constraint-9 ("Manual checkpoints are never cleaned up automatically"), intent-constraint-7 ("with an optional name"), `0-intent/constraint-2.md`: the user saves by hand after a turn that ended by asking them, before answering it, when the most recent checkpoint is that turn's automatic one; or saves twice with nothing changed between, the second time with no name.

observed: the agent ends its turn right after asking and waits for the user's next message (read `packages/agent/node/system-prompt.ts:137`).

## Acceptance criteria

spec-acceptance-criterion-1: Given a site whose files and database changed after a checkpoint, when the user restores the checkpoint, then the site's folder holds exactly the checkpoint's files with their contents, and wp-admin shows the content and settings the site had then.

spec-acceptance-criterion-2: Given a running site, when a checkpoint is saved, then the site serves pages throughout; when a checkpoint is restored, then the site is running afterward and serves the restored content.

spec-acceptance-criterion-3: Given a site changed since its most recent checkpoint, when a restore finishes, then the site's list shows a new "Before restore" checkpoint, and restoring it returns the site to its state before the restore. Given a site unchanged since its most recent checkpoint, when the user restores an older one, then the list gains no checkpoint, and restoring that most recent one returns the site to its state before the restore.

spec-acceptance-criterion-4: Given a restore whose safety checkpoint can't be saved, when the user restores, then the site is unchanged and the user is told why.

spec-acceptance-criterion-5: Given the user chooses Restore, Delete, "Delete all" or "Clear all" in the app, then nothing changes until they confirm. The restore confirmation says that changes since the checkpoint, including those made outside the chat, are undone, and that the current state is saved first.

spec-acceptance-criterion-6: Given a chat on a local site with checkpoints on, when the user sends its first prompt and each later or queued one, in the Desktop app, `studio ui` or a terminal `studio code`, then the site's Checkpoints list gains one checkpoint for each prompt that finds the site changed since its most recent checkpoint, showing the prompt and the chat's title. Restoring a prompt's checkpoint also undoes the agent's first change in that prompt.

spec-acceptance-criterion-7: Given the user edited the site in wp-admin after a prompt finished, when they send the next prompt and later restore to before it, then the wp-admin edit is present.

spec-acceptance-criterion-8: Given a running turn, when the user answers the agent's question or steers a message, then the list gains no checkpoint. When the agent pulls or imports with its tools into the chat's site after the site changed since the prompt's checkpoint, then a "Before pull" or "Before import" checkpoint is listed, holding the site as it was just before; when nothing changed since, the list gains none. Either way, restoring the prompt's checkpoint undoes the pull or import too.

spec-acceptance-criterion-9: Given a chat with several prompts that have checkpoints, when the user looks at any of those messages, then it offers "Restore to before this". Confirming it returns the site to its state when that message was sent.

spec-acceptance-criterion-10: Given a steered message, a message sent before this change, or a prompt sent with checkpoints off or whose checkpoint couldn't be saved or was deleted, when the user looks at that message, then it offers no "Restore to before this".

spec-acceptance-criterion-11: Given a chat whose agent is working, then none of its messages offers "Restore to before this" until the agent stops.

spec-acceptance-criterion-12: Given a prompt whose checkpoint can't be saved, when the user sends it, then the agent answers it, its message offers no restore, and the chat says no checkpoint was saved for it.

spec-acceptance-criterion-13: Given a local site with checkpoints on, including one the Add site flow or the Studio Code agent has just created, when the app, the CLI, an agent through `studio mcp`, or a Studio Code agent's tools in any chat pull or import into it, then a "Before pull" or "Before import" checkpoint is listed, holding the site as it was before, unless the site was unchanged since its most recent checkpoint. When that checkpoint can't be saved, the pull or import doesn't start, the site is unchanged, and the user is told why.

spec-acceptance-criterion-15: Given a local site, when the user chooses "Save checkpoint" in the site menu or in its Checkpoints list, with a name or without one, or runs `studio site checkpoint create --name "Before redesign"`, then the list shows a manual checkpoint with that name, or marked as saved by hand. No age or storage cleanup ever deletes it.

spec-acceptance-criterion-16: Given checkpoints off in App settings and a site on "Use app setting", when the user prompts, pulls or imports, then no checkpoint is saved and each works as today. Given that site set to On, checkpoints are saved. Given the app on and the site Off, none are.

spec-acceptance-criterion-17: Given a site set to Off that has checkpoints, when the user opens its Checkpoints list, then the checkpoints are there with Restore and Delete, and "Save checkpoint" saves one.

spec-acceptance-criterion-18: Given the settings changed in the Desktop app, when the user opens `studio ui`, runs the CLI, or restarts, then the settings apply there. An older WordPress Studio build opens the config without asking the user to update.

spec-acceptance-criterion-19: Given "Keep checkpoints for 7 days" and an automatic and a manual checkpoint both older than 7 days, when the site's next checkpoint is saved or `prune` runs, then the automatic one is gone and the manual one stays. Given "Forever", no checkpoint is deleted by age.

spec-acceptance-criterion-20: Given a site whose checkpoints pass 5 GB, when a checkpoint is saved, then its oldest automatic checkpoints are deleted until the site's checkpoints hold 5 GB or less. Its manual checkpoints and its most recent one stay. The user is told the first time this happens and not again.

spec-acceptance-criterion-21: Given a site whose own files pass 5 GB, when the user sends a prompt, then its checkpoint stays listed and the message offers "Restore to before this".

spec-acceptance-criterion-22: Given a site unchanged since its most recent checkpoint, when a prompt starts, a pull, an import or a restore runs, or the user saves a checkpoint by hand, then the site's Checkpoints list gains no checkpoint and its checkpoint storage doesn't grow. Given a change of a few kilobytes to a theme file or to a few database rows, a new checkpoint grows the storage by about that much, not by the size of the site or of its database.

spec-acceptance-criterion-23: Given a local site, when the user opens its Checkpoints list, then each row shows the date, the origin, and the space deleting it frees, with Restore and Delete, and the list has "Save checkpoint" and "Delete all". Deleting a row frees about the space it showed, and "Delete all" empties the list.

spec-acceptance-criterion-24: Given a checkpoint saved by a prompt, when its chat is archived, or deleted with `studio code sessions delete`, then the checkpoint stays listed with the prompt and the chat's title. The archived chat's message still offers "Restore to before this".

spec-acceptance-criterion-25: Given a site with checkpoints, when the user deletes the site from the app, keeping its files or not, or with `studio site delete`, then its checkpoints are gone and Usage no longer counts them.

spec-acceptance-criterion-26: Given a site with checkpoints, when the user looks in its folder, exports it, or pushes it, then no checkpoint data is there.

spec-acceptance-criterion-27: Given checkpoints on several sites, when the user opens App settings → Usage, then it shows their total disk use. "Clear all", once confirmed, deletes every checkpoint of every site.

spec-acceptance-criterion-28: Given a user not signed in to WordPress.com, when they open App settings, then Usage is there with the checkpoint storage and "Clear all".

spec-acceptance-criterion-29: Given a local site, when a script runs `studio site checkpoint create`, `list`, `restore <id>`, `delete <id>` or `prune` with `--path` to it, then each does to that site's checkpoints what the same action does in the app, and the app's Checkpoints list shows the result. `list --format json` prints each checkpoint's id, date, origin and the space deleting it frees.

spec-acceptance-criterion-30: Given `studio --help`, then it lists `checkpoint`, and `studio checkpoint list` and `studio site checkpoint list` print the same.

spec-acceptance-criterion-31: Given `studio site checkpoint restore` or `delete` run in a terminal, then it asks the user to confirm. Run without a terminal, it doesn't prompt and does what it was asked.

spec-acceptance-criterion-32: Given a MySQL site, when the user prompts, pulls or imports, then no checkpoint is saved and each works as today. When they choose "Save checkpoint" or run `studio site checkpoint create`, they are told MySQL sites aren't supported yet, and nothing is saved.

spec-acceptance-criterion-33: Given a pull or an import running on a site, when the user restores one of its checkpoints, then the restore is refused with a message naming what is in progress. Given a restore running, when the user starts a pull, the pull is refused the same way.

spec-acceptance-criterion-34: Given the same sites, when the user works with checkpoints in the Desktop app, in `studio ui`, and in Studio Cloud, then each shows the same checkpoints and actions. Given Studio Cloud on a server older than checkpoints, then the app shows no checkpoint controls and the rest of it works as today.

spec-acceptance-criterion-35: Given a site with checkpoints switched to MySQL as the FAQ describes, when the user opens its Checkpoints list, then its checkpoints are listed and can be deleted, and restoring one is refused with the message that MySQL sites aren't supported yet, leaving the site unchanged.

spec-acceptance-criterion-36: Given a turn that ended by asking the user a question without changing the site, when the user answers with the next prompt, then the site's Checkpoints list gains no checkpoint, the chat shows no notice about it, and the answer's message offers "Restore to before this", which returns the site to its state when the answer was sent.

spec-acceptance-criterion-37: Given "Keep checkpoints for 7 days" and a site unchanged since an automatic checkpoint saved 8 days ago, when the user sends a prompt, then its message offers "Restore to before this" for the next 7 days.

spec-acceptance-criterion-38: Given a site unchanged since its most recent checkpoint, an automatic one, when the user chooses "Save checkpoint" with a name or runs `studio site checkpoint create --name`, then the list gains no checkpoint, that most recent one shows the name, and no age or storage cleanup deletes it. Given a site unchanged since a manual checkpoint named "Before redesign", when the user saves a checkpoint with no name, then the list gains no checkpoint and still shows "Before redesign".

## Exclusions

spec-exclusion-1: The conversation doesn't rewind with the site. After a restore the chat keeps every message.

spec-exclusion-2: The agent gets no checkpoint tools. It reaches checkpoints only through the CLI.

spec-exclusion-3: A restore returns only the site's files and database. It doesn't change the site's WordPress Studio settings: name, PHP version, domain, HTTPS, connections.

spec-exclusion-4: A prompt in a chat set to the site's live WordPress.com environment, or in a chat without a local site, saves no checkpoint.

## Considered and not required

- A restore from the Checkpoints list or the CLI while an agent works in a chat on that site: it isn't blocked. Only the chat's own messages are (spec-requirement-8). The list and the CLI are used outside the chat.
- A prompt or a manual save while a pull or an import writes the site: no guarantee about that checkpoint's contents. The "Before pull" or "Before import" checkpoint holds the state before it.
- Two chats working on one site at once: restoring one prompt's checkpoint undoes the other chat's work too. Checkpoints are whole-site (intent-constraint-1), and the restore confirmation says everything since is undone.
- A site folder emptied outside Studio: Studio drops the site's record (observed: `apps/cli/commands/_events.ts:64-70`). Its checkpoints don't have to go then, and "Clear all" removes them.
- Messages copied into a chat branched from another: not required either way. The original chat's messages and the site's Checkpoints list still offer those checkpoints.
- A chat whose agent creates its site: its first prompt had no local site to save, so it gets no checkpoint (observed: `packages/agent/node/tools/create-site.ts:24-31`).
- Reading not taken: `studio site checkpoint …` only under the hidden `site` group. The CLI lists every site command at the top level (observed: `apps/cli/index.ts:211-213`), so a command only there would be missing from `studio --help`.
- Reading not taken: off also stops manual saves. The intent's case for off is the cost of automatic checkpoints on large sites.
- Reading not taken: the pull or import that fills a site just created, by the Add site flow or by the agent in the same turn, saves no checkpoint. `0-intent/constraint-1.md` says to always save one and drop the skipping.
- Reading not taken: "the last checkpoint" also covers the checkpoint the site was last restored to. After a restore the most recent checkpoint is the one saved before it, and the constraint compares with the last checkpoint, not the last one restored.
- Reading not taken: a manual save on an unchanged site still adds a checkpoint. `0-intent/constraint-2.md` says to save nothing.
- Reading not taken: a manual save on an unchanged site only says nothing changed. The moment the user saved would then go with an automatic checkpoint's cleanup, against intent-constraint-9.
- Reading not taken: the storage-cap notice once per site. The intent says Studio says so once.
- Reading not taken: retention set per site. The intent gives per-site settings only for on/off.
- Reading not taken: without a terminal, the CLI refuses restore and delete unless given a confirming flag. CLI commands don't prompt and do as asked without a terminal today (observed: `apps/cli/commands/uninstall.ts:103`).
- Reading not taken: a prompt whose checkpoint fails doesn't run. The intent stops only pulls and imports.
- Reading not taken: checkpoints skip `node_modules` or `.git` folders to save space. intent-constraint-1 says every file of the site.
- Reading not taken: a restore also returns the site's WordPress Studio settings. intent-constraint-1 says files and database.

## Left out by scope and present need

- Progress in the chat while a prompt waits for its checkpoint. It would show why a large site's prompt starts late. The intent doesn't ask for it.
- Updating an open Checkpoints list as soon as the CLI or the agent adds a checkpoint. It would save reopening the list. The intent doesn't ask for it.
- Telling the agent that its site was restored. It would keep the agent's view of the site right. The intent keeps the conversation as it is (intent-constraint-14) and asks for nothing more.
- Checkpoint settings in the CLI (`studio config set`). Scripts could switch checkpoints on or off. The intent places the settings in the app.
- `studio site checkpoint delete --all`. Scripts could clear a site in one call. The intent lists only the five subcommands.
- A per-site breakdown in Usage. It would show which site uses the space. The intent asks for the total, and each site's list shows its rows.
- Opening the chat from a checkpoint's row. It would lead back to the prompt. The intent doesn't ask for it.
- Checkpoints before other operations that overwrite a site, such as a Blueprint applied to an existing folder or a resumed `studio create --from`. They would protect those too. The intent names only prompts, pulls, imports, and manual saves.
- Agent instructions or skills about the checkpoint commands. They would let the agent use checkpoints without being told how. The intent gives the agent no checkpoint tools of its own (intent-constraint-11), and agent-facing changes aren't asked.
- A limit on how long a prompt's checkpoint may take. The intent sets none, and offers turning checkpoints off for sites where they are costly.

## Open assumptions

spec-assumption-1: A checkpoint saved while the site serves pages, or while WP-CLI writes the database, restores to a working site whose database is consistent. assumed: confirmed by restoring a checkpoint saved under page loads and a WP-CLI write, then loading the site and wp-admin.
