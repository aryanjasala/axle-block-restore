<?php
/**
 * Tests that an autosave is dated by its last write.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Autosaves;
use Brain\Monkey\Functions;

final class AutosaveDateTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'get_current_user_id' )->justReturn( 5 );
		Functions\when( 'wp_is_post_autosave' )->justReturn( 7 );
		Functions\when( 'current_user_can' )->justReturn( true );
		Functions\when( 'get_post_type_object' )->justReturn(
			(object) array(
				'show_in_rest' => true,
				'cap'          => (object) array(
					'edit_posts'        => 'edit_posts',
					'edit_others_posts' => 'edit_others_posts',
				),
			)
		);
		Functions\when( 'get_post' )->justReturn( new \WP_Post( array( 'ID' => 7, 'post_type' => 'post', 'post_modified_gmt' => '2026-11-01 08:00:00' ) ) );
		Functions\when( 'get_userdata' )->justReturn( (object) array( 'display_name' => 'Maria' ) );
	}

	private function list_for( string $created, string $modified ): array {
		Functions\when( 'get_posts' )->justReturn(
			array(
				new \WP_Post(
					array(
						'ID'                => 79,
						'post_type'         => 'revision',
						'post_parent'       => 7,
						'post_author'       => 9,
						'post_date_gmt'     => $created,
						'post_modified_gmt' => $modified,
						'post_content'      => 'x',
					)
				),
			)
		);

		return Autosaves::for_post( 7 );
	}

	public function test_the_date_is_the_last_write_not_the_first(): void {
		$items = $this->list_for( '2026-11-02 09:00:00', '2026-11-05 09:30:00' );

		$this->assertSame( '2026-11-05 09:30:00', $items[0]['date_gmt'] );
	}

	public function test_an_empty_modified_date_falls_back_to_the_first_write(): void {
		$items = $this->list_for( '2026-11-02 09:00:00', '0000-00-00 00:00:00' );

		$this->assertSame( '2026-11-02 09:00:00', $items[0]['date_gmt'] );
	}
}
