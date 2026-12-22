// Anchor guard: before an anchor that other pages link to is removed or renamed, the editor names those pages.
const { test, expect, openEditor, wp, wpEval } = require( './utils' );
const { NOTICE } = require( './helpers' );

const heading = ( anchor, text ) => `<!-- wp:heading {"anchor":"${ anchor }"} --><h2 class="wp-block-heading" id="${ anchor }">${ text }</h2><!-- /wp:heading -->`;
const para = ( text ) => `<!-- wp:paragraph --><p>${ text }</p><!-- /wp:paragraph -->`;
const q = ( text ) => text.replace( /\\/g, '\\\\' ).replace( /'/g, "\\'" );

// A post with two anchors, and two pages that link to #pricing on it. Nothing links to #team.
function setup() {
	const content = [ heading( 'pricing', 'Pricing' ), para( 'Plans.' ), heading( 'team', 'Team' ), para( 'People.' ) ].join( '\n\n' );
	const target = Number( wpEval( `echo wp_insert_post( array( 'post_title' => 'ABR anchor target', 'post_status' => 'publish', 'post_content' => '${ q( content ) }' ) );` ) );
	const link = ( id ) => para( `See <a href="/?p=${ id }#pricing">the prices</a>.` );
	const make = ( title ) => Number( wpEval( `echo wp_insert_post( array( 'post_title' => '${ title }', 'post_status' => 'publish', 'post_content' => '${ q( link( target ) ) }' ) );` ) );

	return { target, about: make( 'ABR about page' ), shop: make( 'ABR shop page' ) };
}

const removeBlock = ( page, index ) =>
	page.evaluate( ( position ) => {
		const blocks = window.wp.data.select( 'core/block-editor' ).getBlocks();
		window.wp.data.dispatch( 'core/block-editor' ).removeBlock( blocks[ position ].clientId );
	}, index );

test.describe( 'Axle Block Restore: anchor guard', () => {
	test( 'links are indexed when a post is saved, and read through WP-CLI and the route', async ( { rest } ) => {
		const { target, about, shop } = setup();

		expect( wp( 'post', 'meta', 'get', String( about ), '_axle_block_restore_anchor_link' ) ).toBe( `${ target }#pricing` );
		const listed = JSON.parse( wp( 'axle-block-restore', 'anchors', String( target ), '--format=json' ) );
		expect( listed.map( ( row ) => Number( row.page_id ) ).sort() ).toEqual( [ about, shop ].sort() );
		expect( listed.every( ( row ) => row.anchor === 'pricing' ) ).toBe( true );

		const response = await rest( 'GET', `/axle-block-restore/v1/anchors/${ target }?anchors[]=pricing&anchors[]=team` );
		expect( response.status ).toBe( 200 );
		expect( response.body.links.pricing ).toHaveLength( 2 );
		expect( response.body.links.team ).toBeUndefined();

		// A page that no longer links is dropped on its next save.
		wp( 'post', 'update', String( shop ), '--post_content=Nothing here.' );
		expect( JSON.parse( wp( 'axle-block-restore', 'anchors', String( target ), '--format=json' ) ) ).toHaveLength( 1 );

		// The index can be rebuilt from nothing.
		wp( 'post', 'meta', 'delete', String( about ), '_axle_block_restore_anchor_link' );
		expect( wp( 'axle-block-restore', 'anchors-index' ) ).toContain( 'Indexed' );
		expect( JSON.parse( wp( 'axle-block-restore', 'anchors', String( target ), '--format=json' ) ) ).toHaveLength( 1 );
	} );

	test( 'removing an anchor that pages link to warns, and a renamed one can be put back', async ( { page } ) => {
		const { target } = setup();
		await openEditor( page, target );
		await page.evaluate( () => {
			window.robGuard = [];
			window.wp.hooks.addAction( 'axleBlockRestore.anchorLinksFound', 'axle-block-restore-e2e', ( details ) => window.robGuard.push( [ details.anchor.anchor, details.anchor.kind, details.pages.length ] ) );
		} );

		// An anchor nobody links to: no warning.
		await removeBlock( page, 2 );
		await page.waitForTimeout( 1500 );
		await expect( page.locator( NOTICE ).filter( { hasText: '#team' } ) ).toHaveCount( 0 );

		// Rename #pricing.
		await page.evaluate( () => {
			const block = window.wp.data.select( 'core/block-editor' ).getBlocks()[ 0 ];
			window.wp.data.dispatch( 'core/block-editor' ).updateBlockAttributes( block.clientId, { anchor: 'plans' } );
		} );
		const notice = page.locator( NOTICE ).filter( { hasText: '#pricing' } );
		await expect( notice ).toContainText( 'You renamed the anchor #pricing. 2 pages link to it' );
		await expect( notice ).toContainText( 'ABR about page' );
		await expect( notice ).toContainText( 'ABR shop page' );
		expect( await page.evaluate( () => window.robGuard ) ).toEqual( [ [ 'pricing', 'renamed', 2 ] ] );

		await notice.getByRole( 'button', { name: 'Put the anchor back' } ).click();
		expect( await page.evaluate( () => window.wp.data.select( 'core/block-editor' ).getBlocks()[ 0 ].attributes.anchor ) ).toBe( 'pricing' );
		await expect( notice ).toHaveCount( 0 );

		// Remove the whole section: the removed-blocks window is offered.
		await removeBlock( page, 0 );
		await expect( page.locator( NOTICE ).filter( { hasText: 'The anchor #pricing was removed' } ) ).toBeVisible();
	} );

	test( 'a page the person may not read is not named', async () => {
		const { target, about } = setup();
		wp( 'post', 'update', String( about ), '--post_status=private' );
		const login = 'abrsub' + String( Date.now() ).slice( -7 );
		const subscriber = wp( 'user', 'create', login, `${ login }@example.com`, '--role=subscriber', '--user_pass=abr-pass-123', '--porcelain' );
		try {
			// A subscriber may read the public page and not the private one. WP-CLI with no user reads both.
			const names = wpEval( `wp_set_current_user( ${ subscriber } ); echo implode( '|', wp_list_pluck( AryanX\\Axle\\BlockRestore\\Anchors::links_to( ${ target }, array( 'pricing' ) )['pricing'] ?? array(), 'title' ) );` );
			expect( names ).toBe( 'ABR shop page' );
			expect( wpEval( `wp_set_current_user( 1 ); echo count( AryanX\\Axle\\BlockRestore\\Anchors::links_to( ${ target }, array( 'pricing' ) )['pricing'] ?? array() );` ) ).toBe( '2' );
		} finally {
			wp( 'user', 'delete', subscriber, '--yes', '--reassign=1' );
		}
	} );

	for ( const [ name, answer ] of [
		[ 'the index is not finished', { status: 200, contentType: 'application/json', body: JSON.stringify( { indexed: false, links: {} } ) } ],
		[ 'the request fails', { status: 500, contentType: 'application/json', body: JSON.stringify( { code: 'oops', message: 'Failed.' } ) } ],
	] ) {
		test( `says so when ${ name }, instead of showing nothing`, async ( { page } ) => {
			const { target } = setup();
			await page.route( /axle-block-restore(\/|%2F)v1(\/|%2F)anchors/, ( route ) => route.fulfill( answer ) );
			await openEditor( page, target );
			// The guard takes its starting point a moment after the editor loads; a block removed before that is part of it.
			await page.waitForTimeout( 1500 );

			await removeBlock( page, 0 );

			const notice = page.locator( NOTICE ).filter( { hasText: '#pricing' } );
			await expect( notice ).toContainText( 'pages that link to it may be missed' );
		} );
	}
} );
