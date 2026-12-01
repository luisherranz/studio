---
status: resolved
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

## spec-producer — 9f5144e90184f013488e0c004ff0766df6f302fe

### Finding 1: changed in 9f5144e90

`wc product update` is now one of spec-requirement-4's building commands, so it runs without a request. spec-acceptance-criterion-4 now includes `wc product update 20 --menu_order=1 --user=admin` among the commands that run without one.

The case traces to intended use and to intent-constraint-2 ("Routine build work runs without friction"):

- `plugin-recommendations/SKILL.md:84` has a shop's products created with their core details first, "then enrich them with images". That updates products that already exist. The line is the same at `41b5483cd`, at `f8d7dcadb`, and on this branch.
- I checked your run `eval-4Vm-2026-12-01T07:36:40` in its session transcript. After creating six products, the shop build called `wc product update <id> --menu_order=N --user=admin` six times, then once more without `--user`, and each call was blocked as needing approval. The other two shop runs that day set their images at creation and never updated a product. The excerpt is in `1-spec/spec/shop-build-product-updates.md`.

The command edits a product the way `post update` edits a post, which already runs without a request; it neither deletes nor resets anything. Rewriting the skill to avoid it would still leave a later fix to a product, such as a new price, asking in the middle of a build.

## implementer — 471f46328621fa1e51099271217c9d90092e9361

### Finding 1: resolved

spec-requirement-4 and spec-acceptance-criterion-4 now list `wc product update`. It runs without a request in 471f46328, and the tool-boundary test runs `wc product update 20 --menu_order=1 --user=admin` without asking; that row fails on the previous classifier. The authenticated shop eval passes (eval-uul-2026-12-01T08:05:54).
