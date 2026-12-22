<?php
/**
 * Tests that the Dashboard widget never prints a link that goes nowhere.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Unsaved;
use Brain\Monkey\Functions;

final class UnsavedWidgetLinkTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		$GLOBALS['wpdb'] = new class() {
			public $posts = 'wp_posts';
			public function prepare( $query, ...$args ) {
				return $query;
			}
			public function get_results( $query ) {
				return array(
					(object) array( 'ID' => 100, 'post_parent' => 7, 'post_author' => 5, 'post_date_gmt' => '2026-12-01 10:00:00', 'post_modified_gmt' => '2026-12-01 10:00:00' ),
					(object) array( 'ID' => 101, 'post_parent' => 8, 'post_author' => 5, 'post_date_gmt' => '2026-12-01 10:00:00', 'post_modified_gmt' => '2026-12-01 10:00:00' ),
				);
			}
		};
		Functions\when( 'get_transient' )->justReturn( false );
		Functions\when( 'set_transient' )->justReturn( true );
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'get_current_user_id' )->justReturn( 5 );
		Functions\when( 'current_user_can' )->justReturn( true );
		Functions\when( 'get_post_type_object' )->justReturn( (object) array( 'show_in_rest' => true, 'cap' => (object) array( 'edit_posts' => 'edit_posts', 'edit_others_posts' => 'edit_others_posts' ) ) );
		Functions\when( 'get_post' )->alias(
			static function ( $id ) {
				return new \WP_Post( array( 'ID' => $id, 'post_type' => 'post' ) );
			}
		);
		Functions\when( 'get_userdata' )->justReturn( (object) array( 'display_name' => 'Ana' ) );
		Functions\when( 'get_the_title' )->alias(
			static function ( $post ) {
				return 'Post ' . $post->ID;
			}
		);
		Functions\when( 'get_edit_post_link' )->alias(
			static function ( $id ) {
				return 7 === $id ? 'https://example.test/wp-admin/post.php?post=7&action=edit' : '';
			}
		);
		Functions\when( 'add_query_arg' )->alias(
			static function ( $args, $url ) {
				return $url . '&' . http_build_query( $args );
			}
		);
		Functions\when( 'esc_url' )->returnArg();
		Functions\when( 'human_time_diff' )->justReturn( '5 minutes' );
	}

	public function test_an_item_with_no_edit_link_stays_out_of_the_widget(): void {
		ob_start();
		( new Unsaved() )->render_widget();
		$html = (string) ob_get_clean();

		$this->assertStringContainsString( 'Post 7', $html );
		$this->assertStringNotContainsString( 'Post 8', $html );
		$this->assertStringNotContainsString( 'href=""', $html );
	}
}
