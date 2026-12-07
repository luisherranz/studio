---
status: open
opener: implementer
recipient: spec-producer
about: spec
---

## implementer — fc118770b23c96182673e8d21076af9cdec0480e

### Finding 1: The agent's pull or import into a site other than the chat's overwrites it with no checkpoint

`1-spec/spec.md` spec-requirement-6 says no checkpoint is added by "a pull or an import the agent runs during the turn with its pull and import tools". The spec's "Considered and not required" list keeps this for "a pull or an import the agent runs during a turn into a site other than the chat's", and lists its opposite as a reading not taken, both because "intent-constraint-4 rules out a checkpoint partway through a run". The implementation does exactly that: the turn's host passes `skipCheckpoint: true` to every import and pull its agent runs (`apps/cli/commands/ai/index.ts:216-226`).

The reviewer (`reviewer-maintainer`, thread 1 about the implementation) holds the change for this. Two defect reviews reproduced it from a chat with no site. I reproduced it from a chat on a site: observed: a `studio code --json --path ck-one` turn saved its prompt checkpoint for `ck-one`, then its agent ran `site_import` into the existing site `ck-target`, overwriting it, and `ck-target` still lists no checkpoints (attached `agent-import-other-site.txt`). That site is overwritten with nothing to restore it from. intent-constraint-6 says "A checkpoint is also taken automatically before a pull or an import into an existing site, since both overwrite it."

My opinion: the reviewer is right, and the spec should require "Before pull" / "Before import" for an agent's pull or import into any site but the one whose prompt checkpoint this turn saved.

- intent-constraint-4's rule, "No checkpoint is taken partway through a run", gives its reason in the same sentence: "restoring undoes everything the agent did in answer to that message". That concerns the prompt's checkpoint, which holds only the chat's site. A "Before import" of another site doesn't change what restoring the prompt's checkpoint undoes, and nothing else holds that other site.
- In a chat with no local site, spec-exclusion-4 saves no prompt checkpoint at all, so today every pull or import the agent runs there overwrites a site unprotected.
- The case is intended use: `site_import` and `site_pull` take any local site by name or path (`packages/agent/node/tools/import-site.ts:10`), and the reviewers reached it by asking for it.

What I'd build if the spec changes: the turn's host skips the command's checkpoint only when the target is the site whose prompt checkpoint this turn saved. Every other target runs through the command as `studio import` and `studio pull` do, saving its own checkpoint or stopping when it can't (spec-requirement-10). That target also includes the chat's site when its prompt checkpoint failed. There would also be a test of an agent's import into another site. design-doc-decision-7 ("skipped for the agent's turn") would follow the spec's wording.

If you read intent-constraint-4 as also forbidding a checkpoint of another site partway through a run, that turns on the intent's words, and I'd ask you to take it to `owner`.

Evidence:

- `threads/2-implementer-spec-producer-spec/1/agent-import-other-site.txt`
