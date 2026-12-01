import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getConfigPath } from '@studio/common/lib/config/store';
import { rememberRemoteSite } from '@studio/common/lib/remote-sites';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { studioToolDefinitions } from '@studio/agent/node/tools';
import { bindTool, type ApprovalGate } from '@studio/agent/node/tools/define-tool';
import { createFakeHost, fakeRemoteSite, fakeSite } from './fake-host';
import type { StudioAgentHost } from '@studio/agent/node/host';
import type { ApprovalRequest } from '@studio/agent/protocol/approvals';

const declined = { content: [ { type: 'text' as const, text: 'Not run: the user declined.' } ] };

let host: StudioAgentHost;
let configDir: string;
let asked: ApprovalRequest[];
// Declines every request, so a tool that asks never acts.
const gate: ApprovalGate = async ( request ) => {
	asked.push( request );
	return declined;
};

const run = ( name: string, args: Record< string, unknown > ) => {
	const definition = studioToolDefinitions( host ).find( ( tool ) => tool.name === name )!;
	return bindTool( definition, host, gate ).execute(
		'call-1',
		args as never,
		new AbortController().signal,
		() => {}
	);
};

beforeEach( () => {
	host = createFakeHost();
	asked = [];
	configDir = mkdtempSync( path.join( os.tmpdir(), 'studio-approval-requests-' ) );
	process.env.DEV_CONFIG_DIR = configDir;
	writeFileSync(
		getConfigPath(),
		JSON.stringify( {
			version: 1,
			providers: {
				configs: {
					wpcom: {
						token: 'token',
						expiresAt: Date.now() + 60_000,
						user: { id: 7, email: 'user@example.com', displayName: 'User' },
					},
				},
			},
			sites: [ { ...fakeSite, port: 8881 } ],
		} )
	);
} );

afterEach( () => {
	delete process.env.DEV_CONFIG_DIR;
	rmSync( configDir, { recursive: true, force: true } );
} );

