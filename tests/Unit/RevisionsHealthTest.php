<?php
/**
 * Tests for the Site Health test about revisions.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Health\Revisions;
use Brain\Monkey\Functions;

final class RevisionsHealthTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'get_post_types' )->justReturn(
			array(
				'post' => 'post',
				'page' => 'page',
			)
		);
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'get_post_type_object' )->alias(
			static function ( $type ) {
				return (object) array( 'labels' => (object) array( 'name' => ucfirst( $type ) . 's' ) );
			}
		);
	}

	public function test_good_when_every_post_type_keeps_revisions(): void {
		Functions\when( 'wp_revisions_to_keep' )->justReturn( -1 );

		$result = ( new Revisions() )->test();

		$this->assertSame( 'good', $result['status'] );
		$this->assertSame( Revisions::TEST, $result['test'] );
	}

	public function test_recommended_and_names_the_post_types_that_keep_none(): void {
		Functions\when( 'wp_revisions_to_keep' )->alias(
			static function ( $post ) {
				return 'page' === $post->post_type ? 0 : 10;
			}
		);

		$result = ( new Revisions() )->test();

		$this->assertSame( 'recommended', $result['status'] );
		$this->assertStringContainsString( 'Pages', $result['description'] );
		$this->assertStringNotContainsString( 'Posts', $result['description'] );
	}

	public function test_adds_one_direct_test(): void {
		$tests = ( new Revisions() )->add_test( array() );

		$this->assertArrayHasKey( Revisions::TEST, $tests['direct'] );
	}

	public function test_post_types_are_named_by_their_label_and_fall_back_to_the_slug(): void {
		Functions\when( 'get_post_types' )->justReturn( array( 'wp_block' => 'wp_block', 'gone' => 'gone' ) );
		Functions\when( 'wp_revisions_to_keep' )->justReturn( 0 );
		Functions\when( 'get_post_type_object' )->alias(
			static function ( $type ) {
				return 'wp_block' === $type ? (object) array( 'labels' => (object) array( 'name' => 'Patterns' ) ) : null;
			}
		);

		$result = ( new Revisions() )->test();

		$this->assertStringContainsString( 'Patterns, gone', $result['description'] );
		$this->assertStringNotContainsString( 'wp_block', $result['description'] );
	}
}
