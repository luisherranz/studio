// Are two backup() copies of an unchanged SQLite database byte-identical, and do they stay so when
// the database's journal mode changes between them (as a site restart switches it to rollback and
// the next request back to WAL)? Usage: node probe-unchanged-copy.mjs <scratch dir>
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';

const dir = process.argv[ 2 ];
fs.mkdirSync( dir, { recursive: true } );
const source = path.join( dir, 'site.sqlite' );
fs.rmSync( source, { force: true } );

const db = new DatabaseSync( source );
db.exec( 'PRAGMA journal_mode = WAL' );
db.exec( 'CREATE TABLE options ( name TEXT PRIMARY KEY, value TEXT )' );
for ( let i = 0; i < 2000; i++ ) {
	db.prepare( 'INSERT INTO options VALUES ( ?, ? )' ).run( `option-${ i }`, 'x'.repeat( 200 ) );
}

const hash = ( file ) => createHash( 'sha256' ).update( fs.readFileSync( file ) ).digest( 'hex' );
async function copy( name ) {
	const destination = path.join( dir, name );
	fs.rmSync( destination, { force: true } );
	const reader = new DatabaseSync( source, { readOnly: true } );
	await backup( reader, destination, { rate: 2 ** 31 - 1 } );
	reader.close();
	return destination;
}
function differingPages( a, b, pageSize = 4096 ) {
	const x = fs.readFileSync( a );
	const y = fs.readFileSync( b );
	const pages = [];
	for ( let offset = 0; offset < Math.max( x.length, y.length ); offset += pageSize ) {
		if ( ! x.subarray( offset, offset + pageSize ).equals( y.subarray( offset, offset + pageSize ) ) ) {
			pages.push( offset / pageSize + 1 );
		}
	}
	return pages;
}

const first = await copy( 'copy-1.sqlite' );
const second = await copy( 'copy-2.sqlite' );
db.exec( 'PRAGMA journal_mode = DELETE' );
const afterRollback = await copy( 'copy-3.sqlite' );
db.exec( 'PRAGMA journal_mode = WAL' );
const backToWal = await copy( 'copy-4.sqlite' );
db.close();

console.log(
	JSON.stringify(
		{
			node: process.version,
			unchangedWal: { identical: hash( first ) === hash( second ) },
			walThenRollback: { differingPages: differingPages( first, afterRollback ) },
			walThenRollbackThenWal: { identical: hash( first ) === hash( backToWal ) },
		},
		null,
		2
	)
);
