<?php
/**
 * Removes what Axle Block Restore stored: the anchor link index, the dead anchor result and their markers, on every site.
 *
 * @package AryanX\Axle\BlockRestore
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

/**
 * Removes the anchor link index rows, the indexing markers, the reminder choices and the scheduled events from the current site.
 */
function axle_block_restore_uninstall_site(): void {
	global $wpdb;

	delete_post_meta_by_key( '_axle_block_restore_anchor_link' );
	delete_option( 'axle_block_restore_anchors_indexed' );
	delete_option( 'axle_block_restore_anchors_cursor' );
	delete_option( 'axle_block_restore_dead_anchors' );
	delete_option( 'axle_block_restore_dead_anchors_scan' );
	wp_clear_scheduled_hook( 'axle_block_restore_index_anchors' );
	wp_clear_scheduled_hook( 'axle_block_restore_remind_unsaved' );
	delete_metadata( 'user', 0, $wpdb->get_blog_prefix() . 'axle_block_restore_reminded', '', true );
	delete_metadata( 'user', 0, 'axle_block_restore_reminders', '', true );
	wp_clear_scheduled_hook( 'axle_block_restore_scan_dead_anchors' );

	// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Uninstall only: removes the short-lived unsaved work caches.
	$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_axle_block_restore_unsaved_' ) . '%', $wpdb->esc_like( '_transient_timeout_axle_block_restore_unsaved_' ) . '%' ) );
}

if ( is_multisite() ) {
	$axle_block_restore_offset = 0;
	do {
		$axle_block_restore_sites = get_sites(
			array(
				'fields' => 'ids',
				'number' => 100,
				'offset' => $axle_block_restore_offset,
			)
		);

		foreach ( $axle_block_restore_sites as $axle_block_restore_site ) {
			switch_to_blog( $axle_block_restore_site );
			axle_block_restore_uninstall_site();
			restore_current_blog();
		}

		$axle_block_restore_offset += 100;
	} while ( $axle_block_restore_sites );
} else {
	axle_block_restore_uninstall_site();
}
