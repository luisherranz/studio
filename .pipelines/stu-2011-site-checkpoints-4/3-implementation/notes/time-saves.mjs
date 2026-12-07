// Times `studio checkpoint create` on an idle site and on the same site while it serves
// page loads and WP-CLI writes its database. Run from the worktree root.
import { spawn } from 'node:child_process';

const AGENT = 'stu-2011-site-checkpoints-4-implementer';
const SITE = 'ck-one';
const URL = process.argv[ 2 ];

function cli( ...args ) {
	return new Promise( ( resolve ) => {
		const start = performance.now();
		const child = spawn(
			process.execPath,
			[ '.pipelines/bin/env.mjs', 'studio', '--agent', AGENT, '--', ...args ],
			{ stdio: [ 'ignore', 'pipe', 'pipe' ] }
		);
		let out = '';
		child.stdout.on( 'data', ( d ) => ( out += d ) );
		child.stderr.on( 'data', ( d ) => ( out += d ) );
		child.on( 'close', ( code ) => resolve( { code, ms: Math.round( performance.now() - start ), out } ) );
	} );
}

const idle = [];
for ( let i = 0; i < 3; i++ ) {
	const r = await cli( 'checkpoint', 'create', '--path', SITE, '--name', `idle ${ i }` );
	idle.push( `${ r.ms } ms (exit ${ r.code })` );
}
console.log( 'Idle saves:', idle.join( ', ' ) );

for ( let i = 0; i < 3; i++ ) {
	let loading = true;
	const statuses = {};
	const loads = ( async () => {
		while ( loading ) {
			const status = ( await fetch( URL ) ).status;
			statuses[ status ] = ( statuses[ status ] ?? 0 ) + 1;
		}
	} )();
	const writes = ( async () => {
		const results = [];
		for ( let j = 0; j < 2; j++ ) {
			results.push( ( await cli( 'wp', '--path', SITE, 'option', 'update', 'blogdescription', `load ${ i }.${ j }` ) ).code );
		}
		return results;
	} )();
	const save = await cli( 'checkpoint', 'create', '--path', SITE, '--name', `loaded ${ i }` );
	const writeCodes = await writes;
	loading = false;
	await loads;
	console.log(
		`Save under load ${ i }: ${ save.ms } ms (exit ${ save.code }); page loads by status ${ JSON.stringify( statuses ) }; WP-CLI writes exit ${ writeCodes.join( ',' ) }`
	);
}
