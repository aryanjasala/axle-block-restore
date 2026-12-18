<?php
/**
 * Site Health test: is the index of anchor links complete.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Health;

use AryanX\Axle\BlockRestore\Anchors;
use AryanX\Axle\BlockRestore\Service;

defined( 'ABSPATH' ) || exit;

/**
 * The anchor guard answers from an index that is built in the background the first time. Until it is
 * done, the editor can miss a page that links to an anchor. A site where WP-Cron never runs stays in
 * that state, and nothing else says so.
 */
final class AnchorIndex implements Service {

	public const TEST = 'axle_block_restore_anchor_index';

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_filter( 'site_status_tests', array( $this, 'add_test' ) );
	}

	/**
	 * Adds the direct test.
	 *
	 * @param array $tests Site Health tests.
	 * @return array
	 */
	public function add_test( $tests ) {
		$tests['direct'][ self::TEST ] = array(
			'label' => __( 'Anchor links for Axle Block Restore', 'axle-block-restore' ),
			'test'  => array( $this, 'test' ),
		);

		return $tests;
	}

	/**
	 * The Site Health test: recommended while the first index is not complete.
	 *
	 * @return array Site Health result.
	 */
	public function test(): array {
		$result = array(
			'label'       => __( 'Axle Block Restore knows which pages link to an anchor', 'axle-block-restore' ),
			'status'      => 'good',
			'badge'       => array(
				'label' => __( 'Block Restore', 'axle-block-restore' ),
				'color' => 'blue',
			),
			'description' => '<p>' . esc_html__( 'The index of links that end in an anchor is complete, so the editor can say which pages link to an anchor before it is removed.', 'axle-block-restore' ) . '</p>',
			'actions'     => '',
			'test'        => self::TEST,
		);

		if ( Anchors::is_indexed() ) {
			return $result;
		}

		$result['status']      = 'recommended';
		$result['label']       = __( 'Axle Block Restore has not finished indexing links to anchors', 'axle-block-restore' );
		$result['description'] = '<p>' . esc_html__( 'The editor warns when you remove an anchor that other pages link to, using an index of those links. It is built in the background by WP-Cron, and it is not complete yet. Until it is, a page that links to an anchor can be missed.', 'axle-block-restore' ) . '</p>';
		$result['actions']     = '<p>' . esc_html__( 'Make sure WP-Cron runs, or build the index now with: wp axle-block-restore anchors-index', 'axle-block-restore' ) . '</p>';

		return $result;
	}
}
