import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import crypto from 'crypto';
import { saveCheckpoint, listCheckpoints } from 'cli/lib/checkpoints';

const SCRATCH = process.env.CK_SCRATCH!;
it( 'probe', async () => {
	const root = fs.mkdtempSync( path.join( SCRATCH, 'run-' ) );
	vi.stubEnv( 'DEV_CONFIG_DIR', path.join( root, 'config' ) );
	const site = path.join( root, 'site' );
	fs.cpSync( path.resolve( __dirname, '../../../../wp-files/latest/wordpress' ), site, { recursive: true } );
	fs.writeFileSync( path.join( site, 'wp-config.php' ), '<?php' );
	fs.mkdirSync( path.join( site, 'wp-content/database' ), { recursive: true } );
	const dbFile = path.join( site, 'wp-content/database/.ht.sqlite' );
	fs.copyFileSync( path.join( SCRATCH, 'db/wp-content/database/.ht.sqlite' ), dbFile );
	const conn = new DatabaseSync( dbFile );
	const tables = conn.prepare( "SELECT name FROM sqlite_master WHERE type='table'" ).all().map( ( r: any ) => r.name );
	const postmeta = tables.find( ( t: string ) => t.endsWith( 'postmeta' ) );
	const options = tables.find( ( t: string ) => t.endsWith( '_options' ) && ! t.startsWith( '_' ) );
	if ( process.env.CK_GROW ) {
		conn.exec( 'BEGIN' );
		const ins = conn.prepare( `INSERT INTO ${ postmeta } (post_id, meta_key, meta_value) VALUES (?, ?, ?)` );
		for ( let i = 0; i < 40000; i++ ) ins.run( i % 500, `key_${ crypto.randomBytes( 6 ).toString( 'hex' ) }`, crypto.randomBytes( 60 ).toString( 'base64' ) );
		conn.exec( 'COMMIT' );
	}
	conn.close();
	const store = path.join( root, 'config/checkpoints/s1/checkpoints.sqlite' );
	const s = { id: 's1', name: 'Site', path: site };
	const size = () => fs.statSync( store ).size;
	let t = Date.now();
	await saveCheckpoint( s, { kind: 'manual' } );
	const out: Record< string, unknown > = { chunk: process.env.CK_CHUNK, page: process.env.CK_PAGE, dbBytes: fs.statSync( dbFile ).size, first: size(), firstMs: Date.now() - t };
	let before = size();
	t = Date.now();
	await saveCheckpoint( s, { kind: 'manual' } );
	out.noChange = size() - before; out.noChangeMs = Date.now() - t;
	before = size();
	fs.appendFileSync( path.join( site, 'wp-content/themes/twentytwentyfive/style.css' ), '\n/* ' + 'a'.repeat( 3000 ) + ' */' );
	await saveCheckpoint( s, { kind: 'manual' } );
	out.themeChange = size() - before;
	before = size();
	for ( let i = 0; i < 20; i++ ) {
	const c2 = new DatabaseSync( dbFile );
	c2.prepare( `INSERT INTO ${ options } (option_name, option_value, autoload) VALUES ('m_new_option${i}', 'x', 'yes')` ).run();
	c2.prepare( `UPDATE ${ options } SET option_value = 'Changed tagline${i}' WHERE option_name = 'blogdescription'` ).run();
	c2.close();
	await saveCheckpoint( s, { kind: 'manual' } );
	}
	out.rowsChangeAvg = ( size() - before ) / 20;
	before = size();
	for ( let i = 0; i < 20; i++ ) {
	fs.appendFileSync( path.join( site, 'wp-content/themes/twentytwentyfive/style.css' ), '\n/* ' + crypto.randomBytes( 1500 ).toString('hex') + ' */' );
	await saveCheckpoint( s, { kind: 'manual' } );
	}
	out.themeChangeAvg = ( size() - before ) / 20;
	out.list = ( await listCheckpoints( 's1' ) ).slice(0,3).map( ( c ) => c.frees );
	process.stderr.write( JSON.stringify( out ) + '\n' );
	fs.rmSync( root, { recursive: true, force: true } );
}, 120000 );
