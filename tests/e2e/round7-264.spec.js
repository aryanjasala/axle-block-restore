// Unsaved work reminder: opt in on the profile, and the daily run lists autosaves that are old enough.
const { test, expect, wp, wpEval } = require( './utils' );
const { p, createPost } = require( './helpers' );

const stamp = () => String( Date.now() ).slice( -7 );

function oldAutosaveAs( userId, postId, text ) {
	const content = Buffer.from( p( text ) ).toString( 'base64' );
	// Core drops an autosave that is not newer than the post, so wait, then make it two days old.
	wpEval( `sleep( 2 ); wp_set_current_user( ${ userId } ); $id = wp_create_post_autosave( array( 'post_ID' => ${ postId }, 'post_title' => get_the_title( ${ postId } ), 'post_content' => base64_decode( '${ content }' ), 'post_type' => 'post' ) ); global $wpdb; $old = gmdate( 'Y-m-d H:i:s', time() - 2 * DAY_IN_SECONDS ); $wpdb->update( $wpdb->posts, array( 'post_modified_gmt' => $old, 'post_modified' => $old ), array( 'ID' => $id ) ); $wpdb->update( $wpdb->posts, array( 'post_modified_gmt' => gmdate( 'Y-m-d H:i:s', time() - 5 * DAY_IN_SECONDS ) ), array( 'ID' => ${ postId } ) );` );
}

test.describe( 'Axle Block Restore: unsaved work reminder', () => {
	test( 'the profile has the opt in, and the choice is saved', async ( { page } ) => {
		await page.goto( '/wp-admin/profile.php' );
		const box = page.getByLabel( 'Email me when I leave unsaved work on a post' );
		await expect( box ).not.toBeChecked();
		await box.check();
		await page.getByRole( 'button', { name: 'Update Profile' } ).click();
		await expect( page.getByLabel( 'Email me when I leave unsaved work on a post' ) ).toBeChecked();
		expect( wpEval( "echo get_user_meta( 1, 'axle_block_restore_reminders', true );" ) ).toBe( '1' );
		wp( 'user', 'meta', 'delete', '1', 'axle_block_restore_reminders' );
	} );

	test( 'only a person who opted in is listed, with their own old autosave', async ( { rest } ) => {
		const maria = wp( 'user', 'create', 'mariar' + stamp(), `mariar${ stamp() }@example.com`, '--role=editor', '--display_name=Maria Reminder', '--user_pass=abr-pass-123', '--porcelain' );
		try {
			const postId = await createPost( rest, 'ABR reminder ' + stamp() );
			oldAutosaveAs( maria, postId, 'Maria left this behind on Tuesday.' );

			const before = JSON.parse( wp( 'axle-block-restore', 'remind', '--dry-run', '--format=json' ) );
			expect( before.map( ( row ) => Number( row.user_id ) ) ).not.toContain( Number( maria ) );

			wp( 'user', 'meta', 'update', maria, 'axle_block_restore_reminders', '1' );
			const after = JSON.parse( wp( 'axle-block-restore', 'remind', '--dry-run', '--format=json' ) );
			const mine = after.find( ( row ) => Number( row.user_id ) === Number( maria ) );
			expect( mine.posts.split( ',' ).map( Number ) ).toContain( postId );
			expect( mine.sent ).toBe( 'no' );
		} finally {
			wp( 'user', 'delete', maria, '--yes', '--reassign=1' );
		}
	} );

	test( 'the personal data tools know the choice', async () => {
		const maria = wp( 'user', 'create', 'mariap' + stamp(), `mariap${ stamp() }@example.com`, '--role=editor', '--user_pass=abr-pass-123', '--porcelain' );
		try {
			wp( 'user', 'meta', 'update', maria, 'axle_block_restore_reminders', '1' );
			const email = wp( 'user', 'get', maria, '--field=user_email' );
			const exported = JSON.parse( wpEval( `echo wp_json_encode( apply_filters( 'wp_privacy_personal_data_exporters', array() )['axle-block-restore']['callback']( '${ email }' ) );` ) );
			expect( exported.data[ 0 ].data[ 0 ].value ).toBe( 'Yes' );
			wpEval( `apply_filters( 'wp_privacy_personal_data_erasers', array() )['axle-block-restore']['callback']( '${ email }' );` );
			expect( wpEval( `echo metadata_exists( 'user', ${ maria }, 'axle_block_restore_reminders' ) ? 'yes' : 'no';` ) ).toBe( 'no' );
		} finally {
			wp( 'user', 'delete', maria, '--yes', '--reassign=1' );
		}
	} );
} );
