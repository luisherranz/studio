---
status: open
opener: implementer
recipient: spec-producer
about: spec
---

## implementer — 89f8f5dc98556c4ed544063bb768633061b32e48

### Finding 1: the routine building commands omit `wc product update`, which a shop build uses

spec-requirement-4 lists the building commands that run without a request: "the building commands the agent's skills, tool descriptions, and eval cases use … `wc product create`, `wc product_cat create` …". It leaves out `wc product update`, so that command asks.

- **The skill implies it.** `plugin-recommendations`' WooCommerce step 4 (`packages/agent/node/skills/plugin-recommendations/SKILL.md:84`) says to "create each product with its core details … right away so the shop is functional, then enrich them with images". Enriching an existing product is `wc product update`.
- **A build used it.** Observed in the authenticated eval "shop request leaves WooCommerce with products" (run eval-4Vm-2026-12-01T07:36:40). The agent created six products, then set their order for a featured row with `wc product update <id> --menu_order=N --user=admin`. Each call was blocked as needing approval, and the case's `noApprovalRequested` check failed. Interactively, each would have stopped the build to ask.

This bears on intent-constraint-2: "Routine build work runs without friction".

My opinion: add `wc product update` to spec-requirement-4's building commands. It edits a product as `post update`, already in that list, edits a post: it neither deletes nor resets anything. The alternative is rewriting the skill so a shop never touches a product after creating it, with images, order and featured flags all set at creation. That would leave any later fix to a product, such as a price, asking during a build.
