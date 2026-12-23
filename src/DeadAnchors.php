<?php
/**
 * Dead anchors: links on the site whose `#anchor` no longer exists in the page they point at.
 *
 * The anchor guard works at edit time. This works after the fact: it reads the index of links the guard keeps, looks
 * at the anchors each target page has now, and keeps a short list of the links that land nowhere. The pass runs in
 * small batches by WP-Cron, or at once with `wp axle-block-restore dead-anchors --rescan`.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Finds links to anchors that are gone, and answers who may see which of them.
 */
final class DeadAnchors implements Service {

	public const CRON_EVENT    = 'axle_block_restore_scan_dead_anchors';
	public const OPTION_RESULT = 'axle_block_restore_dead_anchors';
	public const OPTION_SCAN   = 'axle_block_restore_dead_anchors_scan';

	/**
	 * Anchors of target pages read during the current batch, by post ID.
	 *
	 * @var array<int,string[]|null>
	 */
	private static $targets = array();

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( self::CRON_EVENT, array( __CLASS__, 'run_cron' ) );
		add_action( 'admin_init', array( $this, 'schedule_scan' ) );
	}

	/**
	 * Whether the check runs on this site.
	 *
	 * @return bool
	 */
	public static function enabled(): bool {
		/**
		 * Filters whether the site is checked for links to anchors that no longer exist.
		 *
		 * @param bool $enabled Default true.
		 */
		return (bool) apply_filters( 'axle_block_restore_dead_anchors_enabled', true );
	}

	/**
	 * Fragments that are never reported: the browser or the theme makes them, so the post content has no such anchor.
	 *
	 * @return string[]
	 */
	public static function ignored(): array {
		/**
		 * Filters the fragments the dead anchor check never reports.
		 *
		 * Themes and WordPress add some anchors when a page is shown, so they are not in the stored content. A fragment that
		 * starts with `comment-` is skipped as well.
		 *
		 * @param string[] $fragments Default top, comments, respond, content, main and primary.
		 */
		return array_map( 'strval', (array) apply_filters( 'axle_block_restore_dead_anchors_ignore', array( 'top', 'comments', 'respond', 'content', 'main', 'primary' ) ) );
	}

	/**
	 * Anchors a post has: block `anchor` attributes, and every `id` or `name` in the stored markup.
	 *
	 * @param int $post_id Post.
	 * @return string[]|null The anchors, or null when the post is not there.
	 */
	public static function anchors_of( int $post_id ): ?array {
		if ( array_key_exists( $post_id, self::$targets ) ) {
			return self::$targets[ $post_id ];
		}

		$post    = get_post( $post_id );
		$anchors = null;
		if ( $post && ! in_array( $post->post_status, array( 'trash', 'auto-draft' ), true ) ) {
			$content = (string) $post->post_content;
			$found   = array();
			if ( preg_match_all( '/\s(?:id|name)=(["\'])(.*?)\1/is', $content, $matches ) ) {
				foreach ( $matches[2] as $value ) {
					$found[] = html_entity_decode( (string) $value, ENT_QUOTES );
				}
			}
			if ( preg_match_all( '/"anchor"\s*:\s*("(?:[^"\\\\]|\\\\.)*")/', $content, $matches ) ) {
				foreach ( $matches[1] as $json ) {
					$value = json_decode( (string) $json );
					if ( is_string( $value ) ) {
						$found[] = $value;
					}
				}
			}

			/**
			 * Filters the anchors a page has, for the dead anchor check.
			 *
			 * Add the ones a theme or a plugin makes when the page is shown, such as ids generated for headings.
			 *
			 * @param string[] $anchors Anchors found in the stored content.
			 * @param int      $post_id Page.
			 */
			$anchors = array_values( array_unique( array_map( 'strval', (array) apply_filters( 'axle_block_restore_dead_anchors_target_anchors', $found, $post_id ) ) ) );
		}

		if ( count( self::$targets ) >= 50 ) {
			self::$targets = array();
		}
		self::$targets[ $post_id ] = $anchors;

		return $anchors;
	}

	/**
	 * Whether a stored index row is a link to an anchor that is gone.
	 *
	 * @param string $value Index value, `<target post ID>#<fragment>`.
	 * @return array{target:int,anchor:string}|null The target and the missing anchor, or null when the link is fine or cannot be judged.
	 */
	public static function dead_link( string $value ): ?array {
		$position = strpos( $value, '#' );
		if ( false === $position || $position < 1 ) {
			return null;
		}
		$target = (int) substr( $value, 0, $position );
		$anchor = substr( $value, $position + 1 );
		if ( $target < 1 || '' === $anchor || in_array( $anchor, self::ignored(), true ) || 0 === strpos( $anchor, 'comment-' ) || 0 === strpos( $anchor, ':~:' ) ) {
			return null;
		}

		$anchors = self::anchors_of( $target );

		return null === $anchors || in_array( $anchor, $anchors, true ) ? null : array(
			'target' => $target,
			'anchor' => $anchor,
		);
	}

	/**
	 * Cron callback: one batch of the check.
	 */
	public static function run_cron(): void {
		if ( self::enabled() && Anchors::is_indexed() ) {
			self::run_batch();
		}
	}

	/**
	 * Reads the next batch of index rows and keeps the dead links among them. The last batch saves the result.
	 *
	 * @return bool True when the pass is finished.
	 */
	public static function run_batch(): bool {
		global $wpdb;

		/**
		 * Filters how many index rows one batch of the dead anchor check reads.
		 *
		 * @param int $size Default 100.
		 */
		$size = max( 1, (int) apply_filters( 'axle_block_restore_dead_anchors_batch', 100 ) );
		/**
		 * Filters how many dead links the check keeps at most. The total is still counted.
		 *
		 * @param int $max Default 200.
		 */
		$max   = max( 1, (int) apply_filters( 'axle_block_restore_dead_anchors_max', 200 ) );
		$scan  = wp_parse_args(
			(array) get_option( self::OPTION_SCAN, array() ),
			array(
				'after' => 0,
				'total' => 0,
				'items' => array(),
			)
		);
		$after = (int) $scan['after'];
		$last  = $after;

		self::$targets = array();

		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Walks the index by row ID in small batches; the answer is saved as an option.
		$rows = (array) $wpdb->get_results(
			$wpdb->prepare(
				"SELECT meta_id, post_id, meta_value FROM {$wpdb->postmeta} WHERE meta_key = %s AND meta_id > %d ORDER BY meta_id ASC LIMIT %d",
				Anchors::META_KEY,
				$after,
				$size
			)
		);
		// phpcs:enable

		foreach ( $rows as $row ) {
			$last = (int) $row->meta_id;
			$page = get_post( (int) $row->post_id );
			if ( ! $page || in_array( $page->post_status, array( 'trash', 'auto-draft' ), true ) ) {
				continue;
			}
			$dead = self::dead_link( (string) $row->meta_value );
			if ( ! $dead ) {
				continue;
			}
			++$scan['total'];
			if ( count( $scan['items'] ) < $max ) {
				$scan['items'][] = array(
					'post_id' => (int) $row->post_id,
					'target'  => $dead['target'],
					'anchor'  => $dead['anchor'],
				);
			}
		}

		if ( count( $rows ) < $size ) {
			$result = array(
				'checked_at' => time(),
				'total'      => (int) $scan['total'],
				'items'      => $scan['items'],
			);
			update_option( self::OPTION_RESULT, $result, false );
			delete_option( self::OPTION_SCAN );

			/**
			 * Fires after a pass over the links to anchors finished.
			 *
			 * @param array[] $items Dead links kept, each: post_id (the page with the link), target (the page it points at), anchor.
			 * @param int     $total How many dead links there were, also the ones not kept.
			 */
			do_action( 'axle_block_restore_dead_anchors_scanned', $result['items'], $result['total'] );

			return true;
		}

		$scan['after'] = $last;
		update_option( self::OPTION_SCAN, $scan, false );
		wp_schedule_single_event( time() + 30, self::CRON_EVENT );

		return false;
	}

	/**
	 * Runs a whole pass now, from the start.
	 *
	 * @return array{checked_at:int,total:int,items:array} The result.
	 */
	public static function scan_now(): array {
		delete_option( self::OPTION_SCAN );
		do {
			$done = self::run_batch();
		} while ( ! $done );
		wp_clear_scheduled_hook( self::CRON_EVENT );

		return self::stored();
	}

	/**
	 * The last result of the check, with nothing hidden. For code that has no person behind it; use find() for people.
	 *
	 * @return array{checked_at:int,total:int,items:array}
	 */
	public static function stored(): array {
		return wp_parse_args(
			(array) get_option( self::OPTION_RESULT, array() ),
			array(
				'checked_at' => 0,
				'total'      => 0,
				'items'      => array(),
			)
		);
	}

	/**
	 * Dead links the current person may act on: they can edit the page with the link and read the page it points at.
	 *
	 * @param int $limit How many at most.
	 * @return array[] Each: post_id, title, edit, link, target, target_title, anchor.
	 */
	public static function find( int $limit = 50 ): array {
		$shell = defined( 'WP_CLI' ) && WP_CLI && 0 === get_current_user_id();
		$items = array();
		foreach ( (array) self::stored()['items'] as $entry ) {
			$page   = (int) $entry['post_id'];
			$target = (int) $entry['target'];
			if ( ! $shell && ( ! current_user_can( 'edit_post', $page ) || ! current_user_can( 'read_post', $target ) ) ) {
				continue;
			}
			$items[] = array(
				'post_id'      => $page,
				'title'        => get_the_title( $page ),
				'edit'         => (string) get_edit_post_link( $page, 'raw' ),
				'link'         => (string) get_permalink( $page ),
				'target'       => $target,
				'target_title' => get_the_title( $target ),
				'anchor'       => (string) $entry['anchor'],
			);
			if ( count( $items ) >= max( 1, $limit ) ) {
				break;
			}
		}

		/**
		 * Filters the dead links listed for the current person.
		 *
		 * Runs after the permission checks, so it only holds what the person may act on.
		 *
		 * @param array[] $items Each: post_id, title, edit, link, target, target_title, anchor.
		 */
		return array_values( (array) apply_filters( 'axle_block_restore_dead_anchors', $items ) );
	}

	/**
	 * Starts a pass in the background when the index is complete and the last pass is old or missing.
	 */
	public function schedule_scan(): void {
		if ( ! self::enabled() || ! Anchors::is_indexed() || wp_next_scheduled( self::CRON_EVENT ) || false !== get_option( self::OPTION_SCAN, false ) ) {
			return;
		}

		/**
		 * Filters how many seconds pass before the links are checked again.
		 *
		 * @param int $seconds Default one day.
		 */
		$interval = max( HOUR_IN_SECONDS, (int) apply_filters( 'axle_block_restore_dead_anchors_interval', DAY_IN_SECONDS ) );
		if ( time() - (int) self::stored()['checked_at'] < $interval ) {
			return;
		}

		wp_schedule_single_event( time() + 60, self::CRON_EVENT );
	}
}
