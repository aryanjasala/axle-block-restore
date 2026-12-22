<?php
/**
 * Tests that the finished anchor index notices a new post type.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Anchors;
use Brain\Monkey\Functions;

final class AnchorsIndexKeyTest extends TestCase {

	private function types( array $types ): void {
		Functions\when( 'get_post_types' )->justReturn( array_combine( $types, $types ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
	}

	public function test_the_index_counts_as_done_for_the_post_types_it_was_built_for(): void {
		$this->types( array( 'post', 'page' ) );
		$this->options[ Anchors::OPTION_DONE ] = Anchors::types_key();

		$this->assertTrue( Anchors::is_indexed() );
	}

	public function test_a_post_type_added_later_makes_the_index_incomplete_again(): void {
		$this->types( array( 'post', 'page' ) );
		$this->options[ Anchors::OPTION_DONE ] = Anchors::types_key();

		$this->types( array( 'post', 'page', 'product' ) );

		$this->assertFalse( Anchors::is_indexed() );
	}

	public function test_the_order_of_the_post_types_does_not_matter(): void {
		$this->types( array( 'page', 'post' ) );
		$first = Anchors::types_key();
		$this->types( array( 'post', 'page' ) );

		$this->assertSame( $first, Anchors::types_key() );
	}

	public function test_an_index_finished_by_an_older_version_is_built_again_once(): void {
		$this->types( array( 'post', 'page' ) );
		$this->options[ Anchors::OPTION_DONE ] = 1;

		$this->assertFalse( Anchors::is_indexed() );
	}

	public function test_nothing_indexed_yet_is_not_done(): void {
		$this->types( array( 'post' ) );

		$this->assertFalse( Anchors::is_indexed() );
	}
}
