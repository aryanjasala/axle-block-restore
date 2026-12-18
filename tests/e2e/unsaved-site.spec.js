// Unsaved work across the site: the Dashboard widget, the REST route and the WP-CLI command.
const { test, expect, logInAs, wp, wpEval, expectNoSeriousA11yViolations } = require( './utils' );
const { p, createPost } = require( './helpers' );

const UNSAVED = 'Maria unsaved paragraph about proofing overnight.';
const stamp = () => String( Date.now() ).slice( -7 );
const titled = ( label ) => `${ label } ${ stamp() }`;

function autosaveAs( userId, postId, text ) {
	const content = Buffer.from( p( 'Intro about baking bread.' ) + '\n\n' + p( text ) ).toString( 'base64' );
	// Core drops an autosave that is not newer than the post, so make it newer.
	wpEval( `sleep( 2 ); wp_set_current_user( ${ userId } ); wp_create_post_autosave( array( 'post_ID' => ${ postId }, 'post_title' => get_the_title( ${ postId } ), 'post_content' => base64_decode( '${ content }' ), 'post_type' => 'post' ) );` );
}

test.describe( 'Axle Block Restore: unsaved work on the Dashboard', () => {
	test( 'lists a colleague\'s autosave with who and when, and the link opens the restore window on it', async ( { page, rest } ) => {
		const maria = wp( 'user', 'create', 'mariad' + stamp(), `mariad${ stamp() }@example.com`, '--role=editor', '--display_name=Maria Dashboard', '--user_pass=abr-pass-123', '--porcelain' );
		try {
			const title = titled( 'ABR dashboard unsaved' );
			const postId = await createPost( rest, title );
			autosaveAs( maria, postId, UNSAVED );

			await page.goto( '/wp-admin/index.php' );
			const widget = page.locator( '#axle_block_restore_unsaved' );
			await expect( widget.getByRole( 'heading', { name: 'Unsaved work' } ) ).toBeVisible();
			const row = widget.locator( 'li', { hasText: title } );
			await expect( row ).toContainText( 'Maria Dashboard' );
			await expect( row ).toContainText( 'ago' );
			await expectNoSeriousA11yViolations( page, { include: [ '#axle_block_restore_unsaved' ] } );

			// REST and WP-CLI list the same post.
			const listed = await rest( 'GET', '/axle-block-restore/v1/unsaved' );
			expect( listed.status ).toBe( 200 );
			expect( listed.body.map( ( item ) => item.post_id ) ).toContain( postId );
			const cli = JSON.parse( wp( 'axle-block-restore', 'unsaved', '--format=json' ) );
			expect( cli.map( ( item ) => Number( item.post_id ) ) ).toContain( postId );

			await row.getByRole( 'link', { name: title } ).click();
			await page.waitForURL( /post\.php\?post=\d+&action=edit/ );
			await page.waitForFunction( () => window.wp && window.wp.data && window.wp.data.select( 'core/editor' ) && window.wp.data.select( 'core/editor' ).getCurrentPostId() );
			const modal = page.getByRole( 'dialog', { name: /^(Restore this .* from a revision|Restore blocks from a revision)$/ } );
			await expect( modal ).toBeVisible();
			await expect( modal.getByRole( 'group', { name: 'Unsaved work from other people' } ) ).toBeVisible();
		} finally {
			wp( 'user', 'delete', maria, '--yes', '--reassign=1' );
		}
	} );

	test( 'a person who may not edit other people\'s posts sees no name, title or count of their work', async ( { browser, rest } ) => {
		const login = 'abrcontribd' + stamp();
		const contributor = wp( 'user', 'create', login, `${ login }@example.com`, '--role=contributor', '--user_pass=abr-pass-123', '--porcelain' );
		const maria = wp( 'user', 'create', 'mariae' + stamp(), `mariae${ stamp() }@example.com`, '--role=editor', '--display_name=Maria Secret', '--user_pass=abr-pass-123', '--porcelain' );
		try {
			const postId = await createPost( rest, 'ABR secret title ' + stamp() );
			autosaveAs( maria, postId, UNSAVED );

			const { context, page } = await logInAs( browser, login, 'abr-pass-123' );
			try {
				await page.goto( '/wp-admin/index.php' );
				const widget = page.locator( '#axle_block_restore_unsaved' );
				await expect( widget ).toContainText( 'Nothing is waiting' );
				await expect( widget ).not.toContainText( 'Maria' );
				await expect( widget ).not.toContainText( 'secret title' );
			} finally {
				await context.close();
			}
			expect( wpEval( `wp_set_current_user( ${ contributor } ); echo count( AryanX\\Axle\\BlockRestore\\Unsaved::find() );` ) ).toBe( '0' );
			// The admin's own list holds the admin's work only: Maria's post is not in it.
			const own = JSON.parse( wpEval( `wp_set_current_user( 1 ); echo wp_json_encode( wp_list_pluck( AryanX\\Axle\\BlockRestore\\Unsaved::find( 0, true ), 'post_id' ) );` ) );
			expect( own ).not.toContain( postId );
		} finally {
			wp( 'user', 'delete', maria, '--yes', '--reassign=1' );
			wp( 'user', 'delete', contributor, '--yes', '--reassign=1' );
		}
	} );
} );
