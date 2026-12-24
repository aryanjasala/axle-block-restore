// The "Works well with" line at the bottom of the restore window.
const { test, expect, openEditor } = require( './utils' );
const { createPost, openPostModal } = require( './helpers' );

test.describe( 'Works well with', () => {
	test( 'the restore window names the plugin it works with', async ( { page, rest } ) => {
		const postId = await createPost( rest, 'ABR works with' );
		await openEditor( page, postId );
		const modal = await openPostModal( page );

		const line = modal.locator( '.axle-block-restore-works-with' );
		await expect( line ).toContainText( 'Works well with Activity Log with Undo' );
		await expect( line ).toContainText( ': a saved restore gets an Undo.' );
		await expect( line.getByRole( 'link', { name: /Activity Log with Undo/ } ) ).toHaveAttribute( 'href', 'https://axlewp.com/plugins/activity-log-with-undo/' );
	} );
} );
