// Blocks removed since the last save: the line in the document sidebar, the list at the top of Removed blocks,
// and the notice after a save that removed a section.
const { test, expect, openEditor } = require( './utils' );
const { p, NOTICE, blocksNow } = require( './helpers' );

const LINES = [
	'Our basic plan costs ten dollars a month for one person.',
	'The team plan costs forty dollars a month for five people.',
	'Every plan comes with a thirty day free trial and no card.',
	'Ok.',
	'Questions about billing go to the help desk any day of the week.',
];

async function createPost( rest, title, status = 'publish' ) {
	const created = await rest( 'POST', '/wp/v2/posts', { title, status, content: LINES.map( p ).join( '\n\n' ) } );
	return created.body.id;
}

const removeBlocks = ( page, indexes ) =>
	page.evaluate( ( list ) => {
		const blocks = window.wp.data.select( 'core/block-editor' ).getBlocks();
		window.wp.data.dispatch( 'core/block-editor' ).removeBlocks( list.map( ( index ) => blocks[ index ].clientId ), false );
	}, indexes );

// The document sidebar, open on the post's own tab.
async function sidebar( page ) {
	await page.evaluate( () => {
		const editPost = window.wp.data.dispatch( 'core/edit-post' );
		if ( editPost && editPost.openGeneralSidebar ) {
			editPost.openGeneralSidebar( 'edit-post/document' );
		}
	} );
	const region = page.getByRole( 'region', { name: 'Editor settings' } );
	await expect( region ).toBeVisible();
	return region;
}

const removedWindow = ( page ) => page.getByRole( 'dialog', { name: 'Removed blocks' } );

