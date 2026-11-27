import { mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindTool, type ApprovalGate } from '@studio/agent/node/tools/define-tool';
import { createWpcomRequestTool } from '@studio/agent/node/tools/wpcom-request';
import { createFakeHost } from './fake-host';
import type { StudioAgentHost } from '@studio/agent/node/host';
import type { ApprovalRequest } from '@studio/agent/protocol/approvals';

describe( 'wpcom_request', () => {
	let payloadsDir: string;
	let host: StudioAgentHost;
	let wpcomRequest: ReturnType<
		typeof bindTool< ReturnType< typeof createWpcomRequestTool >[ 'parameters' ][ 'properties' ] >
	>;

	beforeEach( async () => {
		payloadsDir = await mkdtemp( path.join( os.tmpdir(), 'studio-wpcom-request-' ) );
		const fakeHost = createFakeHost();
		host = { ...fakeHost, wpcom: { ...fakeHost.wpcom, payloadsDirectory: payloadsDir } };
		vi.mocked( host.wpcom.request ).mockResolvedValue( { ok: true } );
		wpcomRequest = bindTool( createWpcomRequestTool( payloadsDir ), host );
	} );

	afterEach( async () => {
		await rm( payloadsDir, { recursive: true, force: true } );
	} );

	it( 'uses staged files, by relative or absolute path, for string fields and full JSON request bodies', async () => {
		await writeFile( path.join( payloadsDir, 'home.html' ), '<!-- wp:paragraph --><p>Hello</p>' );
		const bodyPath = path.join( payloadsDir, 'global-styles.json' );
		const globalStylesBody = {
			styles: {
				color: {
					background: '#111111',
				},
			},
		};
		await writeFile( bodyPath, JSON.stringify( globalStylesBody ) );

		const result = await wpcomRequest.rawHandler( {
			siteId: 123,
			method: 'POST',
			path: '/pages/4',
			body: { status: 'publish' },
			bodyFiles: { content: 'home.html' },
		} );

		expect( host.wpcom.request ).toHaveBeenCalledWith(
			'POST',
			'/sites/123/pages/4',
			{ apiNamespace: 'wp/v2' },
			{
				status: 'publish',
				content: '<!-- wp:paragraph --><p>Hello</p>',
			}
		);
		expect( result.content[ 0 ] ).toEqual( { type: 'text', text: '{"ok":true}' } );

		vi.mocked( host.wpcom.request ).mockClear();
		await wpcomRequest.rawHandler( {
			siteId: 123,
			method: 'POST',
			path: '/global-styles/7',
			bodyFile: bodyPath,
		} );

		expect( host.wpcom.request ).toHaveBeenCalledWith(
			'POST',
			'/sites/123/global-styles/7',
			{ apiNamespace: 'wp/v2' },
			globalStylesBody
		);
	} );

	it( "keeps the site plan's active features and drops the catalogue of other plans' features", async () => {
		vi.mocked( host.wpcom.request ).mockResolvedValue( {
			ID: 123,
			plan: {
				product_slug: 'free_plan',
				product_name_short: 'Free',
				is_free: true,
				features: {
					active: [ 'free-blog', 'stats-basic' ],
					available: { 'custom-design': [ 'value_bundle', 'business-bundle' ] },
				},
			},
		} );

		const result = await wpcomRequest.rawHandler( {
			siteId: 123,
			method: 'GET',
			path: '/',
			apiNamespace: '',
		} );

		const site = JSON.parse( ( result.content[ 0 ] as { text: string } ).text );
		expect( site.plan.features ).toEqual( { active: [ 'free-blog', 'stats-basic' ] } );
		expect( site.plan.product_slug ).toBe( 'free_plan' );
	} );

	describe( 'approval', () => {
		const declined = { content: [ { type: 'text' as const, text: 'Not run: declined.' } ] };
		let asked: ApprovalRequest[];
		const send = ( args: Record< string, unknown > ) => {
			const gate: ApprovalGate = async ( request ) => {
				asked.push( request );
				return declined;
			};
			return bindTool( createWpcomRequestTool( payloadsDir ), host, gate ).execute( 'call-1', {
				siteId: 123,
				...args,
			} as never );
		};

		beforeEach( () => {
			asked = [];
		} );

		it.each( [
			[ 'any DELETE', { method: 'DELETE', path: '/posts/12' } ],
			[
				'a plugin install (v1.1)',
				{ method: 'POST', path: '/plugins/jetpack/install', apiNamespace: '' },
			],
			[
				'a plugin install by absolute path',
				{ method: 'POST', path: '!/sites/123/plugins/jetpack/install', apiNamespace: '' },
			],
			[
				'a plugin install (wp/v2)',
				{ method: 'POST', path: '/plugins', body: { slug: 'jetpack' } },
			],
			[
				'a plugin deactivation (v1.1)',
				{ method: 'POST', path: '/plugins/akismet', body: { active: false }, apiNamespace: '' },
			],
			[
				'a plugin deactivation (wp/v2)',
				{ method: 'PUT', path: '/plugins/akismet/akismet', body: { status: 'inactive' } },
			],
			[
				'a plugin removal (v1.1)',
				{ method: 'POST', path: '/plugins/akismet/delete', apiNamespace: '' },
			],
			[ 'a post deletion (v1.1)', { method: 'POST', path: '/posts/12/delete', apiNamespace: '' } ],
			[ 'a media deletion (v1.1)', { method: 'POST', path: '/media/7/delete', apiNamespace: '' } ],
			[
				'a theme deletion (v1.1)',
				{ method: 'POST', path: '/themes/twentytwenty/delete', apiNamespace: '' },
			],
			[
				'a deletion sent as `_method`',
				{ method: 'POST', path: '/posts/12', query: { _method: 'DELETE' } },
			],
			[
				'a plugin deactivation in the query (wp/v2)',
				{ method: 'POST', path: '/plugins/akismet/akismet', query: { status: 'inactive' } },
			],
			[
				'a plugin deactivation in the path’s query (wp/v2)',
				{ method: 'POST', path: '/plugins/akismet/akismet?status=inactive' },
			],
			[
				'a plugin deactivation sent as `_method=PATCH` (wp/v2)',
				{
					method: 'POST',
					path: '/plugins/akismet/akismet',
					query: { _method: 'PATCH' },
					body: { status: 'inactive' },
				},
			],
			[
				'a theme switch',
				{
					method: 'POST',
					path: '/themes/mine/',
					body: { theme: 'twentytwentyfive' },
					apiNamespace: '',
				},
			],
		] )( 'asks before %s, and never sends it unapproved', async ( _kind, args ) => {
			expect( await send( args ) ).toEqual( { content: declined.content } );
			expect( asked ).toHaveLength( 1 );
			expect( host.wpcom.request ).not.toHaveBeenCalledWith(
				args.method,
				expect.anything(),
				expect.anything(),
				expect.anything()
			);
		} );

		it( 'reads a plugin activation from a body file', async () => {
			const bodyPath = path.join( payloadsDir, 'activate.json' );
			await writeFile( bodyPath, JSON.stringify( { active: true } ) );

			await send( {
				method: 'POST',
				path: '/plugins/akismet',
				bodyFile: bodyPath,
				apiNamespace: '',
			} );

			expect( asked.map( ( request ) => request.title ) ).toEqual( [
				'Activate the plugin “akismet” on “123”?',
			] );
		} );

		it.each( [
			[ 'a read', { method: 'GET', path: '/posts' } ],
			[ 'a content edit', { method: 'POST', path: '/posts/12', body: { content: 'Hello' } } ],
			[
				'a Global Styles edit',
				{ method: 'POST', path: '/global-styles/7', body: { styles: {} } },
			],
			[ 'a settings change', { method: 'POST', path: '/settings', body: { title: 'Shop' } } ],
			[
				'a plugin auto-update toggle',
				{ method: 'POST', path: '/plugins/akismet', body: { autoupdate: true }, apiNamespace: '' },
			],
		] )( 'sends %s without asking', async ( _kind, args ) => {
			await send( args );

			expect( asked ).toHaveLength( 0 );
			expect( host.wpcom.request ).toHaveBeenCalledTimes( 1 );
		} );

		it.each( [
			[
				'a `_method` in the body, which WordPress ignores',
				{ method: 'POST', path: '/posts/12', body: { _method: 'GET', content: 'Hi' } },
			],
			[
				'two different `_method`s',
				{ method: 'POST', path: '/posts/12?_method=DELETE', query: { _method: 'GET' } },
			],
			[
				'an unknown `_method`',
				{ method: 'POST', path: '/posts/12', query: { _method: 'PURGE' } },
			],
		] )( 'refuses %s, sending nothing', async ( _kind, args ) => {
			await expect( send( args ) ).rejects.toThrow( /_method/ );
			expect( host.wpcom.request ).not.toHaveBeenCalled();
		} );

		it( 'names what a request deletes or changes, on the site its path addresses', async () => {
			vi.mocked( host.wpcom.request ).mockImplementation( async ( _method, requestPath ) =>
				requestPath === '/sites/456' ? { name: 'Other Site' } : {}
			);

			for ( const args of [
				{ method: 'DELETE', path: '/posts/12' },
				{ method: 'POST', path: '/media/7/delete', apiNamespace: '' },
				{ method: 'POST', path: '/plugins/akismet%2Fakismet/delete', apiNamespace: '' },
				{ method: 'DELETE', path: '/plugins/akismet/akismet' },
				{ method: 'POST', path: '/plugins/akismet', body: { active: 'false' }, apiNamespace: '' },
				{ method: 'POST', path: '!/sites/456/plugins/jetpack/install', apiNamespace: '' },
				{ method: 'POST', path: '!/sites/123/delete', apiNamespace: '' },
				{ method: 'DELETE', path: '!/me/connections/5', apiNamespace: '' },
				{ method: 'DELETE', path: '/posts/12/revisions/34' },
			] ) {
				await send( args );
			}

			expect( asked.map( ( request ) => request.title ) ).toEqual( [
				'Delete post ID 12 from “123”?',
				'Delete media item ID 7 from “123”?',
				'Delete the plugin “akismet” from “123”?',
				'Delete the plugin “akismet” from “123”?',
				'Deactivate the plugin “akismet” on “123”?',
				'Install the plugin “jetpack” on “Other Site”?',
				'Delete the WordPress.com site “123”?',
				'Delete from your WordPress.com account?',
				'Delete content from “123”?',
			] );
			expect( asked.filter( ( request ) => ! request.canAlwaysAllow ) ).toEqual( [
				expect.objectContaining( { title: 'Delete the WordPress.com site “123”?' } ),
			] );
		} );

		it( 'names a plugin change by the field the API it reaches reads, and never sends it unapproved', async () => {
			for ( const args of [
				{
					method: 'POST',
					path: '/plugins/akismet/akismet',
					body: { active: true, status: 'inactive' },
				},
				{
					method: 'POST',
					path: '/plugins/akismet',
					body: { active: false, status: 'active' },
					apiNamespace: '',
				},
				// The same v1.1 request, with its namespace spelled out or set in the query.
				{
					method: 'POST',
					path: '/plugins/akismet',
					body: { active: false },
					apiNamespace: 'rest/v1.1',
				},
				{
					method: 'POST',
					path: '/plugins/akismet',
					body: { active: false },
					apiNamespace: '',
					query: { apiNamespace: 'rest/v1.1' },
				},
				// A `wp/v2` request whose namespace is set in the query.
				{
					method: 'POST',
					path: '/plugins/akismet/akismet',
					body: { status: 'inactive' },
					apiNamespace: '',
					query: { apiNamespace: 'wp/v2' },
				},
			] ) {
				await send( args );
			}

			expect( asked.map( ( request ) => request.title ) ).toEqual(
				Array( 5 ).fill( 'Deactivate the plugin “akismet” on “123”?' )
			);
			expect( host.wpcom.request ).not.toHaveBeenCalledWith(
				'POST',
				expect.anything(),
				expect.anything(),
				expect.anything()
			);
		} );

		it( 'names the live site, looking it up on WordPress.com when Studio has no record of it', async () => {
			vi.mocked( host.wpcom.request ).mockResolvedValueOnce( { name: 'My Live Site' } );

			await send( {
				method: 'POST',
				path: '/themes/mine',
				body: { theme: 'twentytwentyfive' },
				apiNamespace: '',
			} );

			expect( host.wpcom.request ).toHaveBeenCalledWith( 'GET', '/sites/123', { fields: 'name' } );
			expect( asked[ 0 ] ).toMatchObject( {
				title: 'Switch “My Live Site” to the theme “twentytwentyfive”?',
				consequences: [ 'Every visitor will see the live site’s new design right away.' ],
				canAlwaysAllow: true,
				deniedLabel: 'Live site change denied',
			} );
		} );
	} );
} );
