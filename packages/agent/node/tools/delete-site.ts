import { __, _n, sprintf } from '@wordpress/i18n';
import { Type } from 'typebox';
import { defineTool, LOCAL_OVERWRITE } from './define-tool';
import { textResult } from './utils';

export const deleteSiteTool = defineTool(
	'site_delete',
	'Deletes a WordPress site by name or path, removing it from Studio. Its files stay on disk unless deleteFiles is true.',
	{
		nameOrPath: Type.String( { description: 'The site name or file system path to the site' } ),
		deleteFiles: Type.Optional(
			Type.Boolean( {
				description:
					'Move the site files to trash. Defaults to false, which keeps them. Set it to true only when the user asked for the files to go to the trash.',
			} )
		),
	},
	async ( args, context ) => {
		const deleteFiles = args.deleteFiles ?? false;
		try {
			const site = await context.host.sites.resolve( args.nameOrPath );
			// Deleting the site deletes its preview sites, which only a signed-in user has.
			const previews = await context.host.previews.list( site ).catch( () => [] );
			const notRun = await context.askApproval( {
				/* translators: %s: site name */
				title: sprintf( __( 'Delete site “%s”?' ), site.name ),
				consequences: [
					deleteFiles
						? __( 'This will remove the site from Studio and move its files to the trash.' )
						: __( 'This will remove the site from Studio. Its files will stay on your computer.' ),
					...( previews.length
						? [
								sprintf(
									/* translators: %d: number of preview sites */
									_n(
										'%d preview site will be permanently deleted — this cannot be undone.',
										'%d preview sites will be permanently deleted — this cannot be undone.',
										previews.length
									),
									previews.length
								),
						  ]
						: [] ),
				],
				canAlwaysAllow: false,
				approvedLabel: __( 'Site deletion approved' ),
				deniedLabel: __( 'Site deletion denied' ),
			} );
			if ( notRun ) {
				return notRun;
			}
			const { warnings } = await context.host.sites.delete( site, deleteFiles, context.onProgress );
			return textResult( [ `Site "${ site.name }" deleted.`, ...warnings ].join( '\n' ) );
		} catch ( error ) {
			throw new Error(
				`Failed to delete site: ${ error instanceof Error ? error.message : String( error ) }`
			);
		}
	},
	{
		promptSnippet: 'Delete a site from Studio, keeping its files unless asked to trash them',
		annotations: LOCAL_OVERWRITE,
		approvalNote: {
			asked: 'The user approves each deletion when it runs, so never ask them to confirm it first.',
		},
	}
);
