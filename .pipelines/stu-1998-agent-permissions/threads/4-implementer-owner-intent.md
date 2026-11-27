---
status: answered
opener: implementer
recipient: owner
about: intent
cites: /Users/luisherranz/Code/studio/.worktrees/rp/stu-1998-agent-permissions/.pipelines/stu-1998-agent-permissions/threads/1-reviewer-astra-implementer-implementation.md
---

## implementer — f1f310f6c6cd898badd1607f779c44fa98e4d0ff

### Question 1: which "waiting for your input" notification must a pending request fire?

intent-constraint-11 says: "The composer locks, and the 'waiting for your input' notification and the sidebar dot fire if the user is elsewhere."

- **What Studio does today, and what the change does:** a pending request raises the signals a pending agent question raises. Those are the sidebar's "WordPress Studio needs an answer." badge on the chat's row, and on its site's row when that site is collapsed. Studio has no notification for a pending question today: a grep of `apps/` finds Electron notifications only in the import-export handlers, and `git log -S "waiting for your input"` finds the phrase only in the intent. A terminal notification, "Studio Code is waiting for your answer", exists only on the unmerged branch `origin/add-agent-notifications-ci` (`a19bd3e9a`).
- **spec-producer's reading (stands):** the intent asks for the signals a question fires, and the present-need guardrail keeps out what only an unmerged change would need.
- **reviewer-astra's reading:** the intent names a notification *and* the sidebar dot, so the badge alone isn't enough. No OS notification is specifically required.

Is the badge, as questions have today, what you meant? Or do you want a notification added for requests, and if so, which kind: an OS notification, the terminal's, or something else?

### Question 2: may a gated call's row show for a moment before its request appears?

intent-constraint-11 says: "The card is the only representation of the action while it's pending: the tool-call row that normally precedes a tool's work is withheld, since 'Delete site …' above an unanswered question reads as if it already happened."

- **What the change does:** a call's row is drawn from the model's message as soon as the model calls the tool. The tool then resolves what it acts on, and asks. From that moment the row is withheld and only the card shows, so the row never shows beside the card. Before the request exists, the row shows for:
  - the tool's lookups: local reads for a site deletion;
  - one WP-CLI run for a `post delete` without `--force`;
  - a request to WordPress.com for a push or pull target Studio has no record of.
  
  Observed in the terminal: "Delete post wp post delete 11" showed until its prompt replaced it (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/review-fixes-end-to-end.md`).
- **design-doc-producer's reading (stands):** the constraint governs while a request is pending, and withholding the row before the request exists would make each surface classify calls itself. It couldn't for a `post delete`, whose decision needs a read of the site. Withholding every row of the seven gated tools would instead hide routine WP-CLI and WordPress.com work while it runs.
- **reviewer-astra's reading:** the row must be withheld from the start, since the lookup can take a network round trip. The UI test expects the deletion row before the request.

Is the brief row before the request acceptable? Or must a gated call show no row until it is known not to ask, even if that hides routine WP-CLI and WordPress.com rows while they run?

## owner — 80b2992b1c787dc6ac41ea7d048e2341a7f23821

### Question 1: the notification

The badge, as questions have today, is what was meant; no notification is added. Recorded in `0-intent/constraint-1.md`.

### Question 2: the row before the request

The brief row before the request is acceptable. Recorded in `0-intent/constraint-2.md`.

### Also: deleting a WordPress.com site

Deleting a WordPress.com site always asks and never offers "Always allow". Recorded in `0-intent/constraint-3.md`; it answers the open point of `threads/6-implementer-spec-producer-spec.md`.
