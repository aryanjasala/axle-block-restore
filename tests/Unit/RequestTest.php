<?php
/**
 * Tests for reading query arguments.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Request;
use Brain\Monkey\Functions;

final class RequestTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'wp_unslash' )->alias( 'stripslashes' );
		Functions\when( 'sanitize_text_field' )->alias(
			static function ( $text ) {
				return trim( strip_tags( (string) $text ) );
			}
		);
	}

	protected function tearDown(): void {
		$_GET = array();
		parent::tearDown();
	}

	public function test_a_value_is_unslashed_and_sanitized(): void {
		$_GET['path'] = ' 2,0<script>x</script> ';
		$_GET['note'] = 'it\\\'s';

		$this->assertSame( '2,0x', Request::text( 'path' ) );
		$this->assertSame( "it's", Request::text( 'note' ) );
	}

	public function test_a_missing_value_or_a_list_is_null(): void {
		$_GET['revision'] = array( '1', '2' );

		$this->assertNull( Request::text( 'revision' ) );
		$this->assertNull( Request::text( 'missing' ) );
	}

	public function test_all_reads_every_text_argument_and_leaves_lists_out(): void {
		$_GET = array(
			'post' => '12',
			'lang' => ' de ',
			'tags' => array( 'a', 'b' ),
		);

		$this->assertSame(
			array(
				'post' => '12',
				'lang' => 'de',
			),
			Request::all()
		);
	}
}
