import { __, _n, sprintf } from '@wordpress/i18n';
import { Type } from 'typebox';
import { defineTool, REMOTE_OVERWRITE, type ApprovalAsk } from './define-tool';
import { getUnsupportedWpCliPostContentMessage } from './wp-cli-post-content';
import type { HostSite, StudioAgentHost } from '@studio/agent/node/host';

// Split a shell-ish command into args, respecting quotes. Quotes are only
// recognized at arg start or right after `=` so values like `Ember & Oak`
// in `--post_title="Ember & Oak"` come through whole.
function splitBasicCommandArgs( command: string ): string[] {
	const args: string[] = [];
	let current = '';
	let inQuote: string | null = null;

	for ( let i = 0; i < command.length; i++ ) {
		const char = command[ i ];

		if ( inQuote ) {
			if ( char === inQuote ) {
				inQuote = null;
			} else {
				current += char;
			}
		} else if (
			( char === '"' || char === "'" ) &&
			( current === '' || current.endsWith( '=' ) )
		) {
			inQuote = char;
		} else if ( /\s/.test( char ) ) {
			if ( current ) {
				args.push( current );
				current = '';
			}
		} else {
			current += char;
		}
	}

	if ( current ) {
		args.push( current );
	}

	return args;
}

function stripMatchingOuterQuotes( value: string ): string {
	if ( value.length < 2 ) {
		return value;
	}

	const firstChar = value[ 0 ];
	const lastChar = value[ value.length - 1 ];
	if ( ( firstChar === '"' || firstChar === "'" ) && firstChar === lastChar ) {
		return value.slice( 1, -1 );
	}

	return value;
}

