const { test, expect, openEditor, wp, wpEval } = require( './utils' );
const { p, createPost, blocksNow, openPostModal, openBlockModal } = require( './helpers' );

test.describe( 'Axle Block Restore', () => {
	test( 'brings a deleted paragraph back to where it was, and the save keeps it', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR deleted paragraph' );
		await openEditor( page, postId );

		const modal = await openPostModal( page );
		// The newest revision matches the editor, so the window opens on the next one.
		await expect( modal.locator( '.axle-block-restore-revision.is-selected' ) ).not.toContainText( 'Same as now' );

		const missing = modal.locator( '.axle-block-restore-card', { has: page.locator( '.axle-block-restore-badge--missing' ) } );
		await expect( missing ).toContainText( 'Old closing line that someone deleted.' );
		await missing.getByRole( 'button', { name: 'Restore it here' } ).click();

		await expect( modal ).toHaveCount( 0 );
		await expect( page.locator( '.components-snackbar' ) ).toContainText( 'Block restored.' );
		expect( ( await blocksNow( page ) )[ 4 ] ).toBe( 'Old closing line that someone deleted.' );

		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).savePost() );
		await expect.poll( async () => ( await rest( 'GET', `/wp/v2/posts/${ postId }?context=edit` ) ).body.content.raw ).toContain( 'Old closing line that someone deleted.' );
	} );

	test( 'replaces one block with an older version, after showing the word changes', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR one block' );
		await openEditor( page, postId );
		const clientId = await page.evaluate( () => window.wp.data.select( 'core/block-editor' ).getBlocks()[ 2 ].clientId );

		const modal = await openBlockModal( page, clientId );
		await expect( modal.getByRole( 'heading', { name: 'Restore this Paragraph from a revision' } ) ).toBeVisible();

		const best = modal.locator( '.axle-block-restore-card' ).first();
		await expect( best.locator( '.axle-block-restore-badge' ) ).toHaveText( 'Best match' );
		await expect( best ).toContainText( 'Flour, sugar, eggs.' );

		await best.getByRole( 'button', { name: 'Show changes' } ).click();
		await expect( best.locator( '.axle-block-restore-diff del' ) ).toHaveText( 'water, salt.' );
		await expect( best.locator( '.axle-block-restore-diff ins' ) ).toHaveText( 'sugar, eggs.' );

		await best.getByRole( 'button', { name: 'Replace current block' } ).click();
		expect( ( await blocksNow( page ) )[ 2 ] ).toBe( 'Flour, sugar, eggs.' );

		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).undo() );
		expect( ( await blocksNow( page ) )[ 2 ] ).toBe( 'Flour, water, salt.' );
	} );

	test( 'JavaScript hooks: canRestore hides the menu item, restored reports what came back', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR hooks' );
		await openEditor( page, postId );
		await page.evaluate( () => {
			window.robRestored = [];
			window.wp.hooks.addFilter( 'axleBlockRestore.canRestore', 'axle-block-restore-e2e', ( canRestore, block ) => canRestore && 'core/heading' !== block.name );
			window.wp.hooks.addAction( 'axleBlockRestore.restored', 'axle-block-restore-e2e', ( details ) => window.robRestored.push( { mode: details.mode, name: details.block.name, revisionId: details.revisionId, postId: details.postId } ) );
		} );

		// The heading has no "Restore from a revision…" item now.
		const blockMenu = async ( index ) => {
			const id = await page.evaluate( ( i ) => window.wp.data.select( 'core/block-editor' ).getBlocks()[ i ].clientId, index );
			await page.evaluate( ( clientId ) => window.wp.data.dispatch( 'core/block-editor' ).selectBlock( clientId ), id );
			await page.getByRole( 'toolbar', { name: 'Block tools' } ).getByRole( 'button', { name: 'Options' } ).click();
		};
		await blockMenu( 1 );
		await expect( page.getByRole( 'menuitem', { name: 'Restore from a revision…' } ) ).toHaveCount( 0 );
		await page.keyboard.press( 'Escape' );

		// A paragraph still has it, and restoring fires the action.
		await blockMenu( 2 );
		await page.getByRole( 'menuitem', { name: 'Restore from a revision…' } ).click();
		const best = page.locator( '.axle-block-restore-card' ).first();
		await best.getByRole( 'button', { name: 'Replace current block' } ).click();

		const restored = await page.evaluate( () => window.robRestored );
		expect( restored ).toHaveLength( 1 );
		expect( restored[ 0 ] ).toMatchObject( { mode: 'replace', name: 'core/paragraph', postId } );
		expect( restored[ 0 ].revisionId ).toBeGreaterThan( 0 );
	} );

	test( 'WP-CLI finds deleted and changed blocks and puts single blocks back', async ( { rest } ) => {
		const postId = await createPost( rest, 'ABR shell' );
		const cli = ( ...args ) => wp( 'axle-block-restore', ...args );
		const content = () => wp( 'post', 'get', String( postId ), '--field=post_content' );

		const deleted = JSON.parse( cli( 'find-deleted', String( postId ), '--format=json' ) );
		const closing = deleted.find( ( item ) => item.text === 'Old closing line that someone deleted.' );
		expect( closing ).toMatchObject( { path: [ 4 ], name: 'core/paragraph' } );
		expect( deleted.find( ( item ) => item.text === 'Inner note: bake at 200C.' ) ).toMatchObject( { path: [ 3, 0 ] } );

		// Back where it was, after the group.
		expect( cli( 'restore', String( postId ), String( closing.revision_id ), closing.path.join( ',' ) ) ).toContain( 'Put core/paragraph back into post' );
		expect( content() ).toMatch( /<\/div>\s*<!-- \/wp:group -->\n\n<!-- wp:paragraph -->\s*<p>Old closing line that someone deleted\.<\/p>/ );

		// One paragraph, and one block inside the group, back to older versions.
		const sugar = deleted.find( ( item ) => item.text === 'Flour, sugar, eggs.' );
		const note = deleted.find( ( item ) => item.text === 'Inner note: bake at 200C.' );
		cli( 'restore', String( postId ), String( sugar.revision_id ), sugar.path.join( ',' ), '--mode=replace' );
		cli( 'restore', String( postId ), String( note.revision_id ), note.path.join( ',' ), '--mode=replace' );
		const now = content();
		expect( now ).toContain( 'Flour, sugar, eggs.' );
		expect( now ).not.toContain( 'Flour, water, salt.' );
		expect( now ).toMatch( /<div class="wp-block-group">\s*<!-- wp:paragraph -->\s*<p>Inner note: bake at 200C\.<\/p>/ );
		expect( JSON.parse( cli( 'find-text', String( postId ), 'closing line', '--format=json' ) )[ 0 ].in_current ).toBe( true );

		// Someone else editing: refused unless forced.
		const editor = wp( 'user', 'create', `editor${ postId }`, `editor${ postId }@example.com`, '--role=editor', '--porcelain' );
		try {
			wp( 'post', 'meta', 'update', String( postId ), '_edit_lock', `${ Math.floor( Date.now() / 1000 ) }:${ editor }` );
			expect( () => cli( 'restore', String( postId ), String( closing.revision_id ), '0' ) ).toThrow( /open in the editor/ );
			expect( cli( 'restore', String( postId ), String( closing.revision_id ), '0', '--position=0', '--force' ) ).toContain( 'Success' );
		} finally {
			wp( 'user', 'delete', editor, '--yes' );
		}
	} );

	test( 'abilities only read: an agent finds deleted and changed blocks and changes nothing', async ( { rest } ) => {
		test.skip( 'yes' !== wpEval( "echo function_exists( 'wp_register_ability' ) ? 'yes' : 'no';" ), 'The Abilities API needs WordPress 6.9.' );
		const postId = await createPost( rest, 'ABR agent' );
		const run = ( name, input ) => rest( 'GET', `/wp-abilities/v1/abilities/axle-block-restore/${ name }/run?${ Object.entries( input ).map( ( [ k, v ] ) => `input[${ k }]=${ encodeURIComponent( v ) }` ).join( '&' ) }` );
		const content = () => wp( 'post', 'get', String( postId ), '--field=post_content' );
		const before = content();

		// No ability puts a block back, and the unsaved work one lists the person's own work only.
		const listed = await rest( 'GET', '/wp-abilities/v1/abilities?category=axle-block-restore' );
		expect( listed.body.map( ( ability ) => ability.name ).sort() ).toEqual( [ 'axle-block-restore/block-history', 'axle-block-restore/find-deleted', 'axle-block-restore/find-text', 'axle-block-restore/list-anchor-links', 'axle-block-restore/list-dead-anchors', 'axle-block-restore/list-revisions', 'axle-block-restore/list-unsaved-work' ] );
		// Every one is marked read-only, and public, which MCP clients need before they list it.
		expect( JSON.parse( wpEval( `echo wp_json_encode( array_values( array_filter( array_map( function ( $ability ) { $meta = $ability->get_meta(); return ( ! empty( $meta['public'] ) && ! empty( $meta['mcp']['public'] ) && true === ( $meta['annotations']['readonly'] ?? null ) && false === ( $meta['annotations']['destructive'] ?? null ) ) ? '' : $ability->get_name(); }, wp_get_abilities() ), function ( $name ) { return 0 === strpos( $name, 'axle-block-restore/' ); } ) ) );` ) ) ).toEqual( [] );

		const revisions = ( await run( 'list-revisions', { post_id: postId } ) ).body;
		expect( revisions.length ).toBeGreaterThanOrEqual( 3 );
		expect( revisions[ 0 ] ).toMatchObject( { author: 'admin', autosave: false, blocks: 4 } );

		const deleted = ( await run( 'find-deleted', { post_id: postId } ) ).body;
		expect( deleted.find( ( item ) => item.text === 'Old closing line that someone deleted.' ) ).toMatchObject( { path: [ 4 ], name: 'core/paragraph', in_current: false } );
		expect( deleted.find( ( item ) => item.text === 'Inner note: bake at 200C.' ) ).toMatchObject( { path: [ 3, 0 ] } );
		expect( ( await run( 'find-text', { post_id: postId, text: 'closing line' } ) ).body[ 0 ].in_current ).toBe( false );

		expect( content() ).toBe( before );
	} );

	test( 'restores a block nested inside a group', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR nested' );
		await openEditor( page, postId );
		const clientId = await page.evaluate( () => window.wp.data.select( 'core/block-editor' ).getBlocks()[ 3 ].innerBlocks[ 0 ].clientId );

		const modal = await openBlockModal( page, clientId );
		const best = modal.locator( '.axle-block-restore-card' ).first();
		await expect( best.locator( '.axle-block-restore-badge' ) ).toHaveText( 'Best match' );
		await expect( best ).toContainText( 'Inner note: bake at 200C.' );
		await best.getByRole( 'button', { name: 'Replace current block' } ).click();

		expect( ( await blocksNow( page ) )[ 3 ] ).toBe( 'Inner note: bake at 200C.' );
	} );

	test( 'finds deleted text across revisions and jumps to it', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR search' );
		await openEditor( page, postId );

		const modal = await openPostModal( page );
		await modal.getByRole( 'searchbox', { name: 'Find text in old revisions' } ).fill( 'closing line' );

		const result = modal.locator( '.axle-block-restore-result' );
		await expect( result ).toHaveCount( 1 );
		await expect( result.locator( 'mark' ) ).toHaveText( 'closing line' );
		await expect( result.locator( '.axle-block-restore-result__meta' ) ).toContainText( 'Paragraph in 2 revisions' );

		await result.getByRole( 'button', { name: 'Show in revision' } ).click();
		const focused = modal.locator( '.axle-block-restore-card.is-focused' );
		await expect( focused ).toContainText( 'Old closing line that someone deleted.' );
		await expect( focused.locator( 'mark' ) ).toHaveText( 'Old closing line that someone deleted.' );
	} );

	test( 'lists revisions with author and differences, navigable with the arrow keys', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR list' );
		await openEditor( page, postId );

		const modal = await openPostModal( page );
		const options = modal.getByRole( 'option' );
		await expect( options ).toHaveCount( 3 );
		await expect( options.nth( 0 ) ).toContainText( 'admin' );
		await expect( options.nth( 0 ) ).toContainText( 'Same as now' );
		await expect( options.nth( 1 ) ).toContainText( '3 differences' );
		await expect( options.nth( 2 ) ).toContainText( '4 differences' );

		await expect( options.nth( 1 ) ).toHaveAttribute( 'aria-selected', 'true' );
		// Only the selected revision is in the tab order, and the arrow keys move the focus with it.
		await expect( options.nth( 1 ) ).toHaveAttribute( 'tabindex', '0' );
		await expect( options.nth( 0 ) ).toHaveAttribute( 'tabindex', '-1' );
		await options.nth( 1 ).focus();
		await page.keyboard.press( 'ArrowDown' );
		await expect( options.nth( 2 ) ).toHaveAttribute( 'aria-selected', 'true' );
		await expect( options.nth( 2 ) ).toBeFocused();
		await page.keyboard.press( 'Home' );
		await expect( options.nth( 0 ) ).toBeFocused();
		await page.keyboard.press( 'End' );
		await expect( options.nth( 2 ) ).toBeFocused();
		await page.keyboard.press( 'ArrowDown' );
		await expect( modal.locator( '.axle-block-restore-summary' ) ).toContainText( '5 blocks in this revision' );
	} );
} );
