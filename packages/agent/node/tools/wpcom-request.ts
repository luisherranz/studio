import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getRemoteSites } from '@studio/common/lib/remote-sites';
import { __, sprintf } from '@wordpress/i18n';
import { Type, type Static, type TObjectOptions, type TSchema } from 'typebox';
import { defineTool, REMOTE_OVERWRITE, type ApprovalAsk } from './define-tool';
import { textResult } from './utils';
import type { StudioAgentHost } from '@studio/agent/node/host';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ApiResponse = any;

// Not `Type.Record`: its `patternProperties` schema makes Gemini 4 Argon fail
// unrelated tool calls with MALFORMED_FUNCTION_CALL.
function record< T extends TSchema >( values: T, options: TObjectOptions ) {
	return Type.Unsafe< Record< string, Static< T > > >(
		Type.Object( {}, { ...options, additionalProperties: values } )
	);
}

const BODY_FILE_FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/**
 * Strips oversized fields from API responses that can't be filtered via query params.
 *
 * Special case: the WP.com /sites/{id} endpoint returns a `plan` object whose
 * `features.available` sub-field alone is 60K+ characters (what every other plan would
 * add), which can push the tool result past the agent's output budget. The v1.1 API
 * doesn't support sub-field filtering (e.g. `fields=plan.features.active`), so we can't
 * solve this via query params. `features.active` stays: it is what this site's plan
 * includes, which is what the agent works within.
 *
 * This is NOT a pattern to follow for other endpoints. For general large responses,
 * the skill instructs the agent to use `_fields` (wp/v2) or `fields` (v1.1)
 * query params to request only the properties it needs.
 */
function stripOversizedFields( result: ApiResponse ): ApiResponse {
	if (
		result &&
		typeof result === 'object' &&
		! Array.isArray( result ) &&
		result.plan?.features
	) {
		return {
			...result,
			plan: {
				product_id: result.plan.product_id,
				product_slug: result.plan.product_slug,
				product_name_short: result.plan.product_name_short,
				expired: result.plan.expired,
				is_free: result.plan.is_free,
				features: { active: result.plan.features.active },
			},
		};
	}
	return result;
}

function getErrorMessage( error: unknown ): string {
	if ( error instanceof Error ) {
		return error.message;
	}
	return String( error );
}

function hasOwnProperty( value: Record< string, unknown >, key: string ): boolean {
	return Object.prototype.hasOwnProperty.call( value, key );
}

function isRecord( value: unknown ): value is Record< string, unknown > {
	return Boolean( value && typeof value === 'object' && ! Array.isArray( value ) );
}

function validateBodyFileFieldName( host: StudioAgentHost, key: string ): void {
	if ( ! BODY_FILE_FIELD_NAME_PATTERN.test( key ) ) {
		throw new Error(
			`bodyFiles keys must be top-level REST body field names such as "content" or "excerpt", not filenames, nested paths, or JSON paths. Use the value as the file path, for example bodyFiles: { content: "${ host.wpcom.payloadsDirectory }/home.html" }.`
		);
	}
}

function resolveBodyFilePath( host: StudioAgentHost, filePath: string ): string {
	const root = host.wpcom.payloadsDirectory;
	const resolvedPath = path.resolve( root, filePath );
	const relativePath = path.relative( root, resolvedPath );

	if ( ! relativePath || relativePath.startsWith( '..' ) || path.isAbsolute( relativePath ) ) {
		throw new Error( `bodyFile and bodyFiles paths must be files in ${ root }.` );
	}

	return resolvedPath;
}

function validateSingleBodySource(
	body: Record< string, unknown > | undefined,
	bodyFile: string | undefined,
	bodyFiles: Record< string, string > | undefined
): void {
	if ( bodyFile && ( body || bodyFiles ) ) {
		throw new Error(
			'Use only one request body source: body, bodyFile, or bodyFiles. bodyFile provides the entire JSON request body.'
		);
	}
}

async function readBodyFile(
	host: StudioAgentHost,
	bodyFile: string
): Promise< Record< string, unknown > > {
	const fileContents = await readFile( resolveBodyFilePath( host, bodyFile ), 'utf8' );
	let parsed: unknown;
	try {
		parsed = JSON.parse( fileContents );
	} catch {
		throw new Error( 'bodyFile must contain valid JSON.' );
	}
	if ( ! isRecord( parsed ) ) {
		throw new Error( 'bodyFile JSON must be an object.' );
	}
	return parsed;
}

