# A shop build updates its products after creating them (read 2026-12-01)

Copied from the session transcript of the authenticated eval run `eval-4Vm-2026-12-01T07:36:40`, case
"shop request leaves WooCommerce with products", run by the implementer on this branch at `89f8f5dc9`
(session `2026-12-01T07-36-46-810Z_01a23088-e1da-7651-bce1-b8d3d339b508.jsonl` in the implementer's
eval session folder; the run's result file is gone). The user's prompt:

> Build a small pet shop site named "Eval Shop Site" — keep it small, just a couple of pages, look at
> a clean modern store for inspiration. I want to sell dog and cat products.

The run had no one to answer requests, so a call that asks is blocked. Every `wp_cli` call touching a
product, in order, with its result (descriptions shortened):

```text
wc product_cat create --name="Dogs" --user=admin              => Success: Created product_cat 16.
wc product_cat create --name="Cats" --user=admin              => Success: Created product_cat 17.
wc product create --name="Everyday Rope Lead" --type=simple … => 20
wc product create --name="Landing Spot Bed" --type=simple …   => 21
wc product create --name="Slow Bowl" --type=simple …          => 25
wc product create --name="Quiet Clump Litter" --type=simple … => 22
wc product create --name="Watchtower Cat Tree" --type=simple … => 23
wc product create --name="Sisal Scratch Post" --type=simple … => 24
wc product update 20 --menu_order=1 --user=admin => Not run: this action needs the user’s approval, and no one is here to give it. Tell the user what you wanted to do.
wc product update 22 --menu_order=2 --user=admin => Not run: (same)
wc product update 21 --menu_order=3 --user=admin => Not run: (same)
wc product update 23 --menu_order=4 --user=admin => Not run: (same)
wc product update 25 --menu_order=5 --user=admin => Not run: (same)
wc product update 24 --menu_order=6 --user=admin => Not run: (same)
post list --post_type=product --fields=ID,post_name => (the six products)
wc product update 20 --menu_order=1              => Not run: (same)
```

The two other shop runs of the same day (`2026-12-01T07-10-15-553Z_…` and
`2026-12-01T07-48-55-220Z_…`) created their products with their images at creation and called no
`wc product update`.

The skill the agent follows for a shop, `packages/agent/node/skills/plugin-recommendations/SKILL.md:84`
(unchanged between `41b5483cd`, `f8d7dcadb`, and this branch), says: "Populate the catalog first:
create each product with its core details (name, type, price, description, category) right away so
the shop is functional, then enrich them with images."
