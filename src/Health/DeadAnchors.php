<?php
/**
 * Site Health test: links that jump to an anchor that is gone.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Health;

use AryanX\Axle\BlockRestore\DeadAnchors as Check;
use AryanX\Axle\BlockRestore\Service;

defined( 'ABSPATH' ) || exit;

/**
 * Names the pages that link to `#something` where the target page no longer has it.
 */
final class DeadAnchors implements Service {

	public const TEST = 'axle_block_restore_dead_anchors';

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
		if ( Check::enabled() ) {
			$tests['direct'][ self::TEST ] = array(
				'label' => __( 'Links to anchors for Axle Block Restore', 'axle-block-restore' ),
				'test'  => array( $this, 'test' ),
			);
		}

		return $tests;
	}

	/**
	 * The Site Health test: recommended when a link lands on an anchor that is gone.
	 *
	 * @return array Site Health result.
	 */
	public function test(): array {
		$result = array(
			'label'       => __( 'No link on the site jumps to an anchor that is gone', 'axle-block-restore' ),
			'status'      => 'good',
			'badge'       => array(
				'label' => __( 'Block Restore', 'axle-block-restore' ),
				'color' => 'blue',
			),
			'description' => '<p>' . esc_html__( 'Every link to an anchor on this site points at an anchor its page still has.', 'axle-block-restore' ) . '</p>',
			'actions'     => '',
			'test'        => self::TEST,
		);

		$stored = Check::stored();
		if ( ! $stored['checked_at'] ) {
			$result['label']       = __( 'Links to anchors have not been checked yet', 'axle-block-restore' );
			$result['description'] = '<p>' . esc_html__( 'The first check runs in the background once the index of links to anchors is complete.', 'axle-block-restore' ) . '</p>';

			return $result;
		}

		if ( $stored['total'] < 1 ) {
			return $result;
		}

		$list = '';
		foreach ( Check::find( 10 ) as $item ) {
			$text = sprintf(
				/* translators: 1: title of the page with the link, 2: anchor, 3: title of the page the link points at. */
				__( '%1$s links to #%2$s on %3$s', 'axle-block-restore' ),
				'' !== $item['title'] ? $item['title'] : __( '(no title)', 'axle-block-restore' ),
				$item['anchor'],
				'' !== $item['target_title'] ? $item['target_title'] : __( '(no title)', 'axle-block-restore' )
			);
			$list .= '<li>' . ( '' !== $item['edit'] ? '<a href="' . esc_url( $item['edit'] ) . '">' . esc_html( $text ) . '</a>' : esc_html( $text ) ) . '</li>';
		}

		$result['status']      = 'recommended';
		$result['label']       = __( 'Some links jump to an anchor that is gone', 'axle-block-restore' );
		$result['description'] = '<p>' . esc_html(
			sprintf(
				/* translators: %d: number of links. */
				_n( '%d link on this site points at an anchor its page no longer has, so it opens the page at the top.', '%d links on this site point at an anchor their page no longer has, so they open the page at the top.', (int) $stored['total'], 'axle-block-restore' ),
				(int) $stored['total']
			)
		) . '</p>' . ( '' !== $list ? '<ul>' . $list . '</ul>' : '' );
		$result['actions'] = '<p>' . esc_html__( 'List all of them with: wp axle-block-restore dead-anchors', 'axle-block-restore' ) . '</p>';

		return $result;
	}
}
