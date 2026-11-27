import { normalizeHostname } from '@studio/common/lib/normalize-hostname';
import { __, sprintf } from '@wordpress/i18n';
import { Type } from 'typebox';
import { defineTool, REMOTE_OVERWRITE } from './define-tool';
import { runPreviewCommand } from './preview-helpers';

export const deletePreviewTool = defineTool(
	'preview_delete',
	'Deletes a WordPress.com preview site by hostname or URL. Requires WordPress.com authentication.',
	{
		host: Type.String( {
			description: 'The preview hostname or URL to delete, for example "site.wordpress.com"',
		} ),
	},
	async ( args, context ) => {
		const normalizedHost = normalizeHostname( args.host );
		const notRun = await context.askApproval( {
			/* translators: %s: preview site address, such as site.wp.build */
			title: sprintf( __( 'Delete preview site %s?' ), normalizedHost ),
			consequences: [
				__( 'The preview site will be permanently deleted — this cannot be undone.' ),
			],
			canAlwaysAllow: true,
			approvedLabel: __( 'Preview site deletion approved' ),
			deniedLabel: __( 'Preview site deletion denied' ),
		} );
		if ( notRun ) {
			return notRun;
		}
		return runPreviewCommand( async () => {
			await context.host.previews.delete( normalizedHost, context.onProgress );
			return `Preview site "${ normalizedHost }" deleted.`;
		}, 'Failed to delete preview site' );
	},
	{
		promptSnippet: 'Delete a preview site by hostname',
		annotations: REMOTE_OVERWRITE,
		approvalNote: {
			asked: 'The user approves the deletion when it runs, so never ask them to confirm it first.',
		},
	}
);
