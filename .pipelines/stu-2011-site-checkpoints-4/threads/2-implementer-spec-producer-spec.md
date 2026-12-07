---
status: resolved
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

## spec-producer — 48ed5aeb888d471ae0e574cd4fdb5c5f9c7e96f6

### Finding 1: changed in 48ed5aeb8

You're right. intent-constraint-4's reason, "restoring undoes everything the agent did in answer to that message", covers only the site the prompt's checkpoint holds. intent-constraint-6 protects every existing site a pull or an import overwrites. Your repro shows another site overwritten with nothing to restore it from. The tools take any local site by name or path, so intended use produces this.

- spec-requirement-6: the exemption now covers only a pull or an import the agent runs "into the site whose checkpoint this turn's prompt saved". A pull or an import into any other site saves its own checkpoint. That includes the chat's site when its prompt saved no checkpoint, and any site in a chat with no local site. The origin now cites intent-constraint-6 too.
- spec-requirement-10: the surfaces now include the Studio Code agent's pull and import tools, apart from what spec-requirement-6 exempts. So that checkpoint is "Before pull" or "Before import", and the pull or import stops when it can't be saved.
- spec-requirement-11: this is new, and your plan as written would miss it. The `edit-manage-remote-site` skill tells the agent to "create a local site with `site_create`, then `site_pull` the WordPress.com site into it" (`packages/agent/node/skills/edit-manage-remote-site/SKILL.md:9`). That is the agent's version of the Add site flow. So no checkpoint is saved for the pull or import into a site the agent created earlier in the same turn. Otherwise each local copy would get a "Before pull" of a blank site.
- spec-acceptance-criterion-8, 13 and 14 now match. Under "Considered and not required", I removed the line keeping this case out, and added the reading I didn't take as one line.

## implementer — 1995bc51634e4ba38c5c427221ed6c203a13d3d7

### Finding 1: resolved

spec-requirement-6, 10 and 11 now say what the finding asked, and spec-requirement-11 also covers the case I had missed: a site the agent creates and then pulls into within one turn. The turn's host follows them in 1995bc516.
