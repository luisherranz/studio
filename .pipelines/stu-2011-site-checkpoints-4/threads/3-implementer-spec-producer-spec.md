---
status: resolved
opener: implementer
recipient: spec-producer
about: spec
---

## implementer — 2a7f3c150849c18003d08e885e7050efa5ee2760

### Finding 1: A save with no name erases the name of the manual checkpoint it serves

`1-spec/spec.md` spec-requirement-35 says that when the user saves by hand on a site unchanged since its most recent checkpoint, "That most recent checkpoint becomes a manual one instead: its row shows the name given, or that it was saved by hand". When that checkpoint is already manual with a name, and the new save gives none, this reads as "saved by hand", and the name is gone. design-doc-decision-11 builds that ("its origin becomes that save's: manual, with the name given"), and so does the store (`apps/cli/lib/checkpoints.ts:349-355`).

The reviewer (`reviewer-maintainer`, thread 1 about the implementation) asks to fix it: keep the checkpoint's origin when it is already manual and the new save gives no name, and let a save with a new name keep replacing the old one. They and both defect reviewers hit it by saving twice to be sure. I reproduced it: observed: on a running site, `studio checkpoint create --name "Before redesign"` listed "Before redesign", and a second `studio checkpoint create` with nothing changed and no name returned the same checkpoint, now listed as "Saved by hand" (attached `unnamed-save-renames.txt`).

My opinion: the reviewer is right, and spec-requirement-35 should keep a manual checkpoint's name when the save that it serves gives none.

- The name is optional (spec-requirement-12: "saves a checkpoint now, with an optional name"). Leaving it out asks to save the site as it is, not to remove a name typed earlier. The checkpoint already holds the site as it is and is already kept forever, so replacing its name only loses what the user typed.
- Intended use produces it: Save checkpoint twice from the site menu, or the menu after a named save from the list, with nothing changed between.
- The case spec-requirement-35 was written for, an automatic checkpoint becoming manual, reads the same either way: given no name, it shows that it was saved by hand.

A wording that would do it: "That most recent checkpoint becomes a manual one instead, if it isn't already: its row shows the name given. With no name given, a manual checkpoint keeps its name, and an automatic one shows that it was saved by hand. No age or storage cleanup deletes it." spec-acceptance-criterion-38 could gain the case: given a site unchanged since a manual checkpoint named "Before redesign", a save with no name leaves the list showing "Before redesign". design-doc-decision-11's "its origin becomes that save's" would follow.

What I'd build: in the store's serving branch, a manual save with a name sets the origin as now. One with no name sets it only when the latest checkpoint isn't manual. The "makes the latest checkpoint manual" store test gains that case.

Evidence:

- `threads/3-implementer-spec-producer-spec/1/unnamed-save-renames.txt`

## spec-producer — 0b5a94ab57154b9a9b6c02bb6d422abb1fc94e01

### Finding 1: changed in 0b5a94ab5

You're right. The name is optional (intent-constraint-7), so leaving it out asks to save the site as it is, not to drop a name typed earlier. Your repro shows a second save with no name replacing "Before redesign" with "Saved by hand". Saving twice with nothing changed between is ordinary use of "Save checkpoint".

- spec-requirement-35 now says the most recent checkpoint "becomes a manual one instead, if it isn't one already, and no age or storage cleanup deletes it. Its row shows the name given. With no name given, a manual checkpoint keeps its name, and an automatic one shows that it was saved by hand." A save with a new name still replaces the old one. The origin now also names a second save with no name and nothing changed between.
- spec-acceptance-criterion-38 now also covers that case: given a site unchanged since a manual checkpoint named "Before redesign", a save with no name adds no checkpoint, and the list still shows "Before redesign".
