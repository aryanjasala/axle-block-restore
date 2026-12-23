<?php
/**
 * Privacy for the unsaved work reminder: policy text, exporter and eraser.
 *
 * The reminder stores two things per person: whether they opted in, and which autosaves they were told about.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Registers the privacy tools of the reminder.
 */
final class RemindersPrivacy implements Service {

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_filter( 'wp_privacy_personal_data_exporters', array( $this, 'add_exporter' ) );
		add_filter( 'wp_privacy_personal_data_erasers', array( $this, 'add_eraser' ) );
		add_action( 'admin_init', array( $this, 'add_policy_text' ) );
	}

	/**
	 * Registers the exporter.
	 *
	 * @param array $exporters Exporters.
	 * @return array
	 */
	public function add_exporter( $exporters ) {
		$exporters['axle-block-restore'] = array(
			'exporter_friendly_name' => __( 'Axle Block Restore reminders', 'axle-block-restore' ),
			'callback'               => array( $this, 'export' ),
		);

		return $exporters;
	}

	/**
	 * Registers the eraser.
	 *
	 * @param array $erasers Erasers.
	 * @return array
	 */
	public function add_eraser( $erasers ) {
		$erasers['axle-block-restore'] = array(
			'eraser_friendly_name' => __( 'Axle Block Restore reminders', 'axle-block-restore' ),
			'callback'             => array( $this, 'erase' ),
		);

		return $erasers;
	}

	/**
	 * Exports the choice and the list of autosaves the person was told about.
	 *
	 * @param string $email Email address of the person.
	 * @return array{data:array,done:bool}
	 */
	public function export( $email ): array {
		$user = get_user_by( 'email', (string) $email );
		$data = array();
		if ( $user ) {
			$choice = get_user_meta( $user->ID, Reminders::META_OPTIN, true );
			$sent   = Reminders::sent( (int) $user->ID );
			if ( '' !== $choice || $sent ) {
				$items = array(
					array(
						'name'  => __( 'Email me when I leave unsaved work', 'axle-block-restore' ),
						'value' => '1' === (string) $choice ? __( 'Yes', 'axle-block-restore' ) : ( '0' === (string) $choice ? __( 'No', 'axle-block-restore' ) : __( 'Not chosen', 'axle-block-restore' ) ),
					),
				);
				foreach ( $sent as $post_id => $when ) {
					$items[] = array(
						/* translators: %d: post ID. */
						'name'  => sprintf( __( 'Reminded about post %d', 'axle-block-restore' ), (int) $post_id ),
						'value' => $when . ' UTC',
					);
				}
				$data[] = array(
					'group_id'          => 'axle-block-restore-reminders',
					'group_label'       => __( 'Unsaved work reminders', 'axle-block-restore' ),
					'group_description' => __( 'Your choice about reminders, and the posts you were reminded about.', 'axle-block-restore' ),
					'item_id'           => 'axle-block-restore-reminders-' . $user->ID,
					'data'              => $items,
				);
			}
		}

		return array(
			'data' => $data,
			'done' => true,
		);
	}

	/**
	 * Erases the choice and the list.
	 *
	 * @param string $email Email address of the person.
	 * @return array{items_removed:bool,items_retained:bool,messages:string[],done:bool}
	 */
	public function erase( $email ): array {
		$user    = get_user_by( 'email', (string) $email );
		$removed = false;
		if ( $user ) {
			foreach ( array( Reminders::META_OPTIN, Reminders::sent_key() ) as $key ) {
				if ( metadata_exists( 'user', $user->ID, $key ) ) {
					delete_user_meta( $user->ID, $key );
					$removed = true;
				}
			}
		}

		return array(
			'items_removed'  => $removed,
			'items_retained' => false,
			'messages'       => array(),
			'done'           => true,
		);
	}

	/**
	 * Adds a suggestion to the privacy policy guide.
	 */
	public function add_policy_text(): void {
		if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
			return;
		}

		wp_add_privacy_policy_content(
			'Axle Block Restore',
			wp_kses_post(
				'<p class="privacy-policy-tutorial">' . __( 'If a person turns on the unsaved work reminder in their profile, the plugin stores that choice and the IDs of the posts it reminded them about, with the time of the autosave. It emails the person at their account address. Nothing is sent to anyone else, and no outside service is used.', 'axle-block-restore' ) . '</p>'
				. '<p><strong class="privacy-policy-tutorial">' . __( 'Suggested text:', 'axle-block-restore' ) . '</strong> ' . __( 'If you ask for reminders about unsaved work, we keep your choice and the posts we reminded you about, and we email you at your account address. You can turn the reminder off in your profile.', 'axle-block-restore' ) . '</p>'
			)
		);
	}
}
