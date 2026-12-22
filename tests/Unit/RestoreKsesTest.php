<?php
/**
 * Tests that a restore with no signed-in user keeps the stored markup.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\BlockRevisions;
use Brain\Monkey\Functions;

final class RestoreKsesTest extends TestCase {

	/**
	 * Calls made around the update, in order.
	 *
	 * @var string[]
	 */
	private $calls = array();

	protected function setUp(): void {
		parent::setUp();
		$this->calls = array();

		$block = array(
			'blockName'    => 'core/html',
			'attrs'        => array(),
			'innerBlocks'  => array(),
			'innerHTML'    => '<iframe src="x"></iframe>',
			'innerContent' => array( '<iframe src="x"></iframe>' ),
		);
		Functions\when( 'get_post' )->justReturn( new \WP_Post( array( 'ID' => 7, 'post_type' => 'post', 'post_content' => '' ) ) );
		Functions\when( 'wp_get_post_revision' )->justReturn( new \WP_Post( array( 'ID' => 70, 'post_parent' => 7, 'post_type' => 'post', 'post_content' => 'old' ) ) );
		Functions\when( 'wp_is_post_autosave' )->justReturn( false );
		Functions\when( 'parse_blocks' )->alias(
			static function ( $content ) use ( $block ) {
				return 'old' === $content ? array( $block ) : array();
			}
		);
		Functions\when( 'serialize_blocks' )->justReturn( 'content' );
		Functions\when( 'serialize_block' )->justReturn( 'block' );
		Functions\when( 'wp_slash' )->returnArg();
		Functions\when( 'wp_get_post_revisions' )->justReturn( array() );
		Functions\when( 'is_wp_error' )->justReturn( false );
		Functions\when( 'get_post_meta' )->justReturn( '' );
		Functions\when( 'wp_check_post_lock' )->justReturn( false );
		Functions\when( 'registered_meta_key_exists' )->justReturn( false );
		Functions\when( 'wp_update_post' )->alias(
			function () {
				$this->calls[] = 'update';
				return 7;
			}
		);
		Functions\when( 'kses_remove_filters' )->alias(
			function () {
				$this->calls[] = 'remove';
			}
		);
		Functions\when( 'kses_init' )->alias(
			function () {
				$this->calls[] = 'init';
			}
		);
	}

	private function restore(): void {
		( new BlockRevisions() )->restore_block(
			array(
				'post_id'     => 7,
				'revision_id' => 70,
				'path'        => array( 0 ),
				'force'       => true,
			)
		);
	}

	public function test_with_no_user_the_content_filter_is_off_around_the_update(): void {
		Functions\when( 'get_current_user_id' )->justReturn( 0 );
		$this->restore();

		$this->assertSame( array( 'remove', 'update', 'init' ), $this->calls );
	}

	public function test_a_signed_in_user_keeps_their_content_filter(): void {
		Functions\when( 'get_current_user_id' )->justReturn( 3 );
		$this->restore();

		$this->assertSame( array( 'update' ), $this->calls );
	}
}
