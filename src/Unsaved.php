<?php
/**
 * Unsaved editor work across the whole site.
 *
 * WordPress keeps an autosave for every person who edits a post, and shows it
 * only when that post is opened again. Someone whose laptop died, or whose
 * session ran out, has to remember which post it was. This lists every post
 * that has an autosave newer than its last save, as a Dashboard widget, a REST
 * route and a WP-CLI command, each with who and how long ago, and a link that
 * opens the restore window on it.
 *
 * Who sees what follows the rest of the plugin: a person always sees their own
 * unsaved work on posts they can edit, and other people's only with the
 * capability for other people's autosaves. Nothing else is named or counted.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Finds posts with unsaved work and shows them on the Dashboard.
 */
final class Unsaved implements Service {

	public const WIDGET = 'axle_block_restore_unsaved';

	public const CACHE_PREFIX = 'axle_block_restore_unsaved_';

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( 'wp_dashboard_setup', array( $this, 'add_widget' ) );
		add_action( 'rest_api_init', array( $this, 'register_routes' ) );
		foreach ( array( 'save_post', 'deleted_post', 'trashed_post', 'untrashed_post' ) as $hook ) {
			add_action( $hook, array( $this, 'forget' ) );
		}
	}

	/**
	 * Registers `GET /axle-block-restore/v1/unsaved`.
	 */
	public function register_routes(): void {
		register_rest_route(
			Autosaves::ROUTE_NAMESPACE,
			'/unsaved',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'get_items' ),
				'permission_callback' => array( $this, 'can_list' ),
				'args'                => array(
					'limit' => array(
						'type'    => 'integer',
						'default' => 0,
						'minimum' => 0,
					),
				),
			)
		);
	}

	/**
	 * Whether the current person may ask for the list at all. The list itself only holds what they may see.
	 *
	 * @return bool|\WP_Error
	 */
	public function can_list() {
		if ( current_user_can( 'edit_posts' ) ) {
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
		return rest_ensure_response( self::find( (int) $request['limit'] ) );
	}

	/**
	 * Adds the Dashboard widget.
	 */
	public function add_widget(): void {
		/**
		 * Filters whether the Dashboard has the "Unsaved work" widget.
		 *
		 * @param bool $show Default true for people who can edit posts.
		 */
		if ( ! current_user_can( 'edit_posts' ) || ! apply_filters( 'axle_block_restore_unsaved_widget', true ) ) {
			return;
		}

		wp_add_dashboard_widget( self::WIDGET, __( 'Unsaved work', 'axle-block-restore' ), array( $this, 'render_widget' ) );
	}

	/**
	 * Prints the widget.
	 */
	public function render_widget(): void {
		// A type with no edit screen (a template, a pattern) has nowhere to open the restore window, so it stays out of the widget.
		$items = array_values(
			array_filter(
				self::find(),
				static function ( array $item ): bool {
					return '' !== $item['link'];
				}
			)
		);
		if ( ! $items ) {
			/**
			 * Filters the line shown when nobody has unsaved work.
			 *
			 * @param string $message Default "Nothing is waiting. Every autosave is older than its post's last save."
			 */
			$message = (string) apply_filters( 'axle_block_restore_unsaved_empty_message', __( 'Nothing is waiting. Every autosave is older than its post\'s last save.', 'axle-block-restore' ) );
			echo '<p>' . esc_html( $message ) . '</p>';
			return;
		}

		echo '<ul class="axle-block-restore-unsaved">';
		foreach ( $items as $item ) {
			$when = '' !== $item['date_gmt'] ? (int) strtotime( $item['date_gmt'] . ' UTC' ) : 0;
			$who  = $item['own'] ? __( 'You', 'axle-block-restore' ) : $item['author'];
			printf(
				'<li><a href="%1$s">%2$s</a><br />%3$s</li>',
				esc_url( $item['link'] ),
				esc_html( '' !== $item['title'] ? $item['title'] : __( '(no title)', 'axle-block-restore' ) ),
				esc_html(
					sprintf(
						/* translators: 1: person's name, 2: time span such as "5 minutes". */
						__( '%1$s, %2$s ago', 'axle-block-restore' ),
						$who,
						$when ? human_time_diff( $when ) : '?'
					)
				)
			);
		}
		echo '</ul>';
	}

	/**
	 * Posts with an autosave newer than the post's last save, newest autosave first, that the current person may see.
	 *
	 * @param int  $limit    How many at most. Zero takes the default.
	 * @param bool $own_only Only the current person's own autosaves.
	 * @return array[] Each: post_id, title, post_type, autosave_id, author_id, author, own, date_gmt, link.
	 */
	public static function find( int $limit = 0, bool $own_only = false ): array {
		/**
		 * Filters how many posts with unsaved work the list shows at most.
		 *
		 * @param int $limit Default 20.
		 */
		$max   = max( 1, (int) apply_filters( 'axle_block_restore_unsaved_limit', 20 ) );
		$limit = $limit > 0 ? min( $limit, $max ) : $max;

		/**
		 * Filters how many days back an autosave still counts as unsaved work. Older ones are left out so the lookup stays cheap.
		 *
		 * @param int $days Default 30.
		 */
		$days = max( 1, (int) apply_filters( 'axle_block_restore_unsaved_days', 30 ) );

		/**
		 * Filters how many autosaves one lookup reads before it checks who may see them.
		 *
		 * @param int $scan Default 200.
		 */
		$scan  = max( $limit, (int) apply_filters( 'axle_block_restore_unsaved_scan', 200 ) );
		$since = gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS );

		// Without the right to see other people's autosaves, the scan reads this person's own only, so other people's newer ones cannot push theirs out of the window.
		$mine_only = $own_only || ! self::may_see_others();

		$rows = self::read_rows( $since, $days, $scan, $mine_only );

		$items = array();
		foreach ( (array) $rows as $row ) {
			$item = self::item( $row, $own_only );
			if ( $item ) {
				$items[] = $item;
				if ( count( $items ) >= $limit ) {
					break;
				}
			}
		}

		/**
		 * Filters the list of unsaved work.
		 *
		 * Runs after the permission checks, so it only holds what the current person may see. Keep each item's keys.
		 *
		 * @param array[] $items    Newest first.
		 * @param bool    $own_only Whether it is the current person's own work only.
		 */
		$items = array_values( (array) apply_filters( 'axle_block_restore_unsaved', $items, $own_only ) );

		/**
		 * Fires after the list of unsaved work was read for the current person.
		 *
		 * @param array[] $items    What was listed.
		 * @param bool    $own_only Whether it is the current person's own work only.
		 */
		do_action( 'axle_block_restore_unsaved_listed', $items, $own_only );

		return $items;
	}

	/**
	 * Whether the current person may see other people's autosaves on at least one post type.
	 *
	 * @return bool
	 */
	private static function may_see_others(): bool {
		if ( Autosaves::is_shell() ) {
			return true;
		}
		foreach ( Plugin::all_post_types() as $post_type ) {
			if ( current_user_can( Autosaves::capability( (string) $post_type ) ) ) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Reads the autosave rows, from a short cache when there is one.
	 *
	 * The read is one bounded join over every revision, which is slow on a site with many of them, so the rows are kept for a minute. Permission checks run on every request after this.
	 *
	 * @param string $since     Oldest modified date, GMT.
	 * @param int    $days      Days back, part of the cache check.
	 * @param int    $scan      Rows to read, part of the cache check.
	 * @param bool   $mine_only Only the current person's own autosaves.
	 * @return object[]
	 */
	private static function read_rows( string $since, int $days, int $scan, bool $mine_only ): array {
		global $wpdb;

		/**
		 * Filters how many seconds the list of autosaves is kept before it is read again. Zero turns the cache off.
		 *
		 * Saving or trashing a post clears it for the current person and for the site-wide list.
		 *
		 * @param int $seconds Default 60.
		 */
		$ttl = max( 0, (int) apply_filters( 'axle_block_restore_unsaved_cache_seconds', MINUTE_IN_SECONDS ) );
		$key = self::cache_key( $mine_only );

		if ( $ttl > 0 ) {
			$cached = get_transient( $key );
			if ( is_array( $cached ) && ( $cached['days'] ?? 0 ) === $days && ( $cached['scan'] ?? 0 ) === $scan && isset( $cached['rows'] ) && is_array( $cached['rows'] ) ) {
				return $cached['rows'];
			}
		}

		// One bounded read of autosaves joined to their post. The autosave's name is its post's ID plus a fixed suffix, so the join needs no scan of other revisions.
		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- A joined, bounded read WP_Query cannot express. It is cached in a short transient just below.
		$rows = (array) $wpdb->get_results(
			$wpdb->prepare(
				"SELECT a.ID, a.post_parent, a.post_author, a.post_date_gmt, a.post_modified_gmt
				FROM {$wpdb->posts} a
				INNER JOIN {$wpdb->posts} p ON p.ID = a.post_parent
				WHERE a.post_type = 'revision' AND a.post_status = 'inherit'
				AND a.post_name = CONCAT( a.post_parent, '-autosave-v1' )
				AND a.post_modified_gmt > %s AND a.post_modified_gmt > p.post_modified_gmt
				AND p.post_status NOT IN ( 'trash', 'auto-draft' )
				AND ( %d = 0 OR a.post_author = %d )
				ORDER BY a.post_modified_gmt DESC, a.ID DESC
				LIMIT %d",
				$since,
				$mine_only ? 1 : 0,
				get_current_user_id(),
				$scan
			)
		);
		// phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching

		if ( $ttl > 0 ) {
			set_transient(
				$key,
				array(
					'days' => $days,
					'scan' => $scan,
					'rows' => $rows,
				),
				$ttl
			);
		}

		return $rows;
	}

	/**
	 * Cache key of the list for the current person, or for everybody's autosaves.
	 *
	 * @param bool $mine_only Own autosaves only.
	 * @return string
	 */
	private static function cache_key( bool $mine_only ): string {
		return self::CACHE_PREFIX . ( $mine_only ? 'u' . get_current_user_id() : 'all' );
	}

	/**
	 * Drops the cached lists the current person reads, after a post changed.
	 */
	public function forget(): void {
		delete_transient( self::cache_key( true ) );
		delete_transient( self::cache_key( false ) );
	}

	/**
	 * One list item, or null when the current person may not see it.
	 *
	 * @param object $row      Autosave row joined to its post.
	 * @param bool   $own_only Only the person's own autosaves.
	 * @return array|null
	 */
	private static function item( $row, bool $own_only ): ?array {
		$post_id = (int) $row->post_parent;
		$post    = get_post( $post_id );
		if ( ! $post || ! Plugin::is_enabled( $post->post_type ) ) {
			return null;
		}

		$author = (int) $row->post_author;
		$own    = get_current_user_id() === $author;
		if ( $own_only && ! $own ) {
			return null;
		}

		// Their own work needs only the right to edit the post. Somebody else's needs the capability for other people's autosaves too.
		$may = $own
			? current_user_can( Plugin::capability( $post->post_type ) ) && current_user_can( 'edit_post', $post_id )
			: Autosaves::can_see_for_post( $post_id );
		if ( ! $may ) {
			return null;
		}

		$user = get_userdata( $author );
		$edit = (string) get_edit_post_link( $post_id, 'raw' );

		return array(
			'post_id'     => $post_id,
			'title'       => get_the_title( $post ),
			'post_type'   => $post->post_type,
			'autosave_id' => (int) $row->ID,
			'author_id'   => $author,
			'author'      => $user ? $user->display_name : '',
			'own'         => $own,
			'date_gmt'    => (string) $row->post_modified_gmt,
			'link'        => '' !== $edit ? add_query_arg(
				array(
					DeepLink::QUERY_ARG => 'history',
					'revision'          => (int) $row->ID,
				),
				$edit
			) : '',
		);
	}
}
