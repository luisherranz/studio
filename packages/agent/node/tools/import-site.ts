import path from 'node:path';
import { __, sprintf } from '@wordpress/i18n';
import { Type } from 'typebox';
import { defineTool, LOCAL_OVERWRITE } from './define-tool';
import { textResult } from './utils';

export const importSiteTool = defineTool(
	'site_import',
	'Imports a backup file into a local WordPress site. Supports .zip, .tar.gz, .sql, .wpress, and WordPress export (WXR) .xml formats. ' +
		'The site server will be stopped during import and restarted afterward if it was running.',
	{
		nameOrPath: Type.String( { description: 'The local site name or file system path' } ),
		importFile: Type.String( { description: 'Absolute path to the backup file to import' } ),
	},
	async ( args, context ) => {
		try {
			const site = await context.host.sites.resolve( args.nameOrPath );
			const notRun = await context.askApproval( {
				/* translators: 1: backup file name, 2: site name */
				title: sprintf(
					__( 'Import “%1$s” into “%2$s”?' ),
					path.basename( args.importFile ),
					site.name
				),
				consequences: [
					// A WordPress export adds its content, a database dump replaces the site's database,
					// and every other backup replaces its files and database.
					args.importFile.toLowerCase().endsWith( '.xml' )
						? __( 'This will add the posts, pages, and media in the export to the site.' )
						: args.importFile.toLowerCase().endsWith( '.sql' )
						? __( 'This will replace the site’s database with the backup’s.' )
						: __( 'This will replace the site’s files and database with the backup’s.' ),
				],
				canAlwaysAllow: true,
				approvedLabel: __( 'Backup import approved' ),
				deniedLabel: __( 'Backup import denied' ),
			} );
			if ( notRun ) {
				return notRun;
			}
			await context.host.sites.import( site, args.importFile, context.onProgress );
			return textResult( `Imported ${ args.importFile } into "${ site.name }".` );
		} catch ( error ) {
			throw new Error(
				`Failed to import site: ${ error instanceof Error ? error.message : String( error ) }`
			);
		}
	},
	{
		promptSnippet:
			'Import a backup file (.zip, .tar.gz, .sql, .wpress, .xml WordPress export) into a local site.',
		annotations: LOCAL_OVERWRITE,
		approvalNote: {
			asked: 'The user approves the import when it runs, so never ask them to confirm it first.',
		},
	}
);
