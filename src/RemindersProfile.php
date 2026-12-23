<?php
/**
 * The opt-in for the unsaved work reminder, on a person's profile.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Adds one checkbox to the profile screen and saves it.
 */
final class RemindersProfile implements Service {

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( 'show_user_profile', array( $this, 'render' ) );
		add_action( 'edit_user_profile', array( $this, 'render' ) );
		add_action( 'personal_options_update', array( $this, 'save' ) );
		add_action( 'edit_user_profile_update', array( $this, 'save' ) );
	}

	/**
	 * Whether the profile has the box: the reminder runs, and the person can edit posts.
	 *
	 * @param int $user_id Person whose profile it is.
	 * @return bool
	 */
	private function applies( int $user_id ): bool {
		return Reminders::enabled() && user_can( $user_id, 'edit_posts' ) && current_user_can( 'edit_user', $user_id );
	}

	/**
	 * Prints the checkbox.
	 *
	 * @param \WP_User $user Person whose profile it is.
	 */
	public function render( $user ): void {
		if ( ! $this->applies( (int) $user->ID ) ) {
			return;
		}

		?>
		<h2><?php esc_html_e( 'Unsaved work', 'axle-block-restore' ); ?></h2>
		<table class="form-table" role="presentation">
			<tr>
				<th scope="row"><?php esc_html_e( 'Reminder', 'axle-block-restore' ); ?></th>
				<td>
					<input type="hidden" name="axle_block_restore_reminders_present" value="1" />
					<label for="axle_block_restore_reminders">
						<input type="checkbox" name="axle_block_restore_reminders" id="axle_block_restore_reminders" value="1" <?php checked( Reminders::wants( (int) $user->ID ) ); ?> />
						<?php esc_html_e( 'Email me when I leave unsaved work on a post', 'axle-block-restore' ); ?>
					</label>
					<p class="description"><?php esc_html_e( 'One short email a day at most, listing your own autosaves that are newer than the post and at least a day old, with a link that opens the restore window.', 'axle-block-restore' ); ?></p>
				</td>
			</tr>
		</table>
		<?php
	}

	/**
	 * Saves the checkbox. WordPress has already checked the profile form's nonce; it is checked again here.
	 *
	 * @param int $user_id Person whose profile was saved.
	 */
	public function save( $user_id ): void {
		$user_id = (int) $user_id;
		check_admin_referer( 'update-user_' . $user_id );
		if ( ! $this->applies( $user_id ) || ! isset( $_POST['axle_block_restore_reminders_present'] ) ) {
			return;
		}

		$on = isset( $_POST['axle_block_restore_reminders'] ) && '1' === sanitize_text_field( wp_unslash( $_POST['axle_block_restore_reminders'] ) );
		update_user_meta( $user_id, Reminders::META_OPTIN, $on ? '1' : '0' );
	}
}
