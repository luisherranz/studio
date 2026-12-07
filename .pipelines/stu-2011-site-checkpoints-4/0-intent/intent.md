---
issue: STU-2011
---

# Site checkpoints: whole-site save points with rollback

## Goal

A user can take a local Studio site back to how it was before a Studio Code prompt, a pull, an import, or a moment they saved, every file and the database together, and can undo that return too.

## Constraints

intent-constraint-1: Whole-site or nothing. A checkpoint holds every file of the site and its database, and a restore always returns both.

intent-constraint-2: Every restore first saves a safety checkpoint of the site's current state, so the restore can itself be restored.

intent-constraint-3: Restoring and deleting a checkpoint confirm first.

intent-constraint-4: One automatic checkpoint per prompt. A turn is one prompt: from the user's message until the agent fully stops and waits for the next one; a run that pauses on `ask_user_question` is still the same turn. The checkpoint is taken at the start of each prompt, the first prompt of a chat included, before the agent changes anything, so it also holds the edits the user made by hand between prompts (Site Editor, wp-admin) and a restore never drops them silently. It shows on the user's message as "Restore to before this". No checkpoint is taken partway through a run: restoring undoes everything the agent did in answer to that message.

intent-constraint-5: When nothing changed since the last checkpoint, a checkpoint adds no data.

intent-constraint-6: A checkpoint is also taken automatically before a pull or an import into an existing site, since both overwrite it. When that checkpoint can't be saved, the pull or import stops.

intent-constraint-7: Manual checkpoints: "Save checkpoint" in the site menu and in the site's Checkpoints list, with an optional name. The same in the CLI: `studio site checkpoint create --name "Before redesign"`.

intent-constraint-8: Checkpoints are on or off for the app and per site. An app setting turns them on or off, on by default. A site setting offers "Use app setting / On / Off"; the main reason to turn it off is a site with very large uploads, where each checkpoint is costly. Both are new optional config fields (`preferences` for the app, the site's record for the site), so `CONFIG_VERSION` is not bumped.

intent-constraint-9: Automatic cleanup is by age, not count: "Keep checkpoints for 7 days / 30 days / 90 days / Forever", 30 days by default. A count says little about disk use: one prompt that generates images can add hundreds of MB, while 50 CSS tweaks add a few KB. A storage cap per site, about 5 GB, is a safety net: past it, the oldest automatic checkpoints are deleted first, and Studio says so once. Manual checkpoints are never cleaned up automatically.

intent-constraint-10: The site's Checkpoints list shows each checkpoint's date and where it came from: the prompt and chat title, a manual name, or "Before pull". Each checkpoint has Restore and Delete, and the list has "Delete all". Since checkpoints share stored data, each row shows how much deleting it frees, not its total size. App settings → Usage shows the total checkpoint storage across sites, with "Clear all".

intent-constraint-11: The CLI offers `studio site checkpoint create | list | restore | delete | prune`, so the agent and scripts can use checkpoints too. The agent gets no checkpoint tools of its own in this change.

intent-constraint-12: Checkpoints belong to the site, not the chat. Archiving or deleting a chat keeps them; deleting the site deletes them.

intent-constraint-13: MySQL sites get no checkpoints in this version, as if checkpoints were off for them: their prompts, pulls, and imports work as today, and asking for a checkpoint says MySQL sites aren't supported yet.

intent-constraint-14: Out of scope for now: rewinding the conversation along with the site. pi's session branching can add it later.
