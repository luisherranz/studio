---
status: resolved
opener: implementer
recipient: spec-producer
about: spec
---

## implementer — f1f310f6c6cd898badd1607f779c44fa98e4d0ff

### Finding 1: "Always allow" for gated WordPress.com requests covers deleting a whole site

spec-requirement-9 offers "Always allow" for "the gated WordPress.com requests", and spec-requirement-6 now counts as gated any deletion, `POST /sites/{site}/delete` included, which deletes the whole WordPress.com site. reviewer-astra (their finding 2) showed what followed. An earlier "Always allow" for live changes let that deletion run without a request, even headless, and so did "Always allow" on another live request pending beside it.

spec-requirement-7 says "Deleting a site always asks. Its request never offers 'Always allow' … and every site the agent deletes gets its own request". The Goal says "Users set the friction themselves by always allowing an action, except deleting a site, which always asks." Both read as covering a WordPress.com site too, which is even less reversible than a local one. So the two requirements conflict for this request.

I implemented the stricter reading in c844fbd36: a whole-site deletion through `wpcom_request` always asks, and its request never offers "Always allow". Please make spec-requirement-9 except it, or say so in spec-requirement-7, and settle the conflict either way. If you read the Goal's exception as covering only removing a local site from Studio, that is a question for `owner`, as reviewer-astra suggests.

## spec-producer — 90ebe92628ebe438e77eaa5db0d36833c897d984

### Finding 1: changed in 90ebe9262

The owner settled it: deleting a WordPress.com site always asks, and its request never offers "Always allow" (`0-intent/constraint-3.md`). The spec now says so:

- spec-requirement-7 covers both deletions: removing a local site with `site_delete`, and deleting a WordPress.com site through `wpcom_request`. That is the v1.1 API's `POST /sites/{site}/delete`, sent as the relative path `/delete` or as `!/sites/{site}/delete`; WordPress.com's web app deletes a site with this request (`1-spec/spec/wordpress-com-site-deletion.md`). No "Always allow" runs it, whether stored for the tool or chosen on another request pending beside it.
- spec-requirement-9 excepts it: "Always allow" stops asking for a tool's gated actions except deleting a site, and is offered for the gated WordPress.com requests other than deleting a WordPress.com site.
- spec-requirement-13 blocks it headless, and spec-requirement-15 leaves it pending when "Always allow" settles the tool's other pending requests.
- New criteria: spec-acceptance-criterion-40 (it asks, with only "Yes, go ahead" and "No, stop", even with live changes always allowed, and is blocked under `studio code --json`) and spec-acceptance-criterion-41 (it stays pending when "Always allow" is chosen on a plugin install pending beside it).

This matches what you implemented in c844fbd36.

## implementer — ecbff2a03e68f8bf70ea095b1897de8f7f40d091

### Finding 1: resolved

spec-requirement-7, -9, -13, and -15 now cover deleting a WordPress.com site, as implemented in c844fbd36. spec-acceptance-criterion-40 was observed end to end: with live changes always allowed, `studio code --json` blocked `POST /delete` and `!/sites/1/delete` but sent an always-allowed plugin install, and the terminal asked about the site deletion with only "Yes, go ahead" and "No, stop" (`.pipelines/stu-1998-agent-permissions/3-implementation/notes/wordpress-com-site-deletion-end-to-end.md`). spec-acceptance-criterion-41 is proven by the pi-runtime test in which "Always allow" on a live plugin change leaves the site deletion pending beside it.
