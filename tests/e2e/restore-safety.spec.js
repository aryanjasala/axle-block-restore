// A restore must do what its notice says: nothing silent when WordPress refuses it, an Undo that only takes back the restore,
// the right block in the whole-post view, and a WP-CLI restore that leaves the rest of the post alone.
const { test, expect, openEditor, wp } = require( './utils' );
const { p, NOTICE, createPost, blocksNow, openPostModal, openBlockModal } = require( './helpers' );

const idOfBlock = ( page, index ) => page.evaluate( ( i ) => window.wp.data.select( 'core/block-editor' ).getBlocks()[ i ].clientId, index );

async function openHistory( page, clientId ) {
	await page.evaluate( ( id ) => window.wp.data.dispatch( 'core/block-editor' ).selectBlock( id ), clientId );
	await page.getByRole( 'toolbar', { name: 'Block tools' } ).getByRole( 'button', { name: 'Options' } ).click();
	await page.getByRole( 'menuitem', { name: 'Block history' } ).click();
	const modal = page.getByRole( 'dialog', { name: /^History of this .*$/ } );
	await expect( modal.locator( '.axle-block-restore-timeline__item' ).first() ).toBeVisible();
	return modal;
}

// Changes the text of the first paragraph, as typing would.
const typeIntoFirst = ( page, text ) =>
	page.evaluate( ( value ) => {
		const first = window.wp.data.select( 'core/block-editor' ).getBlocks()[ 0 ];
		window.wp.data.dispatch( 'core/block-editor' ).updateBlockAttributes( first.clientId, { content: value } );
	}, text );

test.describe( 'Axle Block Restore: a refused restore', () => {
	const locked = ( text ) => `<!-- wp:group {"templateLock":"all"} --><div class="wp-block-group">${ p( text ) }</div><!-- /wp:group -->`;

	test( 'says nothing changed when a locked template refuses the block, and content only still works there', async ( { page, rest } ) => {
		const created = await rest( 'POST', '/wp/v2/posts', { title: 'ABR locked', status: 'draft', content: 'Start' } );
		for ( const text of [ 'Opening hours are nine to five on weekdays.', 'Opening hours are ten to six on weekdays.' ] ) {
			await rest( 'POST', `/wp/v2/posts/${ created.body.id }`, { content: locked( text ), status: 'publish' } );
		}
		await openEditor( page, created.body.id );
		const ids = await page.evaluate( () => {
			const group = window.wp.data.select( 'core/block-editor' ).getBlocks()[ 0 ];
			return { group: group.clientId, inner: group.innerBlocks[ 0 ].clientId };
		} );
		// The group's lock reaches the store once the canvas has drawn it.
		await expect.poll( () => page.evaluate( ( id ) => window.wp.data.select( 'core/block-editor' ).getTemplateLock( id ), ids.group ) ).toBe( 'all' );
		const inner = () => page.evaluate( () => String( window.wp.data.select( 'core/block-editor' ).getBlocks()[ 0 ].innerBlocks[ 0 ].attributes.content ) );

		const modal = await openBlockModal( page, ids.inner );
		const card = modal.locator( '.axle-block-restore-card' ).first();
		await expect( card ).toContainText( 'nine to five' );

		// Replacing the block needs a new block in a locked group: WordPress refuses, and the window says so and stays open.
		await card.getByRole( 'button', { name: 'Replace current block' } ).click();
		await expect( modal ).toBeVisible();
		await expect( modal.locator( '.components-notice.is-error' ) ).toContainText( 'Nothing changed' );
		await expect( page.locator( '.components-snackbar', { hasText: 'Block restored.' } ) ).toHaveCount( 0 );
		expect( await inner() ).toBe( 'Opening hours are ten to six on weekdays.' );

		await card.getByRole( 'button', { name: 'Insert below as a copy' } ).click();
		await expect( modal ).toBeVisible();
		expect( await page.evaluate( () => window.wp.data.select( 'core/block-editor' ).getBlocks()[ 0 ].innerBlocks.length ) ).toBe( 1 );

		// Content only changes the block where it is, which a lock allows, in one undo step.
		await card.getByRole( 'button', { name: 'Restore content only' } ).click();
		await expect( modal ).toHaveCount( 0 );
		await expect( page.locator( '.components-snackbar' ) ).toContainText( 'Block restored.' );
		expect( await inner() ).toBe( 'Opening hours are nine to five on weekdays.' );
		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).undo() );
		expect( await inner() ).toBe( 'Opening hours are ten to six on weekdays.' );
	} );
} );