async function mergeBodyFiles(
	host: StudioAgentHost,
	body: Record< string, unknown > | undefined,
	bodyFiles: Record< string, string > | undefined
): Promise< Record< string, unknown > > {
	const mergedBody: Record< string, unknown > = { ...( body ?? {} ) };

	if ( ! bodyFiles ) {
		return mergedBody;
	}

	for ( const [ key, filePath ] of Object.entries( bodyFiles ) ) {
		validateBodyFileFieldName( host, key );
		if ( body && hasOwnProperty( body, key ) ) {
			throw new Error(
				`wpcom_request defines both body.${ key } and bodyFiles.${ key }. Put file-backed fields only in bodyFiles.`
			);
		}

		mergedBody[ key ] = await readFile( resolveBodyFilePath( host, filePath ), 'utf8' );
	}

	return mergedBody;
}

async function resolveRequestBody(
	host: StudioAgentHost,
	body: Record< string, unknown > | undefined,
	bodyFile: string | undefined,
	bodyFiles: Record< string, string > | undefined
): Promise< Record< string, unknown > > {
	validateSingleBodySource( body, bodyFile, bodyFiles );
	if ( bodyFile ) {
		return readBodyFile( host, bodyFile );
	}
	return mergeBodyFiles( host, body, bodyFiles );
}

// What a deletion removes, when the path names it.
interface DeletedObject {
	type: 'post' | 'page' | 'media' | 'comment' | 'user';
	id: string;
}

// The change a request makes that asks for approval first.
type LiveChange =
	| { kind: 'delete'; object?: DeletedObject }
	| { kind: 'delete-site' }
	| { kind: 'install' | 'activate' | 'deactivate' | 'remove'; plugin?: string }
	| { kind: 'switch-theme'; theme: string };

const DELETED_OBJECT_TYPES: Record< string, DeletedObject[ 'type' ] > = {
	posts: 'post',
	pages: 'page',
	media: 'media',
	comments: 'comment',
	users: 'user',
};

function pluginName( value: unknown ): string | undefined {
	if ( typeof value !== 'string' || ! value ) {
		return undefined;
	}
	try {
		return decodeURIComponent( value ).split( '/' )[ 0 ];
	} catch {
		return value;
	}
}

// A boolean REST parameter as WordPress reads it: "false", "0", and "" are false.
function restBoolean( value: unknown ): boolean {
	return typeof value === 'string'
		? ! [ 'false', '0', '' ].includes( value.toLowerCase() )
		: Boolean( value );
}

/**
 * The parameters a request sends, wherever it puts them: the path's inline query, `query`, and the
 * body. WordPress reads each of them, the body first.
 */
function sentParams(
	fullPath: string,
	query: Record< string, unknown > | undefined,
	body: Record< string, unknown > | undefined
): Record< string, unknown > {
	const inline = fullPath.includes( '?' ) ? fullPath.slice( fullPath.indexOf( '?' ) + 1 ) : '';
	return { ...Object.fromEntries( new URLSearchParams( inline ) ), ...query, ...body };
}

/**
 * The method WordPress runs a request with: the `_method` of its query, which WordPress reads before
 * routing, or else the request's own. A `_method` WordPress would ignore or couldn't run, or two that
 * disagree, is refused, so Studio never judges a request by a method other than the one it runs.
 */
function effectiveMethod(
	method: string,
	fullPath: string,
	query: Record< string, unknown > | undefined,
	body: Record< string, unknown > | undefined
): string {
	if ( body && '_method' in body ) {
		throw new Error( 'Send `_method` in the query, where WordPress reads it, not in the body.' );
	}
	const inline = fullPath.includes( '?' ) ? fullPath.slice( fullPath.indexOf( '?' ) + 1 ) : '';
	const overrides = new Set(
		[
			...new URLSearchParams( inline ).getAll( '_method' ),
			...( query && '_method' in query ? [ String( query._method ) ] : [] ),
		].map( ( value ) => value.toUpperCase() )
	);
	if ( overrides.size > 1 ) {
		throw new Error( 'The request sets `_method` to different methods: send one.' );
	}
	const [ override ] = overrides;
	if ( override && ! [ 'GET', 'POST', 'PUT', 'PATCH', 'DELETE' ].includes( override ) ) {
		throw new Error( `\`_method\` must be GET, POST, PUT, PATCH, or DELETE, not "${ override }".` );
	}
	return override ?? method;
}

// The path a request sends, without its API namespace, inline query, or trailing slash.
const normalizePath = ( fullPath: string ) =>
	fullPath
		.split( '?' )[ 0 ]
		.replace( /^\/(?:wp|wpcom|rest)\/v[\d.]+(?=\/)/, '' )
		.replace( /\/+$/, '' );

