// Probe: how many 4 KB pages differ between two consistent copies of a WordPress SQLite
// database taken before and after a few row changes, using the backup API vs VACUUM INTO.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DatabaseSync, backup } from 'node:sqlite';

const [ source, work ] = process.argv.slice( 2 );
fs.rmSync( work, { recursive: true, force: true } );
fs.mkdirSync( work, { recursive: true } );
const db = path.join( work, 'site.sqlite' );
fs.copyFileSync( source, db );

const conn = new DatabaseSync( db );
conn.exec( 'PRAGMA journal_mode = WAL' );
const tables = conn.prepare( "SELECT name FROM sqlite_master WHERE type='table'" ).all().map( ( r ) => r.name );
const postmeta = tables.find( ( t ) => t.endsWith( 'postmeta' ) );
const options = tables.find( ( t ) => t.endsWith( '_options' ) && ! t.startsWith( '_' ) );
const posts = tables.find( ( t ) => t.endsWith( '_posts' ) && ! t.startsWith( '_' ) );
// Grow the site to a realistic size: many postmeta rows and options.
conn.exec( 'BEGIN' );
const ins = conn.prepare( `INSERT INTO ${ postmeta } (post_id, meta_key, meta_value) VALUES (?, ?, ?)` );
for ( let i = 0; i < 40000; i++ ) ins.run( i % 500, `key_${ crypto.randomBytes( 6 ).toString( 'hex' ) }`, crypto.randomBytes( 60 ).toString( 'base64' ) );
const insOpt = conn.prepare( `INSERT INTO ${ options } (option_name, option_value, autoload) VALUES (?, ?, 'no')` );
for ( let i = 0; i < 3000; i++ ) insOpt.run( `opt_${ crypto.randomBytes( 8 ).toString( 'hex' ) }`, crypto.randomBytes( 200 ).toString( 'base64' ) );
conn.exec( 'COMMIT' );

async function snapshots( tag ) {
	const viaBackup = path.join( work, `${ tag }-backup.sqlite` );
	const viaVacuum = path.join( work, `${ tag }-vacuum.sqlite` );
	await backup( conn, viaBackup );
	const reader = new DatabaseSync( db, { readOnly: true } );
	reader.prepare( 'VACUUM INTO ?' ).run( viaVacuum );
	reader.close();
	return { viaBackup, viaVacuum };
}

function pageHashes( file, size = 4096 ) {
	const buf = fs.readFileSync( file );
	const hashes = [];
	for ( let o = 0; o < buf.length; o += size ) hashes.push( crypto.createHash( 'sha256' ).update( buf.subarray( o, o + size ) ).digest( 'hex' ) );
	return { bytes: buf.length, hashes };
}

function newPages( before, after ) {
	const known = new Set( pageHashes( before ).hashes );
	const a = pageHashes( after );
	return { dbBytes: a.bytes, pages: a.hashes.length, newPages: a.hashes.filter( ( h ) => ! known.has( h ) ).length };
}

const first = await snapshots( 'a' );
// A few row changes: a new option (inserted mid-index by name), an updated option, an updated post.
conn.prepare( `INSERT INTO ${ options } (option_name, option_value, autoload) VALUES ('m_new_option', 'x', 'yes')` ).run(); conn.prepare( `INSERT INTO ${ postmeta } (post_id, meta_key, meta_value) VALUES (1, 'key_0000', 'v')` ).run();
conn.prepare( `UPDATE ${ options } SET option_value = 'Changed tagline' WHERE option_name = 'blogdescription'` ).run();
conn.prepare( `UPDATE ${ posts } SET post_title = 'Edited title' WHERE ID = (SELECT MIN(ID) FROM ${ posts })` ).run();
const second = await snapshots( 'b' );

console.log( JSON.stringify( {
	backup: newPages( first.viaBackup, second.viaBackup ),
	vacuumInto: newPages( first.viaVacuum, second.viaVacuum ),
	unchangedBackup: newPages( second.viaBackup, ( await snapshots( 'c' ) ).viaBackup ),
}, null, 2 ) );
conn.close();
