<?php
/**
 * Anchor guard: which pages link to an anchor of a post.
 *
 * Removing or renaming a section's anchor leaves every link that ends in
 * `#pricing` jumping to the top of the page, and nothing says so. The editor
 * asks this class which pages link to the anchors a post had, and says so
 * before the post is saved.
 *
 * Looking through every post on each save would not scale, so the links are
 * indexed when a post is saved: one meta row per link on the linking post,
 * `<target post ID>#<fragment>`. The first index of an existing site is built
 * in small batches by WP-Cron, or at once with `wp axle-block-restore anchors-index`.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Keeps the index of links that end in an anchor, and answers questions about it.
 */
final class Anchors implements Service {

	public const META_KEY     = '_axle_block_restore_anchor_link';
	public const CRON_EVENT   = 'axle_block_restore_index_anchors';
	public const OPTION_DONE  = 'axle_block_restore_anchors_indexed';
	public const OPTION_AFTER = 'axle_block_restore_anchors_cursor';

	/**
	 * Version of what the index reads. Raised when it learns to read more, so every site indexes again once.
	 */
	public const INDEX_VERSION = 2;

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( 'save_post', array( $this, 'on_save' ), 20, 2 );
		add_action( 'rest_api_init', array( $this, 'register_routes' ) );
		add_action( self::CRON_EVENT, array( __CLASS__, 'run_cron' ) );
		add_action( 'admin_init', array( $this, 'schedule_first_index' ) );
	}

	/**
	 * Registers `GET /axle-block-restore/v1/anchors/<post>`.
	 */
	public function register_routes(): void {
		register_rest_route(
			Autosaves::ROUTE_NAMESPACE,
			'/anchors/(?P<post>\d+)',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'get_items' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array(
					'post'    => array(
						'type'     => 'integer',
						'required' => true,
					),
					'anchors' => array(
						'type'              => 'array',
						'items'             => array( 'type' => 'string' ),
						'default'           => array(),
						'sanitize_callback' => array( __CLASS__, 'clean_anchors' ),
					),
				),
			)
		);
	}

	/**
	 * Whether the anchor guard works for a post type.
	 *
	 * @param string $post_type Post type.
	 * @return bool
	 */
	public static function enabled_for( string $post_type ): bool {
		/**
		 * Filters whether the anchor guard works for a post type: the index of links, and the warning in the editor.
		 *
		 * @param bool   $enabled   Default true for every post type that has Axle Block Restore.
		 * @param string $post_type Post type.
		 */
		return (bool) apply_filters( 'axle_block_restore_anchor_guard_enabled', Plugin::is_enabled( $post_type ), $post_type );
	}

	/**
	 * Plain anchors: text without tags, at most 200 characters, at most 50 of them.
	 *
	 * @param mixed $anchors Raw list.
	 * @return string[]
	 */
	public static function clean_anchors( $anchors ): array {
		$anchors = is_array( $anchors ) ? $anchors : array( (string) $anchors );
		$clean   = array();
		foreach ( $anchors as $anchor ) {
			$anchor = self::clean_fragment( (string) $anchor );
			if ( '' !== $anchor ) {
				$clean[ $anchor ] = $anchor;
			}
		}

		return array_slice( array_values( $clean ), 0, 50 );
	}

	/**
	 * A fragment as a plain string: decoded, without tags, at most 200 characters.
	 *
	 * @param string $fragment Text after the #.
	 * @return string
	 */
	private static function clean_fragment( string $fragment ): string {
		return substr( trim( wp_strip_all_tags( rawurldecode( ltrim( $fragment, '#' ) ) ) ), 0, 200 );
	}

	/**
	 * Posts found for an address, for the rest of this request.
	 *
	 * @var array<string,int>
	 */
	private static $addresses = array();

	/**
	 * The post an address on this site points at, or 0.
	 *
	 * `url_to_postid()` runs the rewrite rules and can query, and a batch of posts links to the same few pages, so the
	 * answer is kept for the request. A save starts with an empty list, so a changed slug is never read from it.
	 *
	 * @param string $address Link address.
	 * @return int
	 */
	private static function post_for_address( string $address ): int {
		if ( ! isset( self::$addresses[ $address ] ) ) {
			// Runs when a post is saved, not on page views.
			self::$addresses[ $address ] = (int) url_to_postid( $address ); // phpcs:ignore WordPressVIPMinimum.Functions.RestrictedFunctions.url_to_postid_url_to_postid
		}

		return self::$addresses[ $address ];
	}

	/**
	 * Links in a text that end in an anchor, as `target#fragment` values.
	 *
	 * A link with no address, such as `#pricing`, points at the post itself. A link to another address counts when it
	 * is on this site and WordPress knows which post it is.
	 *
	 * @param string $content Post content.
	 * @param int    $post_id Post the content belongs to.
	 * @return string[]
	 */
	public static function links_in( string $content, int $post_id ): array {
		if ( false === strpos( $content, '#' ) ) {
			return array();
		}

		$hrefs = self::hrefs_in( $content );
		if ( ! $hrefs ) {
			return array();
		}

		/**
		 * Filters how many anchor links one post is indexed for at most.
		 *
		 * @param int $max Default 200.
		 */
		$max    = max( 1, (int) apply_filters( 'axle_block_restore_anchor_max_links', 200 ) );
		$values = array();
		$home   = (string) wp_parse_url( home_url(), PHP_URL_HOST );
		foreach ( $hrefs as $href ) {
			$position = strpos( $href, '#' );
			if ( false === $position ) {
				continue;
			}
			$fragment = self::clean_fragment( substr( $href, $position + 1 ) );
			if ( '' === $fragment ) {
				continue;
			}
			$address = substr( $href, 0, $position );
			$target  = $post_id;
			if ( '' !== $address ) {
				$host = (string) wp_parse_url( $address, PHP_URL_HOST );
				if ( '' !== $host && 0 !== strcasecmp( $host, $home ) ) {
					continue;
				}
				$target = self::post_for_address( $address );
			}
			if ( $target > 0 ) {
				$values[ $target . '#' . $fragment ] = true;
			}
			if ( count( $values ) >= $max ) {
				break;
			}
		}

		return array_keys( $values );
	}

	/**
	 * Every address a text links to: the `href` of each `<a>`, and the `url` of each Navigation Link and Submenu block.
	 *
	 * A menu item has no `<a>` in the stored text, only a `url` in the block comment, so menus would never be seen otherwise.
	 *
	 * @param string $content Post content.
	 * @return string[] Decoded addresses, in the order they appear.
	 */
	private static function hrefs_in( string $content ): array {
		$hrefs = array();
		if ( preg_match_all( '/<a\s[^>]*href=(["\'])(.*?)\1/is', $content, $found ) ) {
			foreach ( $found[2] as $href ) {
				$hrefs[] = html_entity_decode( (string) $href, ENT_QUOTES );
			}
		}

		if ( preg_match_all( '/<!--\s+wp:navigation-(?:link|submenu)\s+(\{.*?\})\s*\/?-->/s', $content, $blocks ) ) {
			foreach ( $blocks[1] as $json ) {
				$attributes = json_decode( (string) $json, true );
				if ( is_array( $attributes ) && isset( $attributes['url'] ) && is_string( $attributes['url'] ) && '' !== $attributes['url'] ) {
					$hrefs[] = $attributes['url'];
				}
			}
		}

		return $hrefs;
	}

	/**
	 * Rebuilds the index rows of a post when it is saved.
	 *
	 * @param int      $post_id Post.
	 * @param \WP_Post $post    Post object.
	 */
	public function on_save( $post_id, \WP_Post $post ): void {
		unset( $post_id );
		self::$addresses = array();
		self::index_post( $post );
	}

	/**
	 * Replaces the index rows of a post with the links in its content now.
	 *
	 * @param \WP_Post $post Post.
	 * @return int How many links were indexed.
	 */
	public static function index_post( \WP_Post $post ): int {
		if ( wp_is_post_revision( $post ) || wp_is_post_autosave( $post ) || 'auto-draft' === $post->post_status || ! self::enabled_for( $post->post_type ) ) {
			return 0;
		}

		$links = self::links_in( (string) $post->post_content, (int) $post->ID );
		delete_post_meta( $post->ID, self::META_KEY );
		foreach ( $links as $link ) {
			add_post_meta( $post->ID, self::META_KEY, $link );
		}

		/**
		 * Fires after the anchor links of a post were indexed.
		 *
		 * @param int      $post_id Post.
		 * @param string[] $links   Each `<target post ID>#<fragment>`.
		 */
		do_action( 'axle_block_restore_anchors_indexed', $post->ID, $links );

		return count( $links );
	}

	/**
	 * Pages that link to anchors of a post, that the current person may see.
	 *
	 * With no anchors named, every anchor of the post that something links to.
	 *
	 * @param int      $post_id Post that holds the anchors.
	 * @param string[] $anchors Anchors, or none for all.
	 * @return array<string,array<int,array{id:int,title:string,link:string,edit:string,self:bool}>> Pages by anchor.
	 */
	public static function links_to( int $post_id, array $anchors = array() ): array {
		$anchors = self::clean_anchors( $anchors );
		$query   = $anchors
			? array(
				'key'     => self::META_KEY,
				'value'   => array_map(
					static function ( string $anchor ) use ( $post_id ): string {
						return $post_id . '#' . $anchor;
					},
					$anchors
				),
				'compare' => 'IN',
			)
			: array(
				'key'     => self::META_KEY,
				// Anchored at the start: a plain LIKE would also match the posts 112 and 512 for post 12.
				'value'   => '^' . $post_id . '#',
				'compare' => 'REGEXP', // phpcs:ignore WordPressVIPMinimum.Performance.RegexpCompare.compare_compare -- Runs on the rows of one meta key, and a LIKE cannot anchor at the start.
			);

		/**
		 * Filters how many pages are read for one question about anchors, at most.
		 *
		 * @param int $max Default 200.
		 */
		$scan = max( 1, (int) apply_filters( 'axle_block_restore_anchor_scan', 200 ) );

		$ids = ( new \WP_Query(
			array(
				'post_type'              => Plugin::post_types(),
				'post_status'            => 'any',
				'fields'                 => 'ids',
				'posts_per_page'         => $scan,
				'no_found_rows'          => true,
				'orderby'                => 'modified',
				'order'                  => 'DESC',
				'update_post_term_cache' => false,
				'meta_query'             => array( $query ), // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query -- One indexed meta key; the value is matched on a few rows.
			)
		) )->posts;

		/**
		 * Filters how many pages are listed for one anchor, at most.
		 *
		 * @param int $max Default 20.
		 */
		$per_anchor = max( 1, (int) apply_filters( 'axle_block_restore_anchor_links_limit', 20 ) );
		$prefix     = $post_id . '#';
		$found      = array();
		foreach ( (array) $ids as $linking_id ) {
			$linking_id = (int) $linking_id;
			if ( ! self::may_read( $linking_id ) ) {
				continue;
			}
			foreach ( (array) get_post_meta( $linking_id, self::META_KEY, false ) as $value ) {
				$value = (string) $value;
				if ( 0 !== strpos( $value, $prefix ) ) {
					continue;
				}
				$anchor = substr( $value, strlen( $prefix ) );
				if ( $anchors && ! in_array( $anchor, $anchors, true ) ) {
					continue;
				}
				if ( isset( $found[ $anchor ] ) && count( $found[ $anchor ] ) >= $per_anchor ) {
					continue;
				}
				$found[ $anchor ][] = array(
					'id'    => $linking_id,
					'title' => get_the_title( $linking_id ),
					'link'  => (string) get_permalink( $linking_id ),
					'edit'  => current_user_can( 'edit_post', $linking_id ) ? (string) get_edit_post_link( $linking_id, 'raw' ) : '',
					'self'  => $linking_id === $post_id,
				);
			}
		}

		/**
		 * Filters the pages that link to anchors of a post.
		 *
		 * Runs after the permission checks, so it only holds pages the current person may read.
		 *
		 * @param array $found   Pages by anchor. Each: id, title, link, edit, self.
		 * @param int   $post_id Post that holds the anchors.
		 * @param array $anchors Anchors asked about, or none for all.
		 */
		$found = (array) apply_filters( 'axle_block_restore_anchor_links', $found, $post_id, $anchors );

		/**
		 * Fires after the pages that link to anchors of a post were looked up.
		 *
		 * @param int   $post_id Post that holds the anchors.
		 * @param array $found   What was found, by anchor.
		 */
		do_action( 'axle_block_restore_anchors_checked', $post_id, $found );

		return $found;
	}

	/**
	 * Cron callback: one batch of the first index.
	 */
	public static function run_cron(): void {
		self::run_batch();
	}

	/**
	 * Whether the current person may read a page that links to an anchor. The shell, with no user, reads all of them.
	 *
	 * @param int $post_id Page.
	 * @return bool
	 */
	private static function may_read( int $post_id ): bool {
		return ( defined( 'WP_CLI' ) && WP_CLI && 0 === get_current_user_id() ) || current_user_can( 'read_post', $post_id );
	}

	/**
	 * Indexes the next batch of posts, and schedules another when there are more.
	 *
	 * @return int How many posts were indexed. Fewer than the batch size means the index is complete.
	 */
	public static function run_batch(): int {
		global $wpdb;

		/**
		 * Filters how many posts one indexing batch reads.
		 *
		 * @param int $size Default 50.
		 */
		$size  = max( 1, (int) apply_filters( 'axle_block_restore_anchor_batch', 50 ) );
		$after = (int) get_option( self::OPTION_AFTER, 0 );
		$types = Plugin::post_types();
		$count = 0;
		$last  = $after;
		$list  = "'" . implode( "','", array_map( 'esc_sql', $types ? $types : array( '' ) ) ) . "'";

		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- Walks posts by ID in small batches; the post types are escaped one by one.
		$ids = $wpdb->get_col(
			$wpdb->prepare(
				"SELECT ID FROM {$wpdb->posts} WHERE post_type IN ( {$list} ) AND post_status NOT IN ( 'trash', 'auto-draft' ) AND ID > %d ORDER BY ID ASC LIMIT %d",
				$after,
				$size
			)
		);
		// phpcs:enable

		foreach ( (array) $ids as $id ) {
			$post = get_post( (int) $id );
			if ( $post ) {
				self::index_post( $post );
			}
			$last = (int) $id;
			++$count;
		}

		self::$addresses = array();

		if ( $count < $size ) {
			update_option( self::OPTION_DONE, self::types_key(), false );
			delete_option( self::OPTION_AFTER );
		} else {
			update_option( self::OPTION_AFTER, $last, false );
			wp_schedule_single_event( time() + 30, self::CRON_EVENT );
		}

		return $count;
	}

	/**
	 * A short key for what the index reads and the post types it covers, so a new post type or a newer index version is noticed.
	 *
	 * @return string
	 */
	public static function types_key(): string {
		$types = Plugin::post_types();
		sort( $types );

		return self::INDEX_VERSION . '-' . md5( implode( ',', $types ) );
	}

	/**
	 * Whether the first index of the site is complete for the post types it covers now.
	 *
	 * The finished flag holds the post types it was built for. When a plugin adds a post type, or the
	 * `axle_block_restore_post_types` filter changes, the flag no longer matches and the index runs again.
	 *
	 * @return bool
	 */
	public static function is_indexed(): bool {
		return get_option( self::OPTION_DONE, '' ) === self::types_key();
	}

	/**
	 * Starts the first index in the background the first time an admin screen loads.
	 */
	public function schedule_first_index(): void {
		if ( self::is_indexed() || wp_next_scheduled( self::CRON_EVENT ) ) {
			return;
		}

		wp_schedule_single_event( time() + 30, self::CRON_EVENT );
	}

	/**
	 * Permission for the route. The same answer for a post that is not there and one that is off limits.
	 *
	 * @param \WP_REST_Request $request Request.
	 * @return bool|\WP_Error
	 */
	public function can_read( $request ) {
		$post_id = (int) $request['post'];
		$post    = get_post( $post_id );
		if ( $post && self::enabled_for( $post->post_type ) && current_user_can( Plugin::capability( $post->post_type ) ) && current_user_can( 'edit_post', $post_id ) ) {
			return true;
		}

		return new \WP_Error( 'rest_forbidden', __( 'Sorry, you are not allowed to do that.', 'axle-block-restore' ), array( 'status' => rest_authorization_required_code() ) );
	}

	/**
	 * Route callback.
	 *
	 * @param \WP_REST_Request $request Request.
	 * @return \WP_REST_Response
	 */
	public function get_items( $request ): \WP_REST_Response {
		return rest_ensure_response(
			array(
				'indexed' => self::is_indexed(),
				'links'   => (object) self::links_to( (int) $request['post'], (array) $request['anchors'] ),
			)
		);
	}
}