describe( 'site tools', () => {
	it( 'asks before each destructive site action and does nothing when it is not approved', async () => {
		const calls: Array< [ string, Record< string, unknown >, () => unknown ] > = [
			[ 'site_delete', { nameOrPath: 'My Site' }, () => host.sites.delete ],
			[ 'preview_delete', { host: 'demo.wp.build' }, () => host.previews.delete ],
			[ 'site_push', { nameOrPath: 'My Site', remoteSite: 'wpcom:111' }, () => host.sync.push ],
			[ 'site_pull', { nameOrPath: 'My Site', remoteSite: 'wpcom:111' }, () => host.sync.pull ],
			[
				'site_import',
				{ nameOrPath: 'My Site', importFile: '/backups/site.zip' },
				() => host.sites.import,
			],
		];
		for ( const [ name, args, action ] of calls ) {
			expect( await run( name, args ) ).toEqual( { content: declined.content } );
			expect( action(), name ).not.toHaveBeenCalled();
		}
		expect( asked.map( ( request ) => [ request.toolName, request.canAlwaysAllow ] ) ).toEqual( [
			[ 'site_delete', false ],
			[ 'preview_delete', true ],
			[ 'site_push', true ],
			[ 'site_pull', true ],
			[ 'site_import', true ],
		] );
		expect( asked.every( ( request ) => request.toolCallId === 'call-1' ) ).toBe( true );
	} );

	it( 'keeps a deleted site’s files unless asked to trash them, and says so in the request', async () => {
		const approve: ApprovalGate = async ( request ) => {
			asked.push( request );
			return undefined;
		};
		const definition = studioToolDefinitions( host ).find(
			( tool ) => tool.name === 'site_delete'
		)!;
		const deleteSite = bindTool( definition, host, approve );

		await deleteSite.execute( 'call-1', { nameOrPath: 'My Site' } as never );
		await deleteSite.execute( 'call-2', { nameOrPath: 'My Site', deleteFiles: true } as never );

		expect( vi.mocked( host.sites.delete ).mock.calls.map( ( call ) => call[ 1 ] ) ).toEqual( [
			false,
			true,
		] );
		expect( asked.map( ( { title, consequences } ) => ( { title, consequences } ) ) ).toEqual( [
			{
				title: 'Delete site “My Site”?',
				consequences: [
					'This will remove the site from Studio. Its files will stay on your computer.',
				],
			},
			{
				title: 'Delete site “My Site”?',
				consequences: [ 'This will remove the site from Studio and move its files to the trash.' ],
			},
		] );
		expect( asked[ 0 ] ).toMatchObject( {
			approvedLabel: 'Site deletion approved',
			deniedLabel: 'Site deletion denied',
		} );
	} );

	it( 'counts the preview sites a site deletion takes with it', async () => {
		vi.mocked( host.previews.list ).mockResolvedValue( [ {}, {} ] as never );

		await run( 'site_delete', { nameOrPath: 'My Site' } );

		expect( asked[ 0 ].consequences ).toEqual( [
			'This will remove the site from Studio. Its files will stay on your computer.',
			'2 preview sites will be permanently deleted — this cannot be undone.',
		] );
	} );

	it( 'says what importing each kind of backup replaces', async () => {
		for ( const importFile of [
			'/backups/site.zip',
			'/backups/site.sql',
			'/backups/export.xml',
		] ) {
			await run( 'site_import', { nameOrPath: 'My Site', importFile } );
		}

		expect( asked.map( ( request ) => request.consequences ) ).toEqual( [
			[ 'This will replace the site’s files and database with the backup’s.' ],
			[ 'This will replace the site’s database with the backup’s.' ],
			[ 'This will add the posts, pages, and media in the export to the site.' ],
		] );
	} );

	it( 'names the remote site of a push or pull, its environment, and its provider', async () => {
		await rememberRemoteSite( 'wpcom', fakeSite.id, fakeRemoteSite );
		await rememberRemoteSite( 'wpcom', fakeSite.id, {
			...fakeRemoteSite,
			id: 222,
			name: 'My Staging Site',
			url: 'https://staging-myprod.wpcomstaging.com',
			isStaging: true,
		} );
		await rememberRemoteSite( 'wpcom', fakeSite.id, {
			...fakeRemoteSite,
			id: 333,
			name: 'My Pressable Site',
			url: 'https://dev-mysite.mystagingwebsite.com',
			isPressable: true,
			environmentType: 'development',
		} );
		await rememberRemoteSite( 'spacefast', fakeSite.id, {
			id: 'spc_1',
			name: 'My Space',
			url: 'https://my-space.space.fast/',
			slug: 'my-space',
			teamId: 'team_1',
			teamName: 'My Team',
		} );

		await run( 'site_push', { nameOrPath: 'My Site', remoteSite: 'wpcom:111' } );
		await run( 'site_pull', {
			nameOrPath: 'My Site',
			remoteSite: 'https://staging-myprod.wpcomstaging.com',
		} );
		await run( 'site_push', { nameOrPath: 'My Site', remoteSite: 'wpcom:333' } );
		await run( 'site_push', { nameOrPath: 'My Site', remoteSite: 'spacefast:spc_1' } );

		expect(
			asked.map( ( { title, consequences, deniedLabel } ) => ( {
				title,
				consequences,
				deniedLabel,
			} ) )
		).toEqual( [
			{
				title: 'Push “My Site” to “My Production Site” (production)?',
				consequences: [
					'This will overwrite “My Production Site” (production) with your local site.',
				],
				deniedLabel: 'Push to WordPress.com denied',
			},
			{
				title: 'Pull “My Staging Site” (staging) into “My Site”?',
				consequences: [
					'This will overwrite “My Site” with the remote site’s content.',
					'Changes made only on your computer will be lost.',
				],
				deniedLabel: 'Pull from WordPress.com denied',
			},
			{
				title: 'Push “My Site” to “My Pressable Site” (development)?',
				consequences: [
					'This will overwrite “My Pressable Site” (development) with your local site.',
				],
				deniedLabel: 'Push to WordPress.com denied',
			},
			{
				title: 'Push “My Site” to “My Space”?',
				consequences: [ 'This will replace what “My Space” shows with a copy of your local site.' ],
				deniedLabel: 'Push to Spacefast denied',
			},
		] );
	} );

	it( 'looks up a WordPress.com site Studio has no record of, naming no environment it can’t tell, and names it as given when that fails', async () => {
		vi.mocked( host.wpcom.request ).mockResolvedValueOnce( {
			name: 'Found Site',
			is_wpcom_staging_site: false,
		} );

		await run( 'site_push', { nameOrPath: 'My Site', remoteSite: '999' } );
		vi.mocked( host.wpcom.request ).mockResolvedValueOnce( { name: 'Unflagged Site' } );
		await run( 'site_push', { nameOrPath: 'My Site', remoteSite: '998' } );
		vi.mocked( host.wpcom.request ).mockRejectedValueOnce( new Error( 'Unknown blog' ) );
		await run( 'site_push', { nameOrPath: 'My Site', remoteSite: 'https://other.example.com' } );

		expect( asked.map( ( request ) => request.title ) ).toEqual( [
			'Push “My Site” to “Found Site” (production)?',
			'Push “My Site” to “Unflagged Site”?',
			'Push “My Site” to “https://other.example.com”?',
		] );
	} );
} );

