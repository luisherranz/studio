import { withRemoteEnvironment } from '@studio/common/lib/sync/remote-environment';
import { getProvider, getProviderSites, parseRemoteSite } from '@studio/providers';
import { __, sprintf } from '@wordpress/i18n';
import { Type } from 'typebox';
import { defineTool, REMOTE_OVERWRITE } from './define-tool';
import { findRemoteTarget, formatRemoteTarget, getProviderLabel } from './remote-target';
import { textResult } from './utils';

export const pullSiteTool = defineTool(
	'site_pull',
	'Pulls a remote site to a local WordPress site: a WordPress.com site, which requires the user to be signed in to WordPress.com, or a WordPress site on a server Studio reaches over SSH. ' +
		'Copies the remote site into the local one, which can take several minutes ' +
		'depending on site size. ' +
		'Make sure a local site exists first (create one with site_create if needed); a running local site is stopped during the pull and restarted afterward. ' +
		'It overwrites the local site.',
	{
		nameOrPath: Type.String( { description: 'The local site name or file system path' } ),
		remoteSite: Type.String( {
			description:
				'The remote site to pull from: the `remoteSite` of an entry from site_connected_remote_sites, a WordPress.com site URL or numeric site ID, or `ssh:<user@host:/path/to/wordpress>` for a site on a server the user named',
		} ),
		options: Type.Optional(
			Type.String( {
				description:
					'Comma-separated sync options: all, sqls, uploads, plugins, themes, contents. Defaults to "all".',
			} )
		),
	},
	async ( args, context ) => {
		try {
			const { provider, identifier } = parseRemoteSite( args.remoteSite );
			if ( ! getProviderSites( provider ).pull ) {
				throw new Error(
					`${ getProvider( provider ).label } sites can only be published to, not pulled.`
				);
			}
			const site = await context.host.sites.resolve( args.nameOrPath );
			const target = await findRemoteTarget( context.host, site, args.remoteSite );
			const providerLabel = getProviderLabel( target );
			const notRun = await context.askApproval( {
				/* translators: 1: remote site name, with its environment when it has one, 2: local site name */
				title: sprintf( __( 'Pull %1$s into “%2$s”?' ), formatRemoteTarget( target ), site.name ),
				consequences: [
					/* translators: %s: local site name */
					sprintf( __( 'This will overwrite “%s” with the remote site’s content.' ), site.name ),
					__( 'Changes made only on your computer will be lost.' ),
				],
				canAlwaysAllow: true,
				/* translators: %s: provider name, such as WordPress.com */
				approvedLabel: sprintf( __( 'Pull from %s approved' ), providerLabel ),
				/* translators: %s: provider name, such as WordPress.com */
				deniedLabel: sprintf( __( 'Pull from %s denied' ), providerLabel ),
			} );
			if ( notRun ) {
				return notRun;
			}
			const remoteSite = await context.host.sync.pull(
				site,
				args.options ?? 'all',
				identifier,
				context.onProgress
			);
			return textResult(
				remoteSite
					? withRemoteEnvironment(
							`Pulled ${ remoteSite.name } (${ remoteSite.url }) into "${ site.name }".`,
							remoteSite
					  )
					: 'Pull cancelled.'
			);
		} catch ( error ) {
			throw new Error(
				`Failed to pull site: ${ error instanceof Error ? error.message : String( error ) }`
			);
		}
	},
	{
		promptSnippet:
			'Pull a WordPress.com site to a local site. Requires authentication. Specify the remote site URL or ID and sync options.',
		annotations: REMOTE_OVERWRITE,
		approvalNote: {
			asked: 'The user approves the pull when it runs, so never ask them to confirm it first.',
			unasked: 'Never call it without explicit user confirmation.',
		},
	}
);
