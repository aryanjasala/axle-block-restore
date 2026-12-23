<?php
/**
 * Tests for links to anchors that are gone.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\DeadAnchors;
use AryanX\Axle\BlockRestore\Health\DeadAnchors as Health;
use Brain\Monkey\Actions;
use Brain\Monkey\Filters;
use Brain\Monkey\Functions;

final class DeadAnchorsTest extends TestCase {

	/**
	 * Index rows the fake database returns.
	 *
	 * @var object[]
	 */
	private $rows = array();

	/**
	 * Posts by ID.
	 *
	 * @var \WP_Post[]
	 */
	private $posts = array();

	protected function setUp(): void {
		parent::setUp();
		$targets = new \ReflectionProperty( DeadAnchors::class, 'targets' );
		if ( PHP_VERSION_ID < 80100 ) {
			$targets->setAccessible( true );
		}
		$targets->setValue( null, array() );
		$this->rows  = array();
		$this->posts = array(
			// The page with the sections: one id, one name, one block anchor.
			21 => new \WP_Post( array( 'ID' => 21, 'post_content' => '<!-- wp:heading {"anchor":"plans"} --><h2 id="plans">Plans</h2><!-- /wp:heading --><a name="faq"></a><div id="team"></div>' ) ),
			7  => new \WP_Post( array( 'ID' => 7, 'post_content' => 'x' ) ),
			8  => new \WP_Post( array( 'ID' => 8, 'post_content' => 'x', 'post_status' => 'trash' ) ),
		);
		$rows            = &$this->rows;
		$GLOBALS['wpdb'] = new class( $rows ) {
			public $postmeta = 'wp_postmeta';
			private $rows;
			public function __construct( &$rows ) {
				$this->rows = &$rows;
			}
			public function prepare( $query, ...$args ) {
				return $query;
			}
			public function get_results( $query ) {
				return $this->rows;
			}
		};
		Functions\when( 'get_post' )->alias(
			function ( $id ) {
				return $this->posts[ $id ] ?? null;
			}
		);
		Functions\when( 'wp_parse_args' )->alias(
			static function ( $args, $defaults ) {
				return array_merge( $defaults, $args );
			}
		);
		Functions\when( 'wp_schedule_single_event' )->justReturn( true );
		Functions\when( 'wp_clear_scheduled_hook' )->justReturn( 0 );
		Functions\when( 'get_the_title' )->alias(
			static function ( $id ) {
				return 'Page ' . $id;
			}
		);
		Functions\when( 'get_edit_post_link' )->alias(
			static function ( $id ) {
				return 'https://example.test/wp-admin/post.php?post=' . $id . '&action=edit';
			}
		);
		Functions\when( 'get_permalink' )->alias(
			static function ( $id ) {
				return 'https://example.test/?p=' . $id;
			}
		);
		if ( ! defined( 'HOUR_IN_SECONDS' ) ) {
			define( 'HOUR_IN_SECONDS', 3600 );
		}
		if ( ! defined( 'DAY_IN_SECONDS' ) ) {
			define( 'DAY_IN_SECONDS', 86400 );
		}
	}

	private function row( int $id, int $page, string $value ): object {
		return (object) array( 'meta_id' => $id, 'post_id' => $page, 'meta_value' => $value );
	}

	public function test_ids_names_and_block_anchors_all_count_as_anchors(): void {
		$this->assertEqualsCanonicalizing( array( 'plans', 'faq', 'team' ), DeadAnchors::anchors_of( 21 ) );
		$this->assertNull( DeadAnchors::anchors_of( 99 ) );
		$this->assertNull( DeadAnchors::anchors_of( 8 ) );
	}

	public function test_a_link_to_an_anchor_that_is_there_is_fine(): void {
		$this->assertNull( DeadAnchors::dead_link( '21#plans' ) );
		$this->assertNull( DeadAnchors::dead_link( '21#faq' ) );
	}

	public function test_a_link_to_an_anchor_that_is_gone_is_found(): void {
		$this->assertSame( array( 'target' => 21, 'anchor' => 'pricing' ), DeadAnchors::dead_link( '21#pricing' ) );
		$this->assertSame( array( 'target' => 21, 'anchor' => 'Plans' ), DeadAnchors::dead_link( '21#Plans' ), 'anchors are case sensitive' );
	}

	public function test_a_target_that_is_gone_or_a_browser_fragment_is_not_judged(): void {
		$this->assertNull( DeadAnchors::dead_link( '99#anything' ) );
		$this->assertNull( DeadAnchors::dead_link( '21#top' ) );
		$this->assertNull( DeadAnchors::dead_link( '21#comment-12' ) );
		$this->assertNull( DeadAnchors::dead_link( '21#:~:text=hello' ) );
		$this->assertNull( DeadAnchors::dead_link( 'broken' ) );
	}

	public function test_a_site_can_ignore_more_fragments_and_add_anchors_a_theme_makes(): void {
		Filters\expectApplied( 'axle_block_restore_dead_anchors_ignore' )->andReturn( array( 'skip-me' ) );
		$this->assertNull( DeadAnchors::dead_link( '21#skip-me' ) );
		$this->assertSame( array( 'target' => 21, 'anchor' => 'top' ), DeadAnchors::dead_link( '21#top' ) );
	}

	public function test_a_batch_keeps_the_dead_links_of_pages_that_are_not_in_the_trash(): void {
		$this->rows = array(
			$this->row( 1, 7, '21#plans' ),
			$this->row( 2, 7, '21#pricing' ),
			$this->row( 3, 8, '21#pricing' ),
			$this->row( 4, 99, '21#pricing' ),
		);
		Actions\expectDone( 'axle_block_restore_dead_anchors_scanned' )->once();

		$this->assertTrue( DeadAnchors::run_batch() );

		$stored = DeadAnchors::stored();
		$this->assertSame( 1, $stored['total'] );
		$this->assertSame( array( array( 'post_id' => 7, 'target' => 21, 'anchor' => 'pricing' ) ), $stored['items'] );
		$this->assertArrayNotHasKey( 'axle_block_restore_dead_anchors_scan', $this->options );
	}

	public function test_a_full_batch_saves_where_it_stopped_and_schedules_the_next(): void {
		Filters\expectApplied( 'axle_block_restore_dead_anchors_batch' )->andReturn( 2 );
		$this->rows = array( $this->row( 1, 7, '21#pricing' ), $this->row( 5, 7, '21#plans' ) );
		$scheduled = 0;
		Functions\when( 'wp_schedule_single_event' )->alias(
			static function () use ( &$scheduled ) {
				++$scheduled;
				return true;
			}
		);

		$this->assertFalse( DeadAnchors::run_batch() );
		$this->assertSame( 1, $scheduled );
		$this->assertSame( 5, $this->options['axle_block_restore_dead_anchors_scan']['after'] );
		$this->assertSame( 1, $this->options['axle_block_restore_dead_anchors_scan']['total'] );
	}

	public function test_the_list_keeps_only_total_but_caps_the_items(): void {
		Filters\expectApplied( 'axle_block_restore_dead_anchors_max' )->andReturn( 1 );
		$this->rows = array( $this->row( 1, 7, '21#a' ), $this->row( 2, 7, '21#b' ) );

		DeadAnchors::run_batch();

		$this->assertSame( 2, DeadAnchors::stored()['total'] );
		$this->assertCount( 1, DeadAnchors::stored()['items'] );
	}

	public function test_a_person_sees_only_links_on_pages_they_can_edit_to_pages_they_can_read(): void {
		$this->options['axle_block_restore_dead_anchors'] = array(
			'checked_at' => 1,
			'total'      => 3,
			'items'      => array(
				array( 'post_id' => 7, 'target' => 21, 'anchor' => 'a' ),
				array( 'post_id' => 8, 'target' => 21, 'anchor' => 'b' ),
				array( 'post_id' => 7, 'target' => 99, 'anchor' => 'c' ),
			),
		);
		Functions\when( 'get_current_user_id' )->justReturn( 5 );
		Functions\when( 'current_user_can' )->alias(
			static function ( $cap, $id = 0 ) {
				return 'edit_post' === $cap ? 7 === $id : 99 !== $id;
			}
		);

		$items = DeadAnchors::find();

		$this->assertCount( 1, $items );
		$this->assertSame( 'a', $items[0]['anchor'] );
		$this->assertSame( 'Page 21', $items[0]['target_title'] );
	}

	public function test_site_health_is_good_before_the_first_check_and_when_nothing_is_dead(): void {
		$this->assertSame( 'good', ( new Health() )->test()['status'] );

		$this->options['axle_block_restore_dead_anchors'] = array( 'checked_at' => 1, 'total' => 0, 'items' => array() );
		$result                                           = ( new Health() )->test();
		$this->assertSame( 'good', $result['status'] );
		$this->assertStringContainsString( 'still has', $result['description'] );
	}

	public function test_site_health_recommends_a_fix_and_names_the_pages(): void {
		$this->options['axle_block_restore_dead_anchors'] = array(
			'checked_at' => 1,
			'total'      => 1,
			'items'      => array( array( 'post_id' => 7, 'target' => 21, 'anchor' => 'pricing' ) ),
		);
		Functions\when( 'get_current_user_id' )->justReturn( 1 );
		Functions\when( 'current_user_can' )->justReturn( true );
		Functions\when( 'esc_url' )->returnArg();
		Functions\when( '_n' )->alias(
			static function ( $single, $plural, $number ) {
				return 1 === $number ? $single : $plural;
			}
		);

		$result = ( new Health() )->test();

		$this->assertSame( 'recommended', $result['status'] );
		$this->assertStringContainsString( 'Page 7 links to #pricing on Page 21', $result['description'] );
		$this->assertStringContainsString( 'action=edit', $result['description'] );
	}
}
