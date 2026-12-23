<?php
/**
 * Tests for the unsaved work reminder.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Tests\Unit;

use AryanX\Axle\BlockRestore\Reminders;
use AryanX\Axle\BlockRestore\RemindersPrivacy;
use Brain\Monkey\Actions;
use Brain\Monkey\Filters;
use Brain\Monkey\Functions;

require_once dirname( __DIR__ ) . '/Stubs/wp-user.php';

final class RemindersTest extends TestCase {

	/**
	 * Autosave rows the fake database returns.
	 *
	 * @var object[]
	 */
	private $rows = array();

	/**
	 * User meta by user and key.
	 *
	 * @var array
	 */
	private $meta = array();

	/**
	 * Mail sent.
	 *
	 * @var array[]
	 */
	private $mail = array();

	protected function setUp(): void {
		parent::setUp();
		$this->rows = array();
		$this->meta = array();
		$this->mail = array();
		$rows       = &$this->rows;

		$GLOBALS['wpdb'] = new class( $rows ) {
			public $posts = 'wp_posts';
			private $rows;
			public function __construct( &$rows ) {
				$this->rows = &$rows;
			}
			public function prepare( $query, ...$args ) {
				return $query;
			}
			public $pages = null;
			public function get_results( $query ) {
				if ( is_array( $this->pages ) ) {
					return array_shift( $this->pages ) ?: array();
				}
				return $this->rows;
			}
			public function get_blog_prefix() {
				return 'wp_';
			}
		};

		if ( ! defined( 'HOUR_IN_SECONDS' ) ) {
			define( 'HOUR_IN_SECONDS', 3600 );
		}
		if ( ! defined( 'DAY_IN_SECONDS' ) ) {
			define( 'DAY_IN_SECONDS', 86400 );
		}

		Functions\when( 'get_user_meta' )->alias(
			function ( $user, $key ) {
				return $this->meta[ $user ][ $key ] ?? '';
			}
		);
		Functions\when( 'update_user_meta' )->alias(
			function ( $user, $key, $value ) {
				$this->meta[ $user ][ $key ] = $value;
				return true;
			}
		);
		Functions\when( 'delete_user_meta' )->alias(
			function ( $user, $key ) {
				unset( $this->meta[ $user ][ $key ] );
				return true;
			}
		);
		Functions\when( 'metadata_exists' )->alias(
			function ( $type, $user, $key ) {
				return isset( $this->meta[ $user ][ $key ] );
			}
		);
		Functions\when( 'get_userdata' )->alias(
			static function ( $id ) {
				$user               = new \WP_User();
				$user->ID           = $id;
				$user->display_name = 'User ' . $id;
				$user->user_email   = 'user' . $id . '@example.test';
				return $user;
			}
		);
		Functions\when( 'get_post_types' )->justReturn( array( 'post' => 'post' ) );
		Functions\when( 'post_type_exists' )->justReturn( true );
		Functions\when( 'post_type_supports' )->justReturn( true );
		Functions\when( 'get_post_type_object' )->justReturn( (object) array( 'show_in_rest' => true, '_edit_link' => 'post.php?post=%d', 'cap' => (object) array( 'edit_posts' => 'edit_posts' ) ) );
		Functions\when( 'get_post' )->alias(
			static function ( $id ) {
				return new \WP_Post( array( 'ID' => $id, 'post_type' => 'post' ) );
			}
		);
		Functions\when( 'get_the_title' )->alias(
			static function ( $post ) {
				return 'Post ' . $post->ID;
			}
		);
		// WP-Cron has no current user, so core gives no edit link there.
		Functions\when( 'get_edit_post_link' )->justReturn( null );
		Functions\when( 'admin_url' )->alias(
			static function ( $path ) {
				return 'https://example.test/wp-admin/' . $path;
			}
		);
		Functions\when( 'add_query_arg' )->alias(
			static function ( $args, $url ) {
				return $url . '&' . http_build_query( $args );
			}
		);
		Functions\when( 'user_can' )->justReturn( true );
		Functions\when( 'human_time_diff' )->justReturn( '2 days' );
		Functions\when( 'get_bloginfo' )->justReturn( 'Example' );
		Functions\when( 'wp_specialchars_decode' )->returnArg();
		Functions\when( 'get_edit_profile_url' )->justReturn( 'https://example.test/wp-admin/profile.php' );
		Functions\when( 'wp_list_pluck' )->alias(
			static function ( $list, $field ) {
				return array_column( $list, $field );
			}
		);
		Functions\when( '_n' )->alias(
			static function ( $single, $plural, $number ) {
				return 1 === $number ? $single : $plural;
			}
		);
		Functions\when( 'wp_mail' )->alias(
			function ( $to, $subject, $message ) {
				$this->mail[] = compact( 'to', 'subject', 'message' );
				return true;
			}
		);
	}

	private function row( int $id, int $parent, int $author, string $when = '2026-12-20 10:00:00' ): object {
		return (object) array(
			'ID'                => $id,
			'post_parent'       => $parent,
			'post_author'       => $author,
			'post_modified_gmt' => $when,
		);
	}

	public function test_nobody_gets_mail_until_they_opt_in(): void {
		$this->rows = array( $this->row( 100, 7, 5 ) );

		$this->assertSame( array(), Reminders::run( false ) );
		$this->assertSame( array(), $this->mail );
	}

	public function test_a_site_can_turn_it_on_for_people_who_never_chose(): void {
		Filters\expectApplied( 'axle_block_restore_reminder_default' )->andReturn( true );
		$this->rows = array( $this->row( 100, 7, 5 ) );

		$this->assertCount( 1, Reminders::run( false ) );
	}

	public function test_an_opted_in_person_gets_one_mail_with_their_own_posts_and_a_link_to_the_restore_window(): void {
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		$this->rows                              = array( $this->row( 100, 7, 5 ), $this->row( 101, 8, 5 ), $this->row( 102, 9, 6 ) );
		Actions\expectDone( 'axle_block_restore_reminder_sent' )->once();

		$results = Reminders::run( false );

		$this->assertCount( 1, $results );
		$this->assertSame( array( 7, 8 ), $results[0]['posts'] );
		$this->assertTrue( $results[0]['sent'] );
		$this->assertCount( 1, $this->mail );
		$this->assertSame( 'user5@example.test', $this->mail[0]['to'] );
		$this->assertSame( 'You left unsaved work on 2 posts on Example', $this->mail[0]['subject'] );
		$this->assertStringContainsString( 'post=7&action=edit&axle-block-restore=history&revision=100', $this->mail[0]['message'] );
		$this->assertStringNotContainsString( 'post=9', $this->mail[0]['message'], 'another person\'s autosave is never listed' );
	}

	public function test_a_person_is_found_even_when_other_people_fill_the_first_batches(): void {
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		Filters\expectApplied( 'axle_block_restore_reminder_scan' )->andReturn( 2 );
		$GLOBALS['wpdb']->pages = array(
			array( $this->row( 100, 7, 3 ), $this->row( 101, 8, 3 ) ),
			array( $this->row( 102, 9, 4 ), $this->row( 103, 10, 4 ) ),
			array( $this->row( 104, 11, 5 ) ),
		);

		$results = Reminders::run( true );

		$this->assertCount( 1, $results );
		$this->assertSame( array( 11 ), $results[0]['posts'] );
	}

	public function test_a_dry_run_sends_nothing_and_remembers_nothing(): void {
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		$this->rows                              = array( $this->row( 100, 7, 5 ) );

		$results = Reminders::run( true );

		$this->assertFalse( $results[0]['sent'] );
		$this->assertSame( array(), $this->mail );
		$this->assertSame( array(), Reminders::sent( 5 ) );
	}

	public function test_an_autosave_is_mailed_once_until_it_is_written_to_again(): void {
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		$this->rows                              = array( $this->row( 100, 7, 5, '2026-12-20 10:00:00' ) );

		Reminders::run( false );
		$this->assertSame( array( 7 => '2026-12-20 10:00:00' ), Reminders::sent( 5 ) );

		$this->assertSame( array(), Reminders::run( false ), 'second run, same autosave' );
		$this->assertCount( 1, $this->mail );

		$this->rows = array( $this->row( 100, 7, 5, '2026-12-22 08:00:00' ) );
		$this->assertCount( 1, Reminders::run( false ), 'written to again' );
		$this->assertCount( 2, $this->mail );
	}

	public function test_a_person_who_may_no_longer_edit_the_post_is_not_told_about_it(): void {
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		$this->rows                              = array( $this->row( 100, 7, 5 ), $this->row( 101, 8, 5 ) );
		Functions\when( 'user_can' )->alias(
			static function ( $user, $cap, $id = 0 ) {
				return 'edit_post' !== $cap || 8 === $id;
			}
		);

		$results = Reminders::run( false );

		$this->assertSame( array( 8 ), $results[0]['posts'] );
	}

	public function test_a_site_can_change_or_skip_the_mail(): void {
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		$this->rows                              = array( $this->row( 100, 7, 5 ) );
		Filters\expectApplied( 'axle_block_restore_reminder_mail' )->andReturnUsing(
			static function ( $mail ) {
				$mail['to'] = '';
				return $mail;
			}
		);

		$results = Reminders::run( false );

		$this->assertFalse( $results[0]['sent'] );
		$this->assertSame( array(), $this->mail );
	}

	public function test_an_explicit_no_beats_a_site_default_of_yes(): void {
		Filters\expectApplied( 'axle_block_restore_reminder_default' )->never();
		$this->meta[5][ Reminders::META_OPTIN ] = '0';

		$this->assertFalse( Reminders::wants( 5 ) );
	}

	public function test_the_exporter_lists_the_choice_and_the_eraser_removes_both(): void {
		Functions\when( 'get_user_by' )->alias(
			static function () {
				$user     = new \WP_User();
				$user->ID = 5;
				return $user;
			}
		);
		$this->meta[5][ Reminders::META_OPTIN ] = '1';
		$this->meta[5]['wp_axle_block_restore_reminded'] = array( 7 => '2026-12-20 10:00:00' );
		$privacy = new RemindersPrivacy();

		$export = $privacy->export( 'a@example.test' );

		$this->assertTrue( $export['done'] );
		$this->assertCount( 2, $export['data'][0]['data'] );
		$this->assertSame( 'Yes', $export['data'][0]['data'][0]['value'] );

		$erase = $privacy->erase( 'a@example.test' );

		$this->assertTrue( $erase['items_removed'] );
		$this->assertSame( array(), $this->meta[5] );
	}
}