test.describe( 'Axle Block Restore: removed since the last save', () => {
	test( 'the document sidebar opens the window, and says when blocks with text were removed', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR since save' );
		await openEditor( page, postId );
		const panel = await sidebar( page );

		// The way into the window that WordPress 7.2 moved to Options > Panels.
		await panel.getByRole( 'button', { name: 'Restore blocks from a revision' } ).click();
		const modal = page.getByRole( 'dialog', { name: 'Restore blocks from a revision' } );
		await expect( modal ).toBeVisible();
		await page.keyboard.press( 'Escape' );
		await expect( modal ).toHaveCount( 0 );
		await expect( panel.locator( '.axle-block-restore-sidebar__removed' ) ).toHaveCount( 0 );

		// A short line does not count. Two pricing lines do.
		await removeBlocks( page, [ 3 ] );
		await page.waitForTimeout( 1200 );
		await expect( panel.locator( '.axle-block-restore-sidebar__removed' ) ).toHaveCount( 0 );
		await removeBlocks( page, [ 0, 1 ] );
		await expect( panel.locator( '.axle-block-restore-sidebar__removed' ) ).toHaveText( 'You removed 2 blocks with text since the last save. Show them' );

		await panel.getByRole( 'button', { name: 'Show them' } ).click();
		const removed = removedWindow( page );
		const group = removed.getByRole( 'group', { name: 'Removed since the last save' } );
		await expect( group.locator( '.axle-block-restore-card' ) ).toHaveCount( 2 );
		await expect( group ).toContainText( LINES[ 0 ] );
		await expect( group ).toContainText( LINES[ 1 ] );

		// Back where it was: first, before the trial line.
		await group.locator( '.axle-block-restore-card', { hasText: LINES[ 0 ] } ).getByRole( 'button', { name: 'Put it back where it was' } ).click();
		await expect( removed ).toHaveCount( 0 );
		expect( await blocksNow( page ) ).toEqual( [ LINES[ 0 ], LINES[ 2 ], LINES[ 4 ] ] );
		// The block that came back is selected, which shows the Block tab, so go back to the post's tab.
		await sidebar( page );
		await expect( panel.locator( '.axle-block-restore-sidebar__removed' ) ).toHaveText( 'You removed 1 block with text since the last save. Show it' );

		// Putting the last one back clears the line.
		await panel.getByRole( 'button', { name: 'Show it' } ).click();
		await removedWindow( page ).getByRole( 'group', { name: 'Removed since the last save' } ).getByRole( 'button', { name: 'Put it back where it was' } ).click();
		expect( await blocksNow( page ) ).toEqual( [ LINES[ 0 ], LINES[ 1 ], LINES[ 2 ], LINES[ 4 ] ] );
		await sidebar( page );
		await expect( panel.getByRole( 'button', { name: 'Restore blocks from a revision' } ) ).toBeVisible();
		await expect( panel.locator( '.axle-block-restore-sidebar__removed' ) ).toHaveCount( 0 );
	} );

	test( 'after a save that removed a section, a notice offers it back, even with no revisions', async ( { page, rest } ) => {
		// A draft saved once has no revisions to look in: the editor's own copy of the last save is enough.
		const postId = await createPost( rest, 'ABR removed on save', 'draft' );
		await openEditor( page, postId );
		await removeBlocks( page, [ 0, 1, 2 ] );
		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).savePost() );

		const notice = page.locator( NOTICE, { hasText: 'Your last save removed 3 blocks with text. Put them back?' } );
		await expect( notice ).toBeVisible();
		await notice.getByRole( 'button', { name: 'Show removed blocks' } ).click();
		await expect( notice ).toHaveCount( 0 );

		const group = removedWindow( page ).getByRole( 'group', { name: 'Removed by your last save' } );
		await expect( group.locator( '.axle-block-restore-card' ) ).toHaveCount( 3 );
		await group.locator( '.axle-block-restore-card', { hasText: LINES[ 1 ] } ).getByRole( 'button', { name: 'Put it back where it was' } ).click();
		expect( await blocksNow( page ) ).toEqual( [ LINES[ 1 ], LINES[ 3 ], LINES[ 4 ] ] );

		// The next save removed nothing, so no notice; the blocks still missing stay listed until then.
		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).savePost() );
		await expect.poll( () => rest( 'GET', `/wp/v2/posts/${ postId }?context=edit` ).then( ( response ) => response.body.content.raw ) ).toContain( LINES[ 1 ] );
		await expect( page.locator( NOTICE, { hasText: 'Your last save removed' } ) ).toHaveCount( 0 );
	} );

	test( 'a save that drops one short paragraph shows no notice, and the JavaScript filters turn it all off', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR quiet save' );
		await openEditor( page, postId );
		await removeBlocks( page, [ 4 ] );
		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).savePost() );
		await expect.poll( () => page.evaluate( () => window.wp.data.select( 'core/editor' ).isSavingPost() ) ).toBe( false );
		await expect( page.locator( NOTICE, { hasText: 'Your last save removed' } ) ).toHaveCount( 0 );

		// Every save removing a block with text gets the notice when a site asks for it, and its own words.
		await page.evaluate( () => {
			window.wp.hooks.addFilter( 'axleBlockRestore.removedOnSaveNotice', 'axle-block-restore-e2e', () => true );
			window.wp.hooks.addFilter( 'axleBlockRestore.removedOnSaveMessage', 'axle-block-restore-e2e', ( message ) => 'Custom: ' + message );
		} );
		await removeBlocks( page, [ 0 ] );
		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).savePost() );
		await expect( page.locator( NOTICE, { hasText: 'Custom: Your last save removed 1 block with text. Put it back?' } ) ).toBeVisible();
	} );

	test( 'the sidebar line can be turned off with a filter', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR sidebar off' );
		await openEditor( page, postId );
		const panel = await sidebar( page );
		const entry = panel.getByRole( 'button', { name: 'Restore blocks from a revision' } );
		await page.evaluate( () => window.wp.hooks.addFilter( 'axleBlockRestore.sidebarEntry', 'axle-block-restore-e2e', () => false ) );

		// The panel reads the filter when it draws, so open and close the window once.
		await entry.click();
		await page.keyboard.press( 'Escape' );
		await expect( page.getByRole( 'dialog', { name: 'Restore blocks from a revision' } ) ).toHaveCount( 0 );
		await expect( entry ).toHaveCount( 0 );
	} );
} );