/**
 * The change a request makes, when it asks for approval: any deletion, whether run as `DELETE` or
 * sent as the v1.1 API's `POST …/delete`, and a write that installs, activates, deactivates, or
 * removes a plugin, or switches the theme, in the v1.1 API (`v1`) or the `wp/v2` API. `method` is
 * the one WordPress runs (`effectiveMethod`).
 */
function findLiveChange(
	method: string,
	sitePath: string,
	params: Record< string, unknown >,
	v1: boolean
): LiveChange | undefined {
	const deletes = method === 'DELETE' || /(^|\/)delete$/.test( sitePath );
	const [ , resource, rest ] = sitePath.match( /^\/sites\/[^/]+\/([^/]+)(?:\/(.+))?$/ ) ?? [];
	if ( resource === 'plugins' && deletes ) {
		return { kind: 'remove', plugin: pluginName( rest?.replace( /(^|\/)delete$/, '' ) ) };
	}
	if ( deletes ) {
		if ( resource === 'delete' && ! rest ) {
			return { kind: 'delete-site' };
		}
		// Only the object's own route deletes it: `/posts/12/revisions/34` deletes a revision.
		const type = DELETED_OBJECT_TYPES[ resource ?? '' ];
		const id = rest?.match( /^([^/]+?)(?:\/delete)?$/ )?.[ 1 ];
		return { kind: 'delete', object: type && id && id !== 'delete' ? { type, id } : undefined };
	}
	if ( method !== 'POST' && method !== 'PUT' && method !== 'PATCH' ) {
		return undefined;
	}
	if ( resource === 'themes' ) {
		return rest === 'mine' && 'theme' in params
			? { kind: 'switch-theme', theme: String( params.theme ) }
			: undefined;
	}
	if ( resource !== 'plugins' ) {
		return undefined;
	}
	if ( ! rest ) {
		return { kind: 'install', plugin: pluginName( params.slug ) };
	}
	if ( rest.endsWith( '/install' ) ) {
		return { kind: 'install', plugin: pluginName( rest.slice( 0, -'/install'.length ) ) };
	}
	// v1.1 reads only `active`; `wp/v2` reads only `status`: "active", "network-active", or "inactive".
	if ( v1 ? 'active' in params : 'status' in params ) {
		const active = v1 ? restBoolean( params.active ) : params.status !== 'inactive';
		return { kind: active ? 'activate' : 'deactivate', plugin: pluginName( rest ) };
	}
	return undefined;
}

