<?php
/**
 * Tests that the "every anchor" lookup does not match other posts.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Anchors;
use Brain\Monkey\Functions;

final class AnchorsLookupTest extends TestCase {

	public function test_the_pattern_for_post_12_does_not_match_posts_112_or_512(): void {
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		\WP_Query::$queue[] = array( 'posts' => array() );

		Anchors::links_to( 12 );

		$pattern = '/' . \WP_Query::$made[0]['meta_query'][0]['value'] . '/';
		$this->assertSame( 1, preg_match( $pattern, '12#plans' ) );
		$this->assertSame( 0, preg_match( $pattern, '112#plans' ) );
		$this->assertSame( 0, preg_match( $pattern, '512#plans' ) );
		$this->assertSame( 0, preg_match( $pattern, '120#plans' ) );
	}
}