test.describe( 'Axle Block Restore: Undo on the notice', () => {
	test( 'takes away the copy, not the change made after it, and goes away once the copy is edited', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR undo the copy' );
		await openEditor( page, postId );
		const before = await blocksNow( page );

		let modal = await openHistory( page, await idOfBlock( page, 2 ) );
		await modal.locator( '.axle-block-restore-timeline__item' ).nth( 1 ).getByRole( 'button', { name: 'Insert below as a copy' } ).click();
		await expect( modal ).toHaveCount( 0 );
		const notice = page.locator( NOTICE, { hasText: 'Block inserted below as a copy.' } );
		await expect( notice ).toBeVisible();

		// Something else changes after the restore. Undo still takes away the copy only.
		await typeIntoFirst( page, 'Typed after the restore.' );
		await notice.getByRole( 'button', { name: 'Undo' } ).click();
		expect( await blocksNow( page ) ).toEqual( [ 'Typed after the restore.' ].concat( before.slice( 1 ) ) );
		await expect( notice ).toHaveCount( 0 );

		// Once the copy itself is edited, Undo would throw that edit away, so the notice goes.
		modal = await openHistory( page, await idOfBlock( page, 2 ) );
		await modal.locator( '.axle-block-restore-timeline__item' ).nth( 1 ).getByRole( 'button', { name: 'Insert below as a copy' } ).click();
		await expect( notice ).toBeVisible();
		await page.evaluate( () => {
			const copy = window.wp.data.select( 'core/block-editor' ).getBlocks()[ 3 ];
			window.wp.data.dispatch( 'core/block-editor' ).updateBlockAttributes( copy.clientId, { content: 'Flour, sugar, eggs, and a pinch of salt.' } );
		} );
		await expect( notice ).toHaveCount( 0 );
		expect( ( await blocksNow( page ) )[ 3 ] ).toBe( 'Flour, sugar, eggs, and a pinch of salt.' );
	} );

	test( 'after a replace, puts the block back as it was and keeps the change made after it', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR undo the replace' );
		await openEditor( page, postId );

		const modal = await openHistory( page, await idOfBlock( page, 2 ) );
		await modal.locator( '.axle-block-restore-timeline__item' ).nth( 1 ).getByRole( 'button', { name: 'Replace current block' } ).click();
		expect( ( await blocksNow( page ) )[ 2 ] ).toBe( 'Flour, sugar, eggs.' );

		await typeIntoFirst( page, 'Typed after the restore.' );
		const snackbar = page.locator( '.components-snackbar', { hasText: 'Block restored.' } );
		await snackbar.getByRole( 'button', { name: 'Undo' } ).click();
		const now = await blocksNow( page );
		expect( now[ 0 ] ).toBe( 'Typed after the restore.' );
		expect( now[ 2 ] ).toBe( 'Flour, water, salt.' );
	} );
} );

test.describe( 'Axle Block Restore: the whole-post view', () => {
	test( 'compares each block with the same block now, after a paragraph was added above it', async ( { page, rest } ) => {
		const alpha = 'Alpha paragraph about planting tomatoes in spring.';
		const created = await rest( 'POST', '/wp/v2/posts', { title: 'ABR pairing', status: 'draft', content: 'Start' } );
		for ( const content of [
			[ p( alpha ), p( 'Beta paragraph about watering them each morning.' ) ],
			[ p( 'New intro about our garden this year.' ), p( alpha ), p( 'Beta paragraph about watering them every evening.' ) ],
		] ) {
			await rest( 'POST', `/wp/v2/posts/${ created.body.id }`, { content: content.join( '\n\n' ), status: 'publish' } );
		}
		await openEditor( page, created.body.id );
		const modal = await openPostModal( page );

		// One block changed and one was added on top: two differences, not one per shifted block.
		await expect( modal.locator( '.axle-block-restore-revision.is-selected' ) ).toContainText( '2 differences' );
		await expect( modal.locator( '.axle-block-restore-summary' ) ).toContainText( '2 blocks in this revision, 1 different from now.' );
		const changed = modal.locator( '.axle-block-restore-card' ).first();
		await expect( changed ).toContainText( 'each morning' );
		await changed.getByRole( 'button', { name: 'Show changes' } ).click();
		await expect( changed.locator( '.axle-block-restore-diff del' ) ).toHaveText( 'every evening.' );
		await expect( changed.locator( '.axle-block-restore-diff ins' ) ).toHaveText( 'each morning.' );

		await changed.getByRole( 'button', { name: 'Replace current version' } ).click();
		expect( await blocksNow( page ) ).toEqual( [ 'New intro about our garden this year.', alpha, 'Beta paragraph about watering them each morning.' ] );
	} );
} );

test.describe( 'Axle Block Restore: WP-CLI', () => {
	// WP-CLI turns kses off when no --user is given, so a one-block restore never filters the rest of the post. This guards that.
	test( 'a restore without --user leaves the rest of the post as it was, iframes included', async ( { rest } ) => {
		const embed = '<!-- wp:html --><iframe src="https://example.com/map" title="Map"></iframe><!-- /wp:html -->';
		const created = await rest( 'POST', '/wp/v2/posts', { title: 'ABR shell html', status: 'draft', content: 'Start' } );
		const postId = String( created.body.id );
		await rest( 'POST', `/wp/v2/posts/${ postId }`, { content: [ p( 'A line someone deleted by mistake.' ), embed ].join( '\n\n' ), status: 'publish' } );
		await rest( 'POST', `/wp/v2/posts/${ postId }`, { content: embed, status: 'publish' } );
		const content = () => wp( 'post', 'get', postId, '--field=post_content' );
		expect( content() ).toContain( '<iframe src="https://example.com/map"' );

		const deleted = JSON.parse( wp( 'axle-block-restore', 'find-deleted', postId, '--format=json' ) );
		const line = deleted.find( ( found ) => found.text === 'A line someone deleted by mistake.' );
		expect( wp( 'axle-block-restore', 'restore', postId, String( line.revision_id ), line.path.join( ',' ) ) ).toContain( 'Success' );

		const now = content();
		expect( now ).toContain( 'A line someone deleted by mistake.' );
		expect( now ).toContain( '<iframe src="https://example.com/map" title="Map"></iframe>' );
	} );
} );
