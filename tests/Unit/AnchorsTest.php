<?php
/**
 * Tests for the anchor guard's index and lookups.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Anchors;
use Brain\Monkey\Actions;
use Brain\Monkey\Filters;
use Brain\Monkey\Functions;

final class AnchorsTest extends TestCase {

	protected function setUp(): void {
		parent::setUp();
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post', 'page' => 'page' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'get_current_user_id' )->justReturn( 5 );
		Functions\when( 'home_url' )->justReturn( 'https://example.test' );
		Functions\when( 'wp_parse_url' )->alias( 'parse_url' );
		Functions\when( 'wp_strip_all_tags' )->alias( 'strip_tags' );
		Functions\when( 'wp_parse_list' )->alias(
			static function ( $list ) {
				return is_array( $list ) ? $list : preg_split( '/[\s,]+/', (string) $list, -1, PREG_SPLIT_NO_EMPTY );
			}
		);
		Functions\when( 'url_to_postid' )->alias(
			static function ( $url ) {
				return false !== strpos( $url, '/pricing/' ) ? 21 : 0;
			}
		);
	}

	public function test_a_link_with_only_a_fragment_points_at_the_post_itself(): void {
		$this->assertSame( array( '7#team' ), Anchors::links_in( '<p><a href="#team">Team</a></p>', 7 ) );
	}

	public function test_a_link_to_another_page_of_the_site_points_at_that_page(): void {
		$content = '<a href="https://example.test/pricing/#plans">Plans</a> <a href="/pricing/#faq">FAQ</a>';

		$this->assertSame( array( '21#plans', '21#faq' ), Anchors::links_in( $content, 7 ) );
	}

	public function test_menu_links_are_read_from_navigation_blocks(): void {
		$content = '<!-- wp:navigation-link {"label":"Plans","type":"page","id":21,"url":"https://example.test/pricing/#plans","kind":"post-type"} /-->'
			. '<!-- wp:navigation-submenu {"label":"FAQ","url":"/pricing/#faq"} --><!-- wp:navigation-link {"label":"Team","url":"#team"} /--><!-- /wp:navigation-submenu -->'
			. '<!-- wp:navigation-link {"label":"Home","url":"/"} /-->';

		$this->assertSame( array( '21#plans', '21#faq', '7#team' ), Anchors::links_in( $content, 7 ) );
	}

	public function test_an_index_from_before_menus_were_read_counts_as_not_done(): void {
		Functions\when( 'get_option' )->justReturn( 1 );
		$this->assertFalse( Anchors::is_indexed() );

		Functions\when( 'get_option' )->justReturn( Anchors::INDEX_VERSION );
		$this->assertFalse( Anchors::is_indexed() );
	}

	public function test_a_menu_link_with_broken_attributes_is_skipped(): void {
		$this->assertSame( array(), Anchors::links_in( '<!-- wp:navigation-link {"url":"#a", } /-->', 7 ) );
	}

	public function test_other_sites_and_links_without_a_fragment_are_ignored(): void {
		$content = '<a href="https://other.test/pricing/#plans">Elsewhere</a> <a href="https://example.test/pricing/">No fragment</a> <a href="#">Empty</a> <a href="https://example.test/unknown/#x">Unknown</a>';

		$this->assertSame( array(), Anchors::links_in( $content, 7 ) );
	}

	public function test_the_same_link_twice_is_indexed_once_and_the_list_is_capped(): void {
		Filters\expectApplied( 'axle_block_restore_anchor_max_links' )->andReturn( 2 );
		$content = '<a href="#a">1</a><a href="#a">2</a><a href="#b">3</a><a href="#c">4</a>';

		$this->assertSame( array( '7#a', '7#b' ), Anchors::links_in( $content, 7 ) );
	}

	public function test_saving_a_post_replaces_its_rows(): void {
		Functions\when( 'wp_is_post_revision' )->justReturn( false );
		Functions\when( 'wp_is_post_autosave' )->justReturn( false );
		Functions\expect( 'delete_post_meta' )->once()->with( 7, Anchors::META_KEY );
		Functions\expect( 'add_post_meta' )->once()->with( 7, Anchors::META_KEY, '7#team' );
		Actions\expectDone( 'axle_block_restore_anchors_indexed' )->once();

		$count = Anchors::index_post( new \WP_Post( array( 'ID' => 7, 'post_content' => '<a href="#team">Team</a>' ) ) );

		$this->assertSame( 1, $count );
	}

	public function test_revisions_autosaves_and_auto_drafts_are_not_indexed(): void {
		Functions\when( 'wp_is_post_revision' )->justReturn( 6 );
		Functions\expect( 'add_post_meta' )->never();

		$this->assertSame( 0, Anchors::index_post( new \WP_Post( array( 'ID' => 7, 'post_type' => 'revision' ) ) ) );
	}

	public function test_a_site_can_turn_the_guard_off_for_a_post_type(): void {
		Filters\expectApplied( 'axle_block_restore_anchor_guard_enabled' )->once()->andReturn( false );

		$this->assertFalse( Anchors::enabled_for( 'post' ) );
	}

	public function test_anchors_from_a_request_are_cleaned(): void {
		$this->assertSame( array( 'pricing', 'my team' ), Anchors::clean_anchors( array( '#pricing', '<b>my%20team</b>', '', 'pricing' ) ) );
	}

	public function test_only_pages_the_person_may_read_are_listed(): void {
		\WP_Query::$queue[] = array( 'posts' => array( 30, 31 ) );
		Functions\when( 'current_user_can' )->alias(
			static function ( $cap, $id = 0 ) {
				return 'read_post' === $cap && 30 === $id;
			}
		);
		Functions\when( 'get_post_meta' )->justReturn( array( '7#team', '9#other' ) );
		Functions\when( 'get_the_title' )->justReturn( 'About' );
		Functions\when( 'get_permalink' )->justReturn( 'https://example.test/about/' );

		$found = Anchors::links_to( 7, array( 'team' ) );

		$this->assertSame( array( 'team' ), array_keys( $found ) );
		$this->assertCount( 1, $found['team'] );
		$this->assertSame( 30, $found['team'][0]['id'] );
		$this->assertSame( '', $found['team'][0]['edit'] );
		$this->assertFalse( $found['team'][0]['self'] );
	}

	public function test_the_query_asks_for_the_exact_values(): void {
		\WP_Query::$queue[] = array( 'posts' => array() );

		Anchors::links_to( 7, array( 'team', 'faq' ) );

		$meta = \WP_Query::$made[0]['meta_query'][0];
		$this->assertSame( 'IN', $meta['compare'] );
		$this->assertSame( array( '7#team', '7#faq' ), $meta['value'] );
	}

	public function test_without_anchors_the_query_asks_for_every_anchor_of_the_post(): void {
		\WP_Query::$queue[] = array( 'posts' => array() );

		Anchors::links_to( 7 );

		$this->assertSame( 'REGEXP', \WP_Query::$made[0]['meta_query'][0]['compare'] );
		$this->assertSame( '^7#', \WP_Query::$made[0]['meta_query'][0]['value'] );
	}

	public function test_a_person_who_cannot_edit_the_post_is_refused(): void {
		Functions\when( 'get_post' )->justReturn( new \WP_Post( array( 'ID' => 7 ) ) );
		Functions\when( 'get_post_type_object' )->justReturn( (object) array( 'cap' => (object) array( 'edit_posts' => 'edit_posts' ) ) );
		Functions\when( 'current_user_can' )->justReturn( false );
		Functions\when( 'rest_authorization_required_code' )->justReturn( 403 );

		$this->assertInstanceOf( \WP_Error::class, ( new Anchors() )->can_read( array( 'post' => 7 ) ) );
	}
}
