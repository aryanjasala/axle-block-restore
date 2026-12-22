<?php
/**
 * Tests that one address is resolved once while links are indexed.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Anchors;
use Brain\Monkey\Functions;

final class AnchorsAddressCacheTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'home_url' )->justReturn( 'https://example.test' );
		Functions\when( 'wp_parse_url' )->alias( 'parse_url' );
		Functions\when( 'wp_strip_all_tags' )->alias( 'strip_tags' );
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'wp_is_post_revision' )->justReturn( false );
		Functions\when( 'wp_is_post_autosave' )->justReturn( false );
		Functions\when( 'delete_post_meta' )->justReturn( true );
		Functions\when( 'add_post_meta' )->justReturn( true );
	}

	public function test_the_same_address_is_looked_up_once_in_a_request(): void {
		Functions\expect( 'url_to_postid' )->once()->with( '/pricing/' )->andReturn( 21 );
		$content = '<a href="/pricing/#plans">1</a><a href="/pricing/#faq">2</a>';

		$this->assertSame( array( '21#plans', '21#faq' ), Anchors::links_in( $content, 7 ) );
		$this->assertSame( array( '21#team' ), Anchors::links_in( '<a href="/pricing/#team">3</a>', 8 ) );
	}

	public function test_a_save_starts_with_an_empty_list(): void {
		$rows = array();
		Functions\when( 'add_post_meta' )->alias(
			static function ( $id, $key, $value ) use ( &$rows ) {
				$rows[] = $value;
				return true;
			}
		);
		Functions\expect( 'url_to_postid' )->twice()->with( '/pricing/' )->andReturnValues( array( 21, 22 ) );
		$post = new \WP_Post( array( 'ID' => 7, 'post_content' => '<a href="/pricing/#plans">1</a>' ) );

		( new Anchors() )->on_save( 7, $post );
		( new Anchors() )->on_save( 7, $post );

		$this->assertSame( array( '21#plans', '22#plans' ), $rows );
	}
}