describe( 'wp_cli', () => {
	it.each( [
		'post delete 1 --force',
		'db reset --yes',
		'search-replace Old New',
		"eval 'echo 1;'",
		'eval-file tmp/script.php',
		"post list --exec='echo 1;'",
		'option get blogname --require=tmp/script.php',
		'cron event run --due-now',
		'user delete bob get',
		'option delete blogname',
	] )( 'asks before running `%s`, and never runs it unapproved', async ( command ) => {
		const result = await run( 'wp_cli', { nameOrPath: 'My Site', command } );

		expect( result ).toEqual( { content: declined.content } );
		expect( asked ).toHaveLength( 1 );
		expect( host.sites.wpCli ).not.toHaveBeenCalled();
	} );

	it.each( [
		'post list --post_type=page',
		'post get 5 --field=post_content',
		'post meta get 5 _thumbnail_id',
		'option get blogname',
		'jetpack module list',
		'wc product list --user=admin',
		'studio block-type list --namespace=woocommerce',
		'plugin install woocommerce --activate',
		'plugin activate woocommerce',
		'theme install ollie --activate',
		'post update 5 tmp/page-home.html',
		'wc product create --name=Mug --user=admin',
		'wc product update 20 --menu_order=1 --user=admin',
		'option delete _transient__wc_activation_redirect',
	] )( 'runs `%s` without asking', async ( command ) => {
		await run( 'wp_cli', { nameOrPath: 'My Site', command } );

		expect( asked ).toHaveLength( 0 );
		expect( host.sites.wpCli ).toHaveBeenCalledTimes( 1 );
	} );

	it( 'moves posts to the trash without asking, and asks before deleting for good those it can’t trash', async () => {
		// What the site reports about the posts: none, post 6, or no answer to parse.
		const lookups = [ '[]', '[6]', '[6]', '[5,6]', '' ];
		vi.mocked( host.sites.wpCli ).mockImplementation( async ( _site, args ) => ( {
			exitCode: 0,
			stdout: args[ 0 ] === 'eval' ? lookups.shift()! : 'Success: Trashed post 5.',
			stderr: '',
		} ) );

		for ( const command of [
			'post delete 5',
			'post delete 6',
			'post delete 5 6',
			'post delete 5 6',
			'post delete 5',
		] ) {
			await run( 'wp_cli', { nameOrPath: 'My Site', command } );
		}

		const deletes = vi
			.mocked( host.sites.wpCli )
			.mock.calls.filter( ( [ , args ] ) => args[ 0 ] === 'post' );
		expect(
			deletes.map( ( [ , args ] ) => args.filter( ( arg ) => ! arg.startsWith( '-' ) ) )
		).toEqual( [ [ 'post', 'delete', '5' ] ] );
		expect( asked.map( ( { title, consequences } ) => [ title, ...consequences ] ) ).toEqual( [
			[
				'Delete post ID 6 on “My Site”?',
				'The post will be permanently deleted, not moved to the trash — this cannot be undone.',
			],
			[
				'Delete post IDs 5, 6 on “My Site”?',
				'Post ID 6 will be permanently deleted, not moved to the trash — this cannot be undone.',
				'The other posts will move to the trash.',
			],
			[
				'Delete post IDs 5, 6 on “My Site”?',
				'The posts will be permanently deleted, not moved to the trash — this cannot be undone.',
			],
			[
				'Delete post ID 5 on “My Site”?',
				'Studio can’t tell whether the post will move to the trash or be permanently deleted.',
			],
		] );
	} );

	describe( 'post delete without --force, on posts kept by a WP-CLI double', () => {
		type Posts = Record< number, 'publish' | 'trash' >;

		/**
		 * Stands in for WP-CLI on a multisite network whose sites hold `posts`, keyed by `--url`
		 * (`main` without it): the lookup reports the posts in the trash among those it names, and
		 * `post delete` trashes a published post and deletes a trashed one for good, as
		 * `wp_delete_post` does, unless a `pre_delete_post` hook passed with `--exec` refuses it.
		 * `afterLookup` runs once the lookup has answered.
		 */
		function fakeWpCli( sites: Record< string, Posts >, afterLookup = () => {} ) {
			vi.mocked( host.sites.wpCli ).mockImplementation( async ( _site, args ) => {
				const url = args.find( ( arg ) => arg.startsWith( '--url=' ) )?.slice( '--url='.length );
				const posts = sites[ url ?? 'main' ];
				if ( args[ 0 ] === 'eval' ) {
					const ids = args[ 1 ]
						.match( /\[([\d,\s]*)\]/ )![ 1 ]
						.split( ',' )
						.map( Number );
					const trashed = ids.filter( ( id ) => posts[ id ] === 'trash' );
					afterLookup();
					return { exitCode: 0, stdout: JSON.stringify( trashed ), stderr: '' };
				}
				const keepsTrashed = args.some(
					( arg ) => arg.startsWith( '--exec=' ) && arg.includes( 'pre_delete_post' )
				);
				const lines: string[] = [];
				for ( const id of args.slice( 2 ).filter( ( arg ) => ! arg.startsWith( '-' ) ) ) {
					const post = Number( id );
					if ( posts[ post ] === 'publish' ) {
						posts[ post ] = 'trash';
						lines.push( `Success: Trashed post ${ post }.` );
					} else if ( posts[ post ] === 'trash' && ! keepsTrashed ) {
						delete posts[ post ];
						lines.push( `Success: Deleted post ${ post }.` );
					} else {
						lines.push( `Warning: Failed deleting post ${ post }.` );
					}
				}
				const failed = lines.some( ( line ) => line.startsWith( 'Warning' ) );
				return { exitCode: failed ? 1 : 0, stdout: lines.join( '\n' ), stderr: '' };
			} );
		}

		const questions = () => asked.map( ( { title, consequences } ) => [ title, ...consequences ] );

		it( 'asks before deleting a post it names twice, which the second time deletes for good, and reads IDs as WordPress does', async () => {
			const posts: Posts = { 5: 'publish', 6: 'publish', 8: 'publish', 10: 'trash' };
			fakeWpCli( { main: posts } );

			await run( 'wp_cli', { nameOrPath: 'My Site', command: 'post delete 5 6 5' } );
			await run( 'wp_cli', { nameOrPath: 'My Site', command: 'post delete 08 8' } );
			await run( 'wp_cli', { nameOrPath: 'My Site', command: 'post delete 010' } );

			expect( posts ).toEqual( { 5: 'publish', 6: 'publish', 8: 'publish', 10: 'trash' } );
			expect( questions() ).toEqual( [
				[
					'Delete post IDs 5, 6 on “My Site”?',
					'Post ID 5 will be permanently deleted, not moved to the trash — this cannot be undone.',
					'The other posts will move to the trash.',
				],
				[
					'Delete post ID 8 on “My Site”?',
					'The post will be permanently deleted, not moved to the trash — this cannot be undone.',
				],
				[
					'Delete post ID 10 on “My Site”?',
					'The post will be permanently deleted, not moved to the trash — this cannot be undone.',
				],
			] );
		} );

		it( 'judges and names the multisite site the command addresses', async () => {
			const sites: Record< string, Posts > = {
				main: { 1: 'publish' },
				'http://localhost:8881/sub/': { 1: 'trash' },
			};
			fakeWpCli( sites );

			await run( 'wp_cli', {
				nameOrPath: 'My Site',
				command: 'post delete 1 --url=http://localhost:8881/sub/',
			} );

			expect( sites ).toEqual( {
				main: { 1: 'publish' },
				'http://localhost:8881/sub/': { 1: 'trash' },
			} );
			expect( questions() ).toEqual( [
				[
					'Delete post ID 1 on “localhost:8881/sub”?',
					'The post will be permanently deleted, not moved to the trash — this cannot be undone.',
				],
			] );
		} );

		it( 'never deletes for good a post trashed between its lookup and its run', async () => {
			const posts: Posts = { 5: 'publish' };
			// The agent's second call for the same post, in the same message, trashes it meanwhile.
			fakeWpCli( { main: posts }, () => ( posts[ 5 ] = 'trash' ) );

			await expect(
				run( 'wp_cli', { nameOrPath: 'My Site', command: 'post delete 5' } )
			).rejects.toThrow( 'Failed deleting post 5' );

			expect( asked ).toEqual( [] );
			expect( posts ).toEqual( { 5: 'trash' } );
		} );
	} );

	it( 'words requests as concrete questions, never as command syntax', async () => {
		for ( const command of [
			'post delete 2 --force',
			'db reset --yes',
			"eval 'echo 1;'",
			'search-replace old.test new.test --dry-run',
			'site empty --uploads --yes',
			'plugin delete akismet hello',
			'plugin uninstall akismet',
			'plugin delete --all --exclude=akismet,hello',
			// WP-CLI keeps the last `--exclude` only.
			'plugin delete --all --exclude=akismet --exclude=hello',
			'theme delete twentytwenty',
			'theme delete twentytwenty --force',
			'theme delete --all',
			'theme delete --all --force',
			'user delete bob --reassign=1',
			'user delete bob --network',
			'term delete category 3',
			'comment delete 4',
			'menu delete Main',
			'option delete blogname',
			'cron event run --due-now',
			'plugin delete akismet --url=http://localhost:8881/sub/',
			'db reset --yes --url=http://localhost:8881/sub/',
			'plugin uninstall akismet --skip-delete --url=http://localhost:8881/sub/',
			'plugin uninstall --all --exclude=akismet --skip-delete --url=http://localhost:8881/sub/',
			'option delete blogname --url=http://localhost:8881/sub/',
		] ) {
			await run( 'wp_cli', { nameOrPath: 'My Site', command } );
		}

		expect( asked.map( ( { title, consequences } ) => [ title, ...consequences ] ) ).toEqual( [
			[
				'Delete post ID 2 on “My Site”?',
				'The post will be permanently deleted, skipping the trash — this cannot be undone.',
			],
			[
				'Erase the database of “My Site”?',
				'All of the site’s content, users, and settings will be permanently deleted — this cannot be undone.',
			],
			[ 'Run PHP code on “My Site”?', 'Studio can’t tell what this code will change on the site.' ],
			[
				'Count what a search and replace would change on “My Site”?',
				'This will only report the matches; the database won’t change.',
			],
			[
				'Delete all the content of “My Site”?',
				'All of its posts, pages, comments, terms, and uploaded files will be permanently deleted — this cannot be undone.',
			],
			[
				'Delete the plugins “akismet”, “hello” from “My Site”?',
				'The plugin files will be removed from the site.',
			],
			[
				'Delete the plugin “akismet” from “My Site”?',
				'The plugin files will be removed, along with any data the plugins delete when they uninstall — this cannot be undone.',
			],
			[
				'Delete every plugin on “My Site” except “akismet”, “hello”?',
				'The plugin files will be removed from the site.',
			],
			[
				'Delete every plugin on “My Site” except “hello”?',
				'The plugin files will be removed from the site.',
			],
			[
				'Delete the theme “twentytwenty” from “My Site”?',
				'The theme files will be removed from the site.',
			],
			[
				'Delete the theme “twentytwenty” from “My Site”?',
				'The theme files will be removed from the site, even if the site uses it now.',
			],
			[
				'Delete every inactive theme on “My Site”?',
				'The theme files will be removed from the site.',
			],
			[
				'Delete every theme on “My Site”, including the active one?',
				'The theme files will be removed from the site, including the active theme’s.',
			],
			[
				'Delete the user “bob” from “My Site”?',
				'Their account will be permanently deleted, or, on a multisite network, removed from this site only.',
				'Their posts will go to user 1.',
			],
			[
				'Delete the user “bob” from “My Site”?',
				'The user will be permanently deleted — this cannot be undone.',
				'Their posts will be deleted too.',
			],
			[
				'Delete the term “3” on “My Site”?',
				'The term will be permanently deleted and removed from its posts — this cannot be undone.',
			],
			[
				'Delete comment ID 4 on “My Site”?',
				'The comment will move to the trash, or be permanently deleted if it is already there.',
			],
			[
				'Delete the menu “Main” on “My Site”?',
				'The menu will be permanently deleted with its items — this cannot be undone.',
			],
			[
				'Delete the option “blogname” on “My Site”?',
				'The setting will be permanently deleted — this cannot be undone.',
			],
			[
				'Run a WP-CLI command on “My Site”?',
				'Studio can’t tell what this command will change on the site.',
			],
			// With `--url`, what the installation's sites share is named by the Studio site…
			[
				'Delete the plugin “akismet” from “My Site”?',
				'The plugin files will be removed from the site.',
				'Any other sites using this installation will lose them too.',
			],
			[
				'Erase the database of “My Site”?',
				'All of the site’s content, users, and settings will be permanently deleted — this cannot be undone.',
				'Any other sites using this installation will be erased too.',
			],
			// …and what the site `--url` picks owns, or where an uninstall runs, by its address.
			[
				'Uninstall the plugin “akismet” on “localhost:8881/sub”?',
				'Any data the plugins delete when they uninstall will be permanently deleted — this cannot be undone.',
				'The plugin files will stay.',
			],
			[
				'Uninstall every plugin on “localhost:8881/sub” except “akismet”?',
				'Any data the plugins delete when they uninstall will be permanently deleted — this cannot be undone.',
				'The plugin files will stay.',
			],
			[
				'Delete the option “blogname” on “localhost:8881/sub”?',
				'The setting will be permanently deleted — this cannot be undone.',
			],
		] );
		expect( asked[ 0 ] ).toMatchObject( {
			canAlwaysAllow: true,
			deniedLabel: 'WP-CLI command denied',
		} );
	} );
} );
