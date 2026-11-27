# Deleting a WordPress.com site through the API (read 2026-11-27)

Excerpts copied so a later change to the sources can't change what the spec cites.

## The request that deletes a WordPress.com site

WordPress.com's own web app, Calypso, deletes a site with `POST /sites/{siteId}/delete` on the v1.1
REST API (`wpcom.req.post` sends to v1.1 unless told otherwise). From
`client/state/sites/actions.js` at Automattic/wp-calypso `2a5e86eaf1538735bfdc6f62b1d627bf3c3267a9`
(https://github.com/Automattic/wp-calypso/blob/2a5e86eaf1538735bfdc6f62b1d627bf3c3267a9/client/state/sites/actions.js#L341-L362):

```js
/**
 * Returns a function which, when invoked, triggers a network request to delete
 * a site.
 * @param  {number}   siteId Site ID
 * @returns {Function}        Action thunk
 */
export function deleteSite( siteId ) {
	return ( dispatch, getState ) => {
		...
		return wpcom.req
			.post( `/sites/${ siteId }/delete` )
			.then( () => {
				dispatch( receiveDeletedSite( siteId ) );
				...
					translate( '%(siteDomain)s has been deleted.', { args: { siteDomain } } ),
```

The v1.1 API's public endpoint list (`https://public-api.wordpress.com/rest/v1.1/help/`, 255
endpoints) does not list `POST /sites/$site/delete`; for a site it lists only `GET /sites/$site`,
and its other deletions are `POST /sites/$site/<object>/…/delete`, such as
`POST /sites/$site/posts/$post_ID/delete` and `POST /sites/$site/media/$media_ID/delete`.

## How `wpcom_request` reaches it

`wpcom_request` sends a relative path under the site it is given (`/sites/{siteId}` followed by the
path) and an absolute path, written with a leading `!`, as written; `apiNamespace: ""` selects the
v1.1 API (`packages/agent/node/tools/wpcom-request.ts:221-229` at `41b5483cd`). So the relative path `/delete` and the absolute path `!/sites/{siteId}/delete`, each sent
as `POST` to v1.1, both send Calypso's site deletion.
