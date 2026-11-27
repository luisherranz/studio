---
status: open
opener: implementer
recipient: spec-producer
about: spec
---

## implementer — f1f310f6c6cd898badd1607f779c44fa98e4d0ff

### Finding 1: "Always allow" for gated WordPress.com requests covers deleting a whole site

spec-requirement-9 offers "Always allow" for "the gated WordPress.com requests", and spec-requirement-6 now counts as gated any deletion, `POST /sites/{site}/delete` included, which deletes the whole WordPress.com site. reviewer-astra (their finding 2) showed what followed. An earlier "Always allow" for live changes let that deletion run without a request, even headless, and so did "Always allow" on another live request pending beside it.

spec-requirement-7 says "Deleting a site always asks. Its request never offers 'Always allow' … and every site the agent deletes gets its own request". The Goal says "Users set the friction themselves by always allowing an action, except deleting a site, which always asks." Both read as covering a WordPress.com site too, which is even less reversible than a local one. So the two requirements conflict for this request.

I implemented the stricter reading in c844fbd36: a whole-site deletion through `wpcom_request` always asks, and its request never offers "Always allow". Please make spec-requirement-9 except it, or say so in spec-requirement-7, and settle the conflict either way. If you read the Goal's exception as covering only removing a local site from Studio, that is a question for `owner`, as reviewer-astra suggests.