// The value of a quoted argument starting at `text[ 0 ]`, read as a shell
// would: single quotes are literal, and inside double quotes a backslash
// escapes `"`, `\\`, `$` and backticks. `end` is the closing quote's index.
function readQuoted( text: string ): { value: string; end: number } | null {
	const quote = text[ 0 ];
	let value = '';
	for ( let i = 1; i < text.length; i++ ) {
		const char = text[ i ];
		if ( char === quote ) {
			return { value, end: i };
		}
		if ( quote === '"' && char === '\\' && /["\\$`]/.test( text[ i + 1 ] ?? '' ) ) {
			value += text[ ++i ];
		} else {
			value += char;
		}
	}
	return null;
}

// Quoted post_content needs trailing flags split out (e.g. `--porcelain`
// after the closing quote); unquoted block markup is treated as a single
// literal arg through end-of-command. A quote can also wrap the whole
// argument (`'--post_content=...'`).
function splitPostContentCommandArgs( command: string, postContentIndex: number ): string[] {
	const postContentMarker = '--post_content=';
	let prefix = command.slice( 0, postContentIndex ).trimEnd();
	let postContentTail = command.slice( postContentIndex + postContentMarker.length ).trim();
	const wrappingQuote = prefix.slice( -1 );
	if (
		( wrappingQuote === '"' || wrappingQuote === "'" ) &&
		/(^|\s)$/.test( prefix.slice( 0, -1 ) )
	) {
		prefix = prefix.slice( 0, -1 );
		postContentTail = wrappingQuote + postContentTail;
	}
	const prefixArgs = splitBasicCommandArgs( prefix.trim() );

	if ( ! postContentTail ) {
		return [ ...prefixArgs, postContentMarker ];
	}

	const quote = postContentTail[ 0 ];
	if ( quote === '"' || quote === "'" ) {
		const quoted = readQuoted( postContentTail );
		if ( quoted ) {
			const suffix = postContentTail.slice( quoted.end + 1 ).trim();
			return [
				...prefixArgs,
				`${ postContentMarker }${ quoted.value }`,
				...splitBasicCommandArgs( suffix ),
			];
		}
	}

	// No closing quote — large block content is commonly emitted without shell
	// quoting; treat everything after the marker as a single literal argument.
	return [
		...prefixArgs,
		`${ postContentMarker }${ stripMatchingOuterQuotes( postContentTail ) }`,
	];
}

export function splitCommandArgs( command: string ): string[] {
	const postContentMarker = '--post_content=';
	const postContentIndex = command.indexOf( postContentMarker );

	if ( postContentIndex !== -1 ) {
		return splitPostContentCommandArgs( command, postContentIndex );
	}

	return splitBasicCommandArgs( command );
}

// LLMs sometimes emit en/em dashes (`‐porcelain`, `–color`); WP-CLI silently
// ignores them, so reject up-front and let the agent retry with ASCII hyphens.
function getUnsupportedWpCliOptionMessage( args: string[] ): string | null {
	const unsupportedOption = args.find( ( arg ) => /^[‐-―]\S+/.test( arg ) );
	if ( ! unsupportedOption ) {
		return null;
	}
	return `Unsupported WP-CLI option "${ unsupportedOption }": use ASCII hyphens, for example "--porcelain", not a typographic dash.`;
}

// WP-CLI's object commands, nested ones included, whose `list` and `get` subcommands only read.
const READ_GROUPS = new Set( [
	'cache',
	'cap',
	'cli alias',
	'comment',
	'comment meta',
	'config',
	'cron event',
	'cron schedule',
	'embed handler',
	'embed provider',
	'jetpack module',
	'language core',
	'language plugin',
	'language theme',
	'media',
	'menu',
	'menu item',
	'menu location',
	'network meta',
	'option',
	'package',
	'plugin',
	'post',
	'post meta',
	'post term',
	'post-type',
	'rewrite',
	'role',
	'sidebar',
	'site',
	'site meta',
	'site option',
	'studio block-type',
	'super-admin',
	'taxonomy',
	'term',
	'term meta',
	'theme',
	'theme mod',
	'transient',
	'user',
	'user application-password',
	'user meta',
	'user session',
	'user signup',
	'user term',
	'widget',
] );

// The commands the agent's skills build sites with.
const BUILDING_COMMANDS = new Set( [
	'plugin install',
	'theme install',
	'plugin activate',
	'jetpack module activate',
	'theme activate',
	'option update',
	'post create',
	'post update',
	'post meta update',
	'media import',
	'term create',
	'term update',
	'wc product create',
	'wc product update',
	'wc product_cat create',
] );

const isFlag = ( arg: string, name: string ) =>
	arg === `--${ name }` || arg.startsWith( `--${ name }=` );

// The value WP-CLI takes for an option: the last one given, when a command repeats it.
const optionValue = ( args: string[], name: string ) =>
	args
		.filter( ( arg ) => arg.startsWith( `--${ name }=` ) )
		.pop()
		?.slice( `--${ name }=`.length );

// WP-CLI's global flags that run PHP the agent supplies, whatever the command.
const runsSuppliedPhp = ( args: string[] ) =>
	args.some( ( arg ) => isFlag( arg, 'exec' ) || isFlag( arg, 'require' ) );

/**
 * Whether a command runs without the user's approval: it reads or builds. Anything else asks,
 * commands Studio doesn't recognize included, and so does any command that runs PHP the agent
 * supplies. `post delete` without `--force` is judged by the posts it targets (`trashedPostIds`).
 */
function isRoutineCommand( args: string[] ): boolean {
	if ( runsSuppliedPhp( args ) ) {
		return false;
	}
	const words = args.filter( ( arg ) => ! arg.startsWith( '-' ) );
	const command = ( depth: number ) => words.slice( 0, depth ).join( ' ' );
	// `list` and `get` count only as the subcommand of a group, never as an argument.
	const reads = [ 1, 2 ].some(
		( depth ) =>
			( words[ depth ] === 'list' || words[ depth ] === 'get' ) &&
			( READ_GROUPS.has( command( depth ) ) || ( depth === 2 && words[ 0 ] === 'wc' ) )
	);
	if ( reads || BUILDING_COMMANDS.has( command( 2 ) ) || BUILDING_COMMANDS.has( command( 3 ) ) ) {
		return true;
	}
	if ( command( 2 ) === 'option delete' ) {
		const options = words.slice( 2 );
		return options.length > 0 && options.every( ( option ) => option.startsWith( '_transient_' ) );
	}
	return false;
}

// The IDs a `post delete` without `--force` targets: such a delete moves posts and pages to the
// trash, unless they are already in it or the site keeps no trash.
function trashedPostIds( args: string[] ): string[] | undefined {
	const words = args.filter( ( arg ) => ! arg.startsWith( '-' ) );
	return words[ 0 ] === 'post' &&
		words[ 1 ] === 'delete' &&
		! runsSuppliedPhp( args ) &&
		! args.some( ( arg ) => isFlag( arg, 'force' ) )
		? words.slice( 2 )
		: undefined;
}

/**
 * The posts among `ids`, decimal post IDs, that `post delete` without `--force` deletes for good
 * instead of moving them to the trash, as `wp_delete_post` decides: posts and pages already in the
 * trash, and every one when the site keeps no trash (`EMPTY_TRASH_DAYS` is 0). Other post types
 * are left alone. Null when Studio can't tell.
 *
 * `options` are the command's, so the lookup reads the WordPress the command changes: WP-CLI's
 * global options, such as `--url`, which picks a site of a multisite network. An option `eval`
 * doesn't take fails the lookup, so the command asks.
 */
async function findPermanentDeletes(
	host: StudioAgentHost,
	site: HostSite,
	ids: string[],
	options: string[]
): Promise< string[] | null > {
	const php = `echo wp_json_encode( array_values( array_filter( [ ${ ids.join(
		', '
	) } ], function ( $id ) { $post = get_post( $id ); return $post && in_array( $post->post_type, [ 'post', 'page' ], true ) && ( 'trash' === $post->post_status || ! EMPTY_TRASH_DAYS ); } ) ) );`;
	try {
		const { exitCode, stdout } = await host.sites.wpCli( site, [ 'eval', php, ...options ] );
		const permanent: unknown =
			exitCode === 0 ? JSON.parse( stdout.trim().split( '\n' ).pop() ?? '' ) : null;
		return Array.isArray( permanent ) ? permanent.map( String ) : null;
	} catch {
		return null;
	}
}

/**
 * Added to a `post delete` that runs without a request, so it can only move posts to the trash: a
 * post trashed since the lookup, by another call or another person, fails to delete and stays in
 * the trash. WordPress reaches `pre_delete_post` only past `wp_delete_post`'s trash branch, and
 * `--exec` runs before WordPress loads, hence WP-CLI's own hook function.
 */
const KEEP_TRASHED_POSTS =
	'--exec=WP_CLI::add_wp_hook( "pre_delete_post", function () { return false; } );';

/**
 * The address of the site of a multisite network that a command's `--url` picks, without its scheme
 * or trailing slash: a request names it for what that site owns, such as its posts, to tell it from
 * the network's other sites.
 */
function networkSiteAddress( args: string[] ): string | undefined {
	const url = optionValue( args, 'url' );
	return url ? url.replace( /^https?:\/\//, '' ).replace( /\/+$/, '' ) : undefined;
}

/**
 * The approval request of a `post delete` without `--force` (`args`, its IDs, and `options`), or
 * none when it moves every post it targets to the trash. WordPress reads each ID as a decimal number
 * (`010` is post 10), and a post the command names twice is deleted for good the second time.
 */
async function postDeletionRequest(
	host: StudioAgentHost,
	site: HostSite,
	args: string[],
	options: string[]
): Promise< ApprovalAsk | undefined > {
	const ids = args.every( ( id ) => /^\d+$/.test( id ) )
		? args.map( ( id ) => String( Number( id ) ) )
		: [];
	const targets = [ ...new Set( ids ) ];
	const siteName = networkSiteAddress( options ) ?? site.name;
	const found = targets.length ? await findPermanentDeletes( host, site, targets, options ) : null;
	if ( ! found ) {
		return describePostDeletion( targets.length ? targets : args, siteName, null );
	}
	const permanent = targets.filter(
		( id ) => found.includes( id ) || ids.indexOf( id ) !== ids.lastIndexOf( id )
	);
	return permanent.length ? describePostDeletion( targets, siteName, permanent ) : undefined;
}

// The approval request of a `post delete` without `--force` that doesn't only move posts to the trash.
function describePostDeletion(
	ids: string[],
	siteName: string,
	permanent: string[] | null
): ApprovalAsk {
	const consequences = ! permanent
		? [
				_n(
					'Studio can’t tell whether the post will move to the trash or be permanently deleted.',
					'Studio can’t tell whether the posts will move to the trash or be permanently deleted.',
					ids.length
				),
		  ]
		: permanent.length === ids.length
		? [
				_n(
					'The post will be permanently deleted, not moved to the trash — this cannot be undone.',
					'The posts will be permanently deleted, not moved to the trash — this cannot be undone.',
					ids.length
				),
		  ]
		: [
				sprintf(
					/* translators: %s: comma-separated post IDs */
					_n(
						'Post ID %s will be permanently deleted, not moved to the trash — this cannot be undone.',
						'Post IDs %s will be permanently deleted, not moved to the trash — this cannot be undone.',
						permanent.length
					),
					permanent.join( ', ' )
				),
				__( 'The other posts will move to the trash.' ),
		  ];
	return {
		title: sprintf(
			/* translators: 1: comma-separated post IDs, 2: site name */
			_n( 'Delete post ID %1$s on “%2$s”?', 'Delete post IDs %1$s on “%2$s”?', ids.length ),
			ids.join( ', ' ),
			siteName
		),
		consequences,
		canAlwaysAllow: true,
		approvedLabel: __( 'WP-CLI command approved' ),
		deniedLabel: __( 'WP-CLI command denied' ),
	};
}

// The approval request of a command that isn't routine, in words rather than command syntax:
// what it deletes or changes when Studio recognizes it, otherwise that Studio can't tell.
function describeCommand( args: string[], site: HostSite ): ApprovalAsk {
	// When `--url` picks a site, as it does on a multisite network, a request names that site by its
	// address for what the site owns (posts, terms, options…), and the Studio site for what any other
	// site of the installation shares: plugin and theme files, the database, and network users.
	const address = networkSiteAddress( args );
	const siteName = site.name;
	const ownSiteName = address ?? site.name;
	const sharedFiles = address
		? [ __( 'Any other sites using this installation will lose them too.' ) ]
		: [];
	const words = args.filter( ( arg ) => ! arg.startsWith( '-' ) );
	const command = words.slice( 0, 2 ).join( ' ' );
	const names = words.slice( 2 );
	const has = ( flag: string ) => args.some( ( arg ) => isFlag( arg, flag ) );
	const quoted = ( values: string[] ) => values.map( ( value ) => `“${ value }”` ).join( ', ' );
	const ask = ( title: string, ...consequences: string[] ): ApprovalAsk => ( {
		title,
		consequences,
		canAlwaysAllow: true,
		approvedLabel: __( 'WP-CLI command approved' ),
		deniedLabel: __( 'WP-CLI command denied' ),
	} );
	if ( [ 'eval', 'eval-file', 'shell' ].includes( words[ 0 ] ) || runsSuppliedPhp( args ) ) {
		return ask(
			/* translators: %s: site name */
			sprintf( __( 'Run PHP code on “%s”?' ), siteName ),
			__( 'Studio can’t tell what this code will change on the site.' )
		);
	}
	if ( words[ 0 ] === 'search-replace' ) {
		return has( 'dry-run' )
			? ask(
					/* translators: %s: site name */
					sprintf( __( 'Count what a search and replace would change on “%s”?' ), siteName ),
					__( 'This will only report the matches; the database won’t change.' )
			  )
			: ask(
					/* translators: %s: site name */
					sprintf( __( 'Search and replace text in the database of “%s”?' ), siteName ),
					__( 'Every match in the site’s database will be rewritten — this cannot be undone.' )
			  );
	}
	const identified = names.length > 0;
	switch ( command ) {
		case 'post delete':
			if ( identified && names.every( ( id ) => /^\d+$/.test( id ) ) ) {
				return ask(
					sprintf(
						/* translators: 1: comma-separated post IDs, 2: site name */
						_n( 'Delete post ID %1$s on “%2$s”?', 'Delete post IDs %1$s on “%2$s”?', names.length ),
						names.join( ', ' ),
						ownSiteName
					),
					_n(
						'The post will be permanently deleted, skipping the trash — this cannot be undone.',
						'The posts will be permanently deleted, skipping the trash — this cannot be undone.',
						names.length
					)
				);
			}
			break;
		case 'db reset':
			return ask(
				/* translators: %s: site name */
				sprintf( __( 'Erase the database of “%s”?' ), siteName ),
				__(
					'All of the site’s content, users, and settings will be permanently deleted — this cannot be undone.'
				),
				...( address
					? [ __( 'Any other sites using this installation will be erased too.' ) ]
					: [] )
			);
		case 'site empty':
			return ask(
				/* translators: %s: site name */
				sprintf( __( 'Delete all the content of “%s”?' ), ownSiteName ),
				has( 'uploads' )
					? __(
							'All of its posts, pages, comments, terms, and uploaded files will be permanently deleted — this cannot be undone.'
					  )
					: __(
							'All of its posts, pages, comments, and terms will be permanently deleted — this cannot be undone.'
					  )
			);
		case 'plugin delete':
		case 'plugin uninstall': {
			// `plugin uninstall --skip-delete` runs the plugins' uninstall procedures, in the context of the
			// site `--url` picks, and keeps their files.
			const keepsFiles = command === 'plugin uninstall' && has( 'skip-delete' );
			const consequences = keepsFiles
				? [
						__(
							'Any data the plugins delete when they uninstall will be permanently deleted — this cannot be undone.'
						),
						__( 'The plugin files will stay.' ),
				  ]
				: [
						command === 'plugin uninstall'
							? __(
									'The plugin files will be removed, along with any data the plugins delete when they uninstall — this cannot be undone.'
							  )
							: __( 'The plugin files will be removed from the site.' ),
						...sharedFiles,
				  ];
			// `--all` leaves out the plugins `--exclude` lists, separated by commas.
			const excluded = ( optionValue( args, 'exclude' ) ?? '' ).split( ',' ).filter( Boolean );
			if ( has( 'all' ) && excluded.length ) {
				return ask(
					keepsFiles
						? sprintf(
								/* translators: 1: site name, 2: quoted plugin names */
								__( 'Uninstall every plugin on “%1$s” except %2$s?' ),
								ownSiteName,
								quoted( excluded )
						  )
						: sprintf(
								/* translators: 1: site name, 2: quoted plugin names */
								__( 'Delete every plugin on “%1$s” except %2$s?' ),
								siteName,
								quoted( excluded )
						  ),
					...consequences
				);
			}
			if ( has( 'all' ) ) {
				return ask(
					keepsFiles
						? /* translators: %s: site name */
						  sprintf( __( 'Uninstall every plugin on “%s”?' ), ownSiteName )
						: /* translators: %s: site name */
						  sprintf( __( 'Delete every plugin on “%s”?' ), siteName ),
					...consequences
				);
			}
			if ( identified ) {
				return ask(
					keepsFiles
						? sprintf(
								/* translators: 1: quoted plugin names, 2: site name */
								_n(
									'Uninstall the plugin %1$s on “%2$s”?',
									'Uninstall the plugins %1$s on “%2$s”?',
									names.length
								),
								quoted( names ),
								ownSiteName
						  )
						: sprintf(
								/* translators: 1: quoted plugin names, 2: site name */
								_n(
									'Delete the plugin %1$s from “%2$s”?',
									'Delete the plugins %1$s from “%2$s”?',
									names.length
								),
								quoted( names ),
								siteName
						  ),
					...consequences
				);
			}
			break;
		}
		case 'theme delete':
			// `--force` deletes the active theme and its parent too, which WP-CLI otherwise skips.
			if ( has( 'all' ) && has( 'force' ) ) {
				return ask(
					/* translators: %s: site name */
					sprintf( __( 'Delete every theme on “%s”, including the active one?' ), siteName ),
					__( 'The theme files will be removed from the site, including the active theme’s.' ),
					...sharedFiles
				);
			}
			if ( has( 'all' ) ) {
				return ask(
					/* translators: %s: site name */
					sprintf( __( 'Delete every inactive theme on “%s”?' ), siteName ),
					__( 'The theme files will be removed from the site.' ),
					...sharedFiles
				);
			}
			if ( identified ) {
				return ask(
					sprintf(
						/* translators: 1: quoted theme names, 2: site name */
						_n(
							'Delete the theme %1$s from “%2$s”?',
							'Delete the themes %1$s from “%2$s”?',
							names.length
						),
						quoted( names ),
						siteName
					),
					has( 'force' )
						? _n(
								'The theme files will be removed from the site, even if the site uses it now.',
								'The theme files will be removed from the site, even if the site uses one of them now.',
								names.length
						  )
						: __( 'The theme files will be removed from the site.' ),
					...sharedFiles
				);
			}
			break;
		case 'user delete':
			if ( identified ) {
				const reassign = optionValue( args, 'reassign' );
				return ask(
					sprintf(
						/* translators: 1: quoted user IDs, logins, or emails, 2: site name */
						_n(
							'Delete the user %1$s from “%2$s”?',
							'Delete the users %1$s from “%2$s”?',
							names.length
						),
						quoted( names ),
						has( 'network' ) ? siteName : ownSiteName
					),
					// Without `--network`, WordPress removes a network's user from the site only.
					has( 'network' )
						? _n(
								'The user will be permanently deleted — this cannot be undone.',
								'The users will be permanently deleted — this cannot be undone.',
								names.length
						  )
						: _n(
								'Their account will be permanently deleted, or, on a multisite network, removed from this site only.',
								'Their accounts will be permanently deleted, or, on a multisite network, removed from this site only.',
								names.length
						  ),
					reassign
						? /* translators: %s: a user ID */
						  sprintf( __( 'Their posts will go to user %s.' ), reassign )
						: __( 'Their posts will be deleted too.' )
				);
			}
			break;
		case 'term delete':
			// `term delete <taxonomy> <term>…`
			if ( names.length > 1 ) {
				const terms = names.slice( 1 );
				return ask(
					sprintf(
						/* translators: 1: quoted term IDs or slugs, 2: site name */
						_n(
							'Delete the term %1$s on “%2$s”?',
							'Delete the terms %1$s on “%2$s”?',
							terms.length
						),
						quoted( terms ),
						ownSiteName
					),
					_n(
						'The term will be permanently deleted and removed from its posts — this cannot be undone.',
						'The terms will be permanently deleted and removed from their posts — this cannot be undone.',
						terms.length
					)
				);
			}
			break;
		case 'comment delete':
			if ( identified ) {
				return ask(
					sprintf(
						/* translators: 1: comma-separated comment IDs, 2: site name */
						_n(
							'Delete comment ID %1$s on “%2$s”?',
							'Delete comment IDs %1$s on “%2$s”?',
							names.length
						),
						names.join( ', ' ),
						ownSiteName
					),
					has( 'force' )
						? _n(
								'The comment will be permanently deleted, skipping the trash — this cannot be undone.',
								'The comments will be permanently deleted, skipping the trash — this cannot be undone.',
								names.length
						  )
						: _n(
								'The comment will move to the trash, or be permanently deleted if it is already there.',
								'The comments will move to the trash, or be permanently deleted if they are already there.',
								names.length
						  )
				);
			}
			break;
		case 'menu delete':
			if ( identified ) {
				return ask(
					sprintf(
						/* translators: 1: quoted menu names, 2: site name */
						_n(
							'Delete the menu %1$s on “%2$s”?',
							'Delete the menus %1$s on “%2$s”?',
							names.length
						),
						quoted( names ),
						ownSiteName
					),
					_n(
						'The menu will be permanently deleted with its items — this cannot be undone.',
						'The menus will be permanently deleted with their items — this cannot be undone.',
						names.length
					)
				);
			}
			break;
		case 'option delete':
			if ( identified ) {
				return ask(
					sprintf(
						/* translators: 1: quoted option names, 2: site name */
						_n(
							'Delete the option %1$s on “%2$s”?',
							'Delete the options %1$s on “%2$s”?',
							names.length
						),
						quoted( names ),
						ownSiteName
					),
					_n(
						'The setting will be permanently deleted — this cannot be undone.',
						'The settings will be permanently deleted — this cannot be undone.',
						names.length
					)
				);
			}
			break;
	}
	return ask(
		/* translators: %s: site name */
		sprintf( __( 'Run a WP-CLI command on “%s”?' ), siteName ),
		__( 'Studio can’t tell what this command will change on the site.' )
	);
}

export const runWpCliTool = defineTool(
	'wp_cli',
	'Runs a WP-CLI command on a specific WordPress site. The site must be running (site_start if needed). ' +
		'Examples: "plugin install woocommerce --activate", "option get blogname", "user list". ' +
		'The command takes literal arguments, not shell syntax — never use shell substitution or shell syntax such as `$(cat file)`, backticks, pipes, redirection, or environment variables to provide post content. ' +
		'For large post content, write the validated markup to a scratch file inside the site directory and pass its path to `post create <file>` (or `post update <id> <file>`) — this avoids the OS command-length limit. For smaller content you may instead pass it inline with `--post_content=...` as the final argument. ' +
		'Studio sites use SQLite, not MySQL (the database file is `<site-path>/wp-content/database/.ht.sqlite`): `db query` and the other `db` subcommands do not work, so query WordPress data with object commands such as `post list`, `option get`, or `user list`. ' +
		'Users can browse the database themselves with phpMyAdmin from the site overview in the Studio app while the site is running, or with `sqlite3 <site-path>/wp-content/database/.ht.sqlite` (pre-installed on macOS).',
	{
		nameOrPath: Type.String( { description: 'The site name or file system path to the site' } ),
		command: Type.String( {
			description:
				'The WP-CLI command to run (without the "wp" prefix). Example: "plugin list --status=active"',
		} ),
	},
	async ( args, context ) => {
		try {
			const site = await context.host.sites.resolve( args.nameOrPath );

			const wpCliArgs = splitCommandArgs( args.command );
			const unsupportedOptionMessage = getUnsupportedWpCliOptionMessage( wpCliArgs );
			if ( unsupportedOptionMessage ) {
				throw new Error( unsupportedOptionMessage );
			}
			const unsupportedPostContentMessage = getUnsupportedWpCliPostContentMessage( wpCliArgs );
			if ( unsupportedPostContentMessage ) {
				throw new Error( unsupportedPostContentMessage );
			}

			const postIds = trashedPostIds( wpCliArgs );
			let request: ApprovalAsk | undefined;
			if ( postIds ) {
				request = await postDeletionRequest(
					context.host,
					site,
					postIds,
					wpCliArgs.filter( ( arg ) => arg.startsWith( '-' ) )
				);
			} else if ( ! isRoutineCommand( wpCliArgs ) ) {
				request = describeCommand( wpCliArgs, site );
			}
			const notRun = request && ( await context.askApproval( request ) );
			if ( notRun ) {
				return notRun;
			}

			const { exitCode, stdout, stderr } = await context.host.sites.wpCli(
				site,
				postIds && ! request ? [ ...wpCliArgs, KEEP_TRASHED_POSTS ] : wpCliArgs
			);

			let output = '';
			if ( stdout ) {
				output += stdout;
			}
			if ( stderr ) {
				output += ( output ? '\n' : '' ) + `stderr: ${ stderr }`;
			}
			if ( exitCode !== 0 ) {
				output += `\nExit code: ${ exitCode }`;
			}

			if ( exitCode !== 0 ) {
				throw new Error( output || `WP-CLI exited with code ${ exitCode }` );
			}
			return {
				content: [ { type: 'text' as const, text: output || 'Command completed with no output.' } ],
			};
		} catch ( error ) {
			throw new Error(
				`Failed to run WP-CLI command: ${
					error instanceof Error ? error.message : String( error )
				}`
			);
		}
	},
	{
		promptSnippet: 'Run WP-CLI commands on a running site',
		annotations: REMOTE_OVERWRITE,
		approvalNote: {
			asked:
				'Commands that only read, build the site, or move posts to the trash (`post delete` without `--force`) run at once. PHP code (`eval`, `eval-file`, `shell`, `--exec`, `--require`) always needs the user’s approval, even when it only reads or sets metadata, so for routine work use the command made for it, such as `post meta update` or `studio block-type list`, or check the rendered site instead. The user approves any other command when it runs, so never ask them to confirm it first.',
		},
	}
);
