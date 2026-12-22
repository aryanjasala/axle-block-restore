<?php
/**
 * Tests for the site-wide list of unsaved work: who sees which autosave.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Unsaved;
use Brain\Monkey\Actions;
use Brain\Monkey\Filters;
use Brain\Monkey\Functions;

final class UnsavedTest extends TestCase {

	/**
	 * Rows the fake database returns.
	 *
	 * @var object[]
	 */
	private $rows = array();

	/**
	 * Fake transient store.
	 *
	 * @var array
	 */
	private $transients = array();

	protected function setUp(): void {
		parent::setUp();
		$this->rows       = array();
		$this->transients = array();
		$rows             = &$this->rows;
		$store            = &$this->transients;
		Functions\when( 'get_transient' )->alias(
			static function ( $key ) use ( &$store ) {
				return $store[ $key ] ?? false;
			}
		);
		Functions\when( 'set_transient' )->alias(
			static function ( $key, $value ) use ( &$store ) {
				$store[ $key ] = $value;
				return true;
			}
		);
		Functions\when( 'delete_transient' )->alias(
			static function ( $key ) use ( &$store ) {
				unset( $store[ $key ] );
				return true;
			}
		);
		$GLOBALS['wpdb'] = new class( $rows ) {
			public $posts = 'wp_posts';
			private $rows;
			public $query = '';
			public $reads = 0;
			public function __construct( &$rows ) {
				$this->rows = &$rows;
			}
			public function prepare( $query, ...$args ) {
				$this->query = vsprintf( str_replace( '%s', "'%s'", $query ), $args );
				return $this->query;
			}
			public function get_results( $query ) {
				++$this->reads;
				return $this->rows;
			}
		};
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'get_current_user_id' )->justReturn( 5 );
		Functions\when( 'get_post_type_object' )->justReturn( (object) array( 'show_in_rest' => true, 'cap' => (object) array( 'edit_posts' => 'edit_posts', 'edit_others_posts' => 'edit_others_posts' ) ) );
		Functions\when( 'get_post' )->alias(
			static function ( $id ) {
				return new \WP_Post( array( 'ID' => $id, 'post_type' => 'post' ) );
			}
		);
		Functions\when( 'get_userdata' )->alias(
			static function ( $id ) {
				return (object) array( 'display_name' => 'User ' . $id );
			}
		);
		Functions\when( 'get_the_title' )->alias(
			static function ( $post ) {
				return 'Post ' . $post->ID;
			}
		);
		Functions\when( 'get_edit_post_link' )->alias(
			static function ( $id ) {
				return 'https://example.test/wp-admin/post.php?post=' . $id . '&action=edit';
			}
		);
		Functions\when( 'add_query_arg' )->alias(
			static function ( $args, $url ) {
				return $url . '&' . http_build_query( $args );
			}
		);
	}

	private function row( int $id, int $parent, int $author, string $when = '2026-12-01 10:00:00' ): object {
		return (object) array(
			'ID'                => $id,
			'post_parent'       => $parent,
			'post_author'       => $author,
			'post_date_gmt'     => $when,
			'post_modified_gmt' => $when,
		);
	}

	private function user_can( array $caps ): void {
		Functions\when( 'current_user_can' )->alias(
			static function ( $cap ) use ( $caps ) {
				return in_array( $cap, $caps, true );
			}
		);
	}

	public function test_a_person_sees_their_own_unsaved_work_on_posts_they_may_edit(): void {
		$this->rows = array( $this->row( 100, 7, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );

		$items = Unsaved::find();

		$this->assertCount( 1, $items );
		$this->assertTrue( $items[0]['own'] );
		$this->assertSame( 'Post 7', $items[0]['title'] );
		$this->assertStringContainsString( 'axle-block-restore=history&revision=100', $items[0]['link'] );
	}

	public function test_somebody_elses_autosave_needs_the_capability_for_other_peoples_autosaves(): void {
		$this->rows = array( $this->row( 100, 7, 9 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );

		$this->assertSame( array(), Unsaved::find() );

		$this->user_can( array( 'edit_posts', 'edit_post', 'edit_others_posts' ) );
		$items = Unsaved::find();

		$this->assertCount( 1, $items );
		$this->assertFalse( $items[0]['own'] );
		$this->assertSame( 'User 9', $items[0]['author'] );
	}

	public function test_a_post_the_person_cannot_edit_is_not_named(): void {
		$this->rows = array( $this->row( 100, 7, 5 ) );
		$this->user_can( array( 'edit_posts' ) );

		$this->assertSame( array(), Unsaved::find() );
	}

	public function test_the_ability_asks_for_own_work_only(): void {
		$this->rows = array( $this->row( 100, 7, 9 ), $this->row( 101, 8, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post', 'edit_others_posts' ) );

		$items = Unsaved::find( 0, true );

		$this->assertCount( 1, $items );
		$this->assertSame( 8, $items[0]['post_id'] );
	}

	public function test_the_list_stops_at_the_limit(): void {
		$this->rows = array( $this->row( 100, 7, 5 ), $this->row( 101, 8, 5 ), $this->row( 102, 9, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );

		$this->assertCount( 2, Unsaved::find( 2 ) );
	}

	public function test_a_filter_sets_the_limit_and_the_days_and_the_list_filter_runs_after_the_checks(): void {
		$this->rows = array( $this->row( 100, 7, 5 ), $this->row( 101, 8, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );
		Filters\expectApplied( 'axle_block_restore_unsaved_limit' )->once()->andReturn( 1 );
		Filters\expectApplied( 'axle_block_restore_unsaved_days' )->once()->andReturn( 7 );
		Filters\expectApplied( 'axle_block_restore_unsaved' )->once()->andReturnUsing(
			static function ( $items ) {
				return $items;
			}
		);
		Actions\expectDone( 'axle_block_restore_unsaved_listed' )->once();

		$this->assertCount( 1, Unsaved::find() );
	}

	public function test_the_scan_reads_only_own_autosaves_without_the_capability_for_other_peoples(): void {
		$this->user_can( array( 'edit_posts', 'edit_post' ) );

		Unsaved::find();

		$this->assertStringContainsString( 'AND ( 1 = 0 OR', $GLOBALS['wpdb']->query );
	}

	public function test_the_scan_reads_only_own_autosaves_for_the_ability(): void {
		$this->user_can( array( 'edit_posts', 'edit_post', 'edit_others_posts' ) );

		Unsaved::find( 0, true );

		$this->assertStringContainsString( 'AND ( 1 = 0 OR', $GLOBALS['wpdb']->query );
	}

	public function test_the_scan_reads_everyones_autosaves_with_the_capability(): void {
		$this->user_can( array( 'edit_posts', 'edit_post', 'edit_others_posts' ) );

		Unsaved::find();

		$this->assertStringContainsString( 'AND ( 0 = 0 OR a.post_author = 5 )', $GLOBALS['wpdb']->query );
	}

	public function test_the_rows_are_read_once_within_the_cache_time(): void {
		$this->rows = array( $this->row( 100, 7, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );

		Unsaved::find();
		Unsaved::find();

		$this->assertSame( 1, $GLOBALS['wpdb']->reads );
	}

	public function test_a_saved_post_clears_the_cache(): void {
		$this->rows = array( $this->row( 100, 7, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );

		Unsaved::find();
		( new Unsaved() )->forget();
		Unsaved::find();

		$this->assertSame( 2, $GLOBALS['wpdb']->reads );
	}

	public function test_a_cache_time_of_zero_reads_every_time(): void {
		$this->rows = array( $this->row( 100, 7, 5 ) );
		$this->user_can( array( 'edit_posts', 'edit_post' ) );
		Filters\expectApplied( 'axle_block_restore_unsaved_cache_seconds' )->andReturn( 0 );

		Unsaved::find();
		Unsaved::find();

		$this->assertSame( 2, $GLOBALS['wpdb']->reads );
	}

	public function test_the_cache_holds_rows_not_permissions(): void {
		$this->rows = array( $this->row( 100, 7, 9 ) );
		$this->user_can( array( 'edit_posts', 'edit_post', 'edit_others_posts' ) );
		$this->assertCount( 1, Unsaved::find() );

		$this->user_can( array( 'edit_posts', 'edit_post' ) );
		$this->assertSame( array(), Unsaved::find( 0, true ) );
	}
}