const hostOf = ( value: string ) => value.replace( /^https?:\/\//, '' ).replace( /\/+$/, '' );

// A site's name from its connection to a local site; otherwise from WordPress.com, or as `site` names it.
async function findSiteName( host: StudioAgentHost, site: string ): Promise< string > {
	const connected = ( await getRemoteSites( 'wpcom' ).catch( () => [] ) ).find(
		( remote ) => String( remote.id ) === site || hostOf( remote.url ) === site
	);
	if ( connected ) {
		return connected.name;
	}
	const found = ( await host.wpcom
		.request( 'GET', `/sites/${ encodeURIComponent( site ) }`, { fields: 'name' } )
		.catch( () => undefined ) ) as { name?: unknown } | undefined;
	return typeof found?.name === 'string' && found.name ? found.name : site;
}

function describeDeletedObject( object: DeletedObject, site: string ): string {
	switch ( object.type ) {
		case 'post':
			/* translators: 1: post ID, 2: site name */
			return sprintf( __( 'Delete post ID %1$s from “%2$s”?' ), object.id, site );
		case 'page':
			/* translators: 1: page ID, 2: site name */
			return sprintf( __( 'Delete page ID %1$s from “%2$s”?' ), object.id, site );
		case 'media':
			/* translators: 1: media item ID, 2: site name */
			return sprintf( __( 'Delete media item ID %1$s from “%2$s”?' ), object.id, site );
		case 'comment':
			/* translators: 1: comment ID, 2: site name */
			return sprintf( __( 'Delete comment ID %1$s from “%2$s”?' ), object.id, site );
		case 'user':
			/* translators: 1: user ID, 2: site name */
			return sprintf( __( 'Delete user ID %1$s from “%2$s”?' ), object.id, site );
	}
}

// `site` is the name of the site the request addresses, or undefined when it addresses none.
function describeLiveChange( change: LiveChange, site: string | undefined ): ApprovalAsk {
	// Deleting a whole site always asks, as deleting a local one does.
	const request = ( title: string, consequence: string ): ApprovalAsk => ( {
		title,
		consequences: [ consequence ],
		canAlwaysAllow: change.kind !== 'delete-site',
		approvedLabel: __( 'Live site change approved' ),
		deniedLabel: __( 'Live site change denied' ),
	} );
	if ( site === undefined ) {
		return request(
			__( 'Delete from your WordPress.com account?' ),
			__(
				'This changes your WordPress.com account right away, and Studio can’t tell whether what it deletes can be restored.'
			)
		);
	}
	switch ( change.kind ) {
		case 'delete':
			return request(
				change.object
					? describeDeletedObject( change.object, site )
					: /* translators: %s: site name */
					  sprintf( __( 'Delete content from “%s”?' ), site ),
				__(
					'This changes the live site right away, and Studio can’t tell whether what it deletes can be restored.'
				)
			);
		case 'delete-site':
			return request(
				/* translators: %s: site name */
				sprintf( __( 'Delete the WordPress.com site “%s”?' ), site ),
				__( 'The site and everything on it will be deleted — this cannot be undone.' )
			);
		case 'switch-theme':
			return request(
				/* translators: 1: site name, 2: theme name */
				sprintf( __( 'Switch “%1$s” to the theme “%2$s”?' ), site, change.theme ),
				__( 'Every visitor will see the live site’s new design right away.' )
			);
		case 'install':
			return request(
				change.plugin
					? /* translators: 1: plugin name, 2: site name */
					  sprintf( __( 'Install the plugin “%1$s” on “%2$s”?' ), change.plugin, site )
					: /* translators: %s: site name */
					  sprintf( __( 'Install a plugin on “%s”?' ), site ),
				__( 'The plugin will be added to the live site right away.' )
			);
		case 'activate':
			return request(
				/* translators: 1: plugin name, 2: site name */
				sprintf( __( 'Activate the plugin “%1$s” on “%2$s”?' ), change.plugin ?? '', site ),
				__( 'Visitors to the live site will see its effects right away.' )
			);
		case 'deactivate':
			return request(
				/* translators: 1: plugin name, 2: site name */
				sprintf( __( 'Deactivate the plugin “%1$s” on “%2$s”?' ), change.plugin ?? '', site ),
				__( 'What it adds will stop working on the live site right away.' )
			);
		case 'remove':
			return request(
				change.plugin
					? /* translators: 1: plugin name, 2: site name */
					  sprintf( __( 'Delete the plugin “%1$s” from “%2$s”?' ), change.plugin, site )
					: /* translators: %s: site name */
					  sprintf( __( 'Delete plugins from “%s”?' ), site ),
				__( 'The plugin files will be removed from the live site.' )
			);
	}
}

export const WPCOM_REQUEST_TOOL_NAME = 'wpcom_request';

/**
 * A generic WP.com REST API tool for managing the user's WordPress.com sites.
 * Instead of hardcoding individual endpoints, this provides a single flexible tool
 * that can call any WP.com REST API endpoint. The AI agent determines the correct
 * endpoints based on its knowledge of the WordPress.com REST API.
 */
export function createWpcomRequestTool( payloadsDirectory: string ) {
	return defineTool(
		WPCOM_REQUEST_TOOL_NAME,
		'Makes a request to the WordPress REST API (wp/v2) or WordPress.com REST API (v1.1) for the WordPress.com site `siteId`. ' +
			'Defaults to the WordPress REST API (wp/v2). Use this to manage posts, pages, templates, template parts, ' +
			'media, plugins, themes, settings, and any other site resource. ' +
			'The path is relative to /sites/{siteId}/ — for example, pass "/posts" to call /wp/v2/sites/{siteId}/posts. ' +
			'For non-site endpoints, start the path with "!" (e.g., "!/me") to use an absolute path.',
		{
			siteId: Type.Number( { description: 'The WordPress.com site ID.' } ),
			method: Type.Enum( [ 'GET', 'POST', 'PUT', 'DELETE' ], {
				description: 'HTTP method for the request.',
			} ),
			path: Type.String( {
				description:
					'API path relative to /sites/{siteId}/, e.g. "/posts", "/posts/123", "/templates", "/template-parts". ' +
					'Prefix with "!" to use an absolute path (e.g. "!/me").',
			} ),
			query: Type.Optional(
				record( Type.Unknown(), {
					description:
						'Query parameters as key-value pairs, e.g. { "per_page": 20, "status": "publish" }.',
				} )
			),
			body: Type.Optional(
				record( Type.Unknown(), {
					description: 'Request body for POST/PUT requests as key-value pairs.',
				} )
			),
			bodyFile: Type.Optional(
				Type.String( {
					description: `Optional full request body file for POST/PUT requests. The file must be a valid JSON object stored in ${ payloadsDirectory } (pass its absolute path), and it becomes the entire REST body. Use this for endpoints such as global styles that expect nested JSON objects. Do not combine bodyFile with body or bodyFiles.`,
				} )
			),
			bodyFiles: Type.Optional(
				record( Type.String(), {
					description:
						`Optional file-backed string body fields for POST/PUT requests. Keys must be top-level REST body field names like "content"; do not use filenames, file extensions, nested fields, dots, slashes, or JSON paths as keys. Values must be absolute paths of files in ${ payloadsDirectory }. ` +
						`Example: { "content": "${ payloadsDirectory }/home.html" }. Use this for large generated strings instead of inlining them in body.`,
				} )
			),
			apiNamespace: Type.Optional(
				Type.String( {
					description:
						'API namespace. Defaults to "wp/v2" (WordPress REST API). ' +
						'Set to "wpcom/v2" for WordPress.com v2 endpoints, or omit/leave empty to fall back to WP.com REST API v1.1. ' +
						'Use wp/v2 for standard WordPress resources (posts, pages, templates, media, users, etc.). ' +
						'Use WP.com v1.1 (set apiNamespace to "") for WP.com-specific endpoints like /plugins, /themes/mine.',
				} )
			),
		},
		async ( args, { host, askApproval } ) => {
			try {
				let fullPath: string;
				if ( args.path.startsWith( '!' ) ) {
					fullPath = args.path.slice( 1 );
				} else {
					const relativePath = args.path.startsWith( '/' ) ? args.path : `/${ args.path }`;
					fullPath = `/sites/${ args.siteId }${ relativePath }`;
				}

				// An empty string means "use WP.com REST API v1.1" (no apiNamespace → isRestAPI=true in wpcom-xhr-request).
				const apiNamespace = args.apiNamespace ?? 'wp/v2';
				const queryParams: Record< string, unknown > = { ...( args.query ?? {} ) };
				if ( apiNamespace ) {
					queryParams.apiNamespace = apiNamespace;
				}

				const method = args.method as 'GET' | 'POST' | 'PUT' | 'DELETE';
				const hasBody = method === 'POST' || method === 'PUT';
				if ( ! hasBody && ( args.bodyFile || args.bodyFiles ) ) {
					throw new Error( 'bodyFile and bodyFiles can only be used with POST or PUT requests.' );
				}
				const body = hasBody
					? await resolveRequestBody( host, args.body, args.bodyFile, args.bodyFiles )
					: undefined;
				const sitePath = normalizePath( fullPath );
				// The client sends to the REST API (v1.1) when the namespace it reads is empty or
				// `rest/v1.x`, whichever way the request spells it, and to that namespace otherwise.
				const sentNamespace = String( queryParams.apiNamespace ?? '' );
				const change = findLiveChange(
					effectiveMethod( method, fullPath, args.query, body ),
					sitePath,
					sentParams( fullPath, args.query, body ),
					! sentNamespace || sentNamespace.startsWith( 'rest/' )
				);
				if ( change ) {
					// The site the path addresses, which an absolute path names itself.
					const site = sitePath.match( /^\/sites\/([^/]+)/ )?.[ 1 ];
					const notRun = await askApproval(
						describeLiveChange( change, site && ( await findSiteName( host, site ) ) )
					);
					if ( notRun ) {
						return notRun;
					}
				}
				const result: ApiResponse = await host.wpcom.request( method, fullPath, queryParams, body );

				const compacted = stripOversizedFields( result );
				return textResult( JSON.stringify( compacted ) );
			} catch ( error ) {
				throw new Error(
					`WP.com API request failed (${ args.method } ${ args.path }): ${ getErrorMessage(
						error
					) }`
				);
			}
		},
		{
			promptSnippet:
				'Manage a WordPress.com site through WordPress REST API and WordPress.com REST API endpoints, passing its ID as siteId.',
			annotations: REMOTE_OVERWRITE,
			approvalNote: {
				asked:
					'Deletes, plugin installs, activations, deactivations, and removals, and theme switches ask the user for approval when they run, so never ask them to confirm first.',
				unasked:
					'Always confirm destructive operations with the user, including deleting posts or deactivating plugins, before sending them.',
			},
		}
	);
}
