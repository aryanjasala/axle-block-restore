<?php
/**
 * Tests for footnotes that come back with a restored block.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Footnotes;
use Brain\Monkey\Actions;
use Brain\Monkey\Filters;
use Brain\Monkey\Functions;

final class FootnotesTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'wp_json_encode' )->alias( 'json_encode' );
		Functions\when( 'wp_kses_post' )->returnArg();
		Functions\when( 'sanitize_key' )->alias(
			static function ( $key ) {
				return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $key ) );
			}
		);
		Functions\when( 'wp_parse_list' )->alias(
			static function ( $list ) {
				return is_array( $list ) ? $list : preg_split( '/[\s,]+/', (string) $list, -1, PREG_SPLIT_NO_EMPTY );
			}
		);
		Functions\when( 'wp_list_pluck' )->alias(
			static function ( $list, $field ) {
				return array_column( $list, $field );
			}
		);
	}

	private function notes( array $pairs ): string {
		$out = array();
		foreach ( $pairs as $id => $content ) {
			$out[] = array(
				'content' => $content,
				'id'      => $id,
			);
		}

		return (string) wp_json_encode( $out );
	}

	public function test_ids_are_read_in_order_once(): void {
		$markup = '<p>A<sup data-fn="one" class="fn">1</sup>B<sup data-fn="two">2</sup><sup data-fn="one">3</sup></p>';

		$this->assertSame( array( 'one', 'two' ), Footnotes::ids_in( $markup ) );
		$this->assertSame( array(), Footnotes::ids_in( '<p>Plain</p>' ) );
	}

	public function test_the_ids_a_request_carries_are_cleaned_and_capped(): void {
		$raw = array_merge( array( 'Good-1', '<b>bad</b>', '' ), array_map( 'strval', range( 1, 150 ) ) );

		$clean = Footnotes::clean_ids( $raw );

		$this->assertSame( 'good-1', $clean[0] );
		$this->assertSame( 'bbadb', $clean[1] );
		$this->assertCount( 100, $clean );
	}

	public function test_find_reads_only_the_notes_asked_for_from_the_revision(): void {
		Functions\expect( 'get_post_meta' )->once()->with( 90, 'footnotes', true )->andReturn( $this->notes( array( 'one' => 'First', 'two' => 'Second', 'three' => 'Third' ) ) );

		$found = Footnotes::find( 7, 90, array( 'one', 'three' ) );

		$this->assertSame(
			array(
				array(
					'id'      => 'one',
					'content' => 'First',
				),
				array(
					'id'      => 'three',
					'content' => 'Third',
				),
			),
			$found
		);
	}

	public function test_revision_zero_reads_the_post_itself(): void {
		Functions\expect( 'get_post_meta' )->once()->with( 7, 'footnotes', true )->andReturn( $this->notes( array( 'one' => 'First' ) ) );

		$this->assertCount( 1, Footnotes::find( 7, 0, array( 'one' ) ) );
	}

	public function test_no_ids_means_no_lookup(): void {
		Functions\expect( 'get_post_meta' )->never();

		$this->assertSame( array(), Footnotes::find( 7, 90, array() ) );
	}

	public function test_a_filter_can_change_the_notes(): void {
		Functions\when( 'get_post_meta' )->justReturn( $this->notes( array( 'one' => 'First' ) ) );
		Filters\expectApplied( 'axle_block_restore_footnotes' )->once()->andReturn( array() );

		$this->assertSame( array(), Footnotes::find( 7, 90, array( 'one' ) ) );
	}

	public function test_merge_adds_missing_notes_and_never_changes_one_the_post_has(): void {
		$merged = Footnotes::merge(
			$this->notes( array( 'one' => 'Edited today' ) ),
			array(
				array(
					'id'      => 'one',
					'content' => 'Old',
				),
				array(
					'id'      => 'two',
					'content' => 'Second',
				),
			)
		);

		$this->assertSame( array( 'two' ), wp_list_pluck( $merged['added'], 'id' ) );
		$this->assertSame( 'Edited today', json_decode( $merged['json'], true )[0]['content'] );
		$this->assertCount( 2, json_decode( $merged['json'], true ) );
	}

	public function test_an_empty_note_the_editor_made_takes_the_text(): void {
		$merged = Footnotes::merge(
			$this->notes( array( 'one' => '' ) ),
			array(
				array(
					'id'      => 'one',
					'content' => 'Old',
				),
				array(
					'id'      => 'two',
					'content' => '  ',
				),
			)
		);

		$this->assertSame( array( 'one' ), wp_list_pluck( $merged['added'], 'id' ) );
		$this->assertSame( 'Old', json_decode( $merged['json'], true )[0]['content'] );
		$this->assertCount( 1, json_decode( $merged['json'], true ) );
	}

	public function test_bring_back_saves_the_missing_notes_and_fires_the_action(): void {
		Functions\when( 'get_post' )->justReturn( new \WP_Post( array( 'ID' => 7 ) ) );
		Functions\when( 'registered_meta_key_exists' )->justReturn( true );
		Functions\when( 'wp_slash' )->returnArg();
		Functions\when( 'get_post_meta' )->alias(
			function ( $id ) {
				return 90 === $id ? $this->notes( array( 'one' => 'First' ) ) : '';
			}
		);
		Functions\expect( 'update_post_meta' )->once()->with( 7, 'footnotes', '[{"id":"one","content":"First"}]' );
		Actions\expectDone( 'axle_block_restore_footnotes_restored' )->once();

		$added = Footnotes::bring_back( 7, 7, 90, '<p><sup data-fn="one">1</sup></p>' );

		$this->assertCount( 1, $added );
	}

	public function test_a_post_type_without_footnotes_is_left_alone(): void {
		Functions\when( 'get_post' )->justReturn( new \WP_Post( array( 'ID' => 7 ) ) );
		Functions\when( 'registered_meta_key_exists' )->justReturn( false );
		Functions\expect( 'update_post_meta' )->never();

		$this->assertSame( array(), Footnotes::bring_back( 7, 7, 90, '<sup data-fn="one">1</sup>' ) );
	}

	public function test_a_site_can_turn_it_off(): void {
		Functions\when( 'registered_meta_key_exists' )->justReturn( true );
		Filters\expectApplied( 'axle_block_restore_footnotes_enabled' )->once()->andReturn( false );

		$this->assertFalse( Footnotes::enabled_for( 'post' ) );
	}
}
