<?php
/**
 * Tests that the history parses one revision at a time.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Timeline;
use Brain\Monkey\Functions;

final class TimelineLazyParseTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'serialize_block' )->alias(
			static function ( $block ) {
				return serialize( $block );
			}
		);
		Functions\when( 'wp_json_encode' )->alias(
			static function ( $value ) {
				return serialize( $value );
			}
		);
		Functions\when( 'wp_strip_all_tags' )->alias(
			static function ( $text ) {
				return trim( strip_tags( (string) $text ) );
			}
		);
	}

	private function para( string $text ): array {
		return array(
			'blockName'    => 'core/paragraph',
			'attrs'        => array(),
			'innerBlocks'  => array(),
			'innerHTML'    => '<p>' . $text . '</p>',
			'innerContent' => array( '<p>' . $text . '</p>' ),
		);
	}

	public function test_revisions_given_as_markup_are_parsed_in_order_and_match(): void {
		$parsed = array();
		Functions\when( 'parse_blocks' )->alias(
			function ( $content ) use ( &$parsed ) {
				$parsed[] = $content;
				return array( $this->para( $content ) );
			}
		);
		$revision = static function ( int $id, string $content ): array {
			return array(
				'id'       => $id,
				'date'     => '2026-11-01T10:00:00+00:00',
				'author'   => 'Sam',
				'autosave' => false,
				'content'  => $content,
			);
		};

		$history = Timeline::build(
			array( $this->para( 'Our plan costs fifteen dollars a month' ) ),
			array( 0 ),
			array(
				$revision( 3, 'Our plan costs twelve dollars a month' ),
				$revision( 2, 'Our plan costs ten dollars a month' ),
			)
		);

		$this->assertSame( array( 'Our plan costs twelve dollars a month', 'Our plan costs ten dollars a month' ), $parsed );
		$this->assertSame( 2, $history['revisions_checked'] );
		$this->assertSame( 3, $history['entries'][1]['revision_id'] );
		$this->assertSame( 'Sam', $history['entries'][1]['author'] );
	}
}
