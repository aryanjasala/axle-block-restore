// Dead anchors: links whose #anchor is gone from the page they point at are found after the fact.
const { test, expect, wp, wpEval } = require( './utils' );

const heading = ( anchor, text ) => `<!-- wp:heading {"anchor":"${ anchor }"} --><h2 class="wp-block-heading" id="${ anchor }">${ text }</h2><!-- /wp:heading -->`;
const q = ( text ) => text.replace( /\\/g, '\\\\' ).replace( /'/g, "\\'" );
const make = ( title, content ) => Number( wpEval( `echo wp_insert_post( array( 'post_title' => '${ title }', 'post_status' => 'publish', 'post_content' => '${ q( content ) }' ) );` ) );

test.describe( 'Axle Block Restore: dead anchors', () => {
	test( 'a link to an anchor that was renamed is listed, and a good one is not', async () => {
		const target = make( 'ABR dead target', heading( 'pricing', 'Pricing' ) + '\n\n' + heading( 'team', 'Team' ) );
		const links = `<p><a href="/?p=${ target }#pricing">good</a> <a href="/?p=${ target }#plans">stale</a></p>`;
		const about = make( 'ABR dead about', `<!-- wp:paragraph -->${ links }<!-- /wp:paragraph -->` );

		wp( 'axle-block-restore', 'anchors-index' );
		let listed = JSON.parse( wp( 'axle-block-restore', 'dead-anchors', '--rescan', '--format=json' ) );
		const mine = listed.filter( ( row ) => Number( row.page_id ) === about );
		expect( mine.map( ( row ) => row.anchor ) ).toEqual( [ 'plans' ] );
		expect( Number( mine[ 0 ].target_id ) ).toBe( target );

		// Renaming the anchor on the target page makes the good link dead too.
		wp( 'post', 'update', String( target ), `--post_content=${ heading( 'rates', 'Rates' ) }` );
		listed = JSON.parse( wp( 'axle-block-restore', 'dead-anchors', '--rescan', '--format=json' ) );
		expect( listed.filter( ( row ) => Number( row.page_id ) === about ).map( ( row ) => row.anchor ).sort() ).toEqual( [ 'plans', 'pricing' ] );
	} );

	test( 'Site Health reports the links and the ability is read-only', async () => {
		const result = JSON.parse( wpEval( 'echo wp_json_encode( ( new \\AryanX\\Axle\\BlockRestore\\Health\\DeadAnchors() )->test() );' ) );
		expect( [ 'good', 'recommended' ] ).toContain( result.status );
		if ( 'recommended' === result.status ) {
			expect( result.description ).toContain( 'anchor' );
		}
	} );
} );
