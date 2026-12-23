<?php
/**
 * Unsaved work reminder: one short email per person about their own autosaves they forgot.
 *
 * WordPress only shows an autosave when the post is opened again. A person whose laptop died on Tuesday may never
 * open that post. Once a day, this looks for autosaves that are newer than their post's last save and older than a set
 * time, and mails each person who asked for it one list of their own, with a link that opens the restore window.
 *
 * Nobody gets mail until they opt in on their profile, unless a site changes the default. Each autosave is mailed once,
 * until it is written to again.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Finds forgotten autosaves, keeps who was told, and sends the mail.
 */
final class Reminders implements Service {

	public const CRON_EVENT = 'axle_block_restore_remind_unsaved';
	public const META_OPTIN = 'axle_block_restore_reminders';
	public const META_SENT  = 'axle_block_restore_reminded';

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( self::CRON_EVENT, array( __CLASS__, 'run_cron' ) );
		add_action( 'admin_init', array( $this, 'schedule' ) );
	}

	/**
	 * Whether the reminders run on this site at all.
	 *
	 * @return bool
	 */
	public static function enabled(): bool {
		/**
		 * Filters whether the daily unsaved work reminder runs. People still have to opt in, unless the default is changed.
		 *
		 * @param bool $enabled Default true.
		 */
		return (bool) apply_filters( 'axle_block_restore_reminders_enabled', true );
	}

	/**
	 * Whether a person gets the reminder.
	 *
	 * @param int $user_id User.
	 * @return bool
	 */
	public static function wants( int $user_id ): bool {
		$saved = get_user_meta( $user_id, self::META_OPTIN, true );
		if ( '1' === $saved || 1 === $saved ) {
			return true;
		}
		if ( '0' === $saved || 0 === $saved ) {
			return false;
		}

		/**
		 * Filters whether people who never chose get the reminder.
		 *
		 * @param bool $default Default false: nobody gets mail until they opt in on their profile.
		 * @param int  $user_id User.
		 */
		return (bool) apply_filters( 'axle_block_restore_reminder_default', false, $user_id );
	}

	/**
	 * The meta key of the list of autosaves a person was told about, for this site.
	 *
	 * @return string
	 */
	public static function sent_key(): string {
		global $wpdb;

		return $wpdb->get_blog_prefix() . self::META_SENT;
	}

	/**
	 * Autosaves a person was told about on this site, by post: the autosave's last write then.
	 *
	 * @param int $user_id User.
	 * @return array<int,string>
	 */
	public static function sent( int $user_id ): array {
		$sent = get_user_meta( $user_id, self::sent_key(), true );

		return is_array( $sent ) ? array_map( 'strval', $sent ) : array();
	}

	/**
	 * Autosaves of people who want the reminder, written at least a set time ago and newer than their post's last save, newest first.
	 *
	 * Only the write time is compared, not who may see what: the caller checks each person's rights on each post.
	 *
	 * @return object[] Each: ID, post_parent, post_author, post_modified_gmt.
	 */
	private static function forgotten(): array {
		global $wpdb;

		/**
		 * Filters how many hours an autosave must be old before it counts as forgotten.
		 *
		 * @param int $hours Default 24, at least 1.
		 */
		$hours = max( 1, (int) apply_filters( 'axle_block_restore_reminder_after_hours', 24 ) );
		/**
		 * Filters how many days back a forgotten autosave is still mailed about.
		 *
		 * @param int $days Default 7.
		 */
		$days = max( 1, (int) apply_filters( 'axle_block_restore_reminder_days', 7 ) );
		/**
		 * Filters how many autosaves one read of the daily run takes. The run reads batch after batch until none are left.
		 *
		 * @param int $scan Default 500.
		 */
		$scan  = max( 1, (int) apply_filters( 'axle_block_restore_reminder_scan', 500 ) );
		$older = gmdate( 'Y-m-d H:i:s', time() - $hours * HOUR_IN_SECONDS );
		$newer = gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS );
		$after = 0;
		$found = array();

		// Walked by ID in batches, and only the rows of people who want the mail are kept, so a busy site cannot push one person's work out of a fixed window.
		do {
			// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- A bounded daily read of autosaves joined to their post, run from WP-Cron; WP_Query cannot compare two columns.
			$rows = (array) $wpdb->get_results(
				$wpdb->prepare(
					"SELECT a.ID, a.post_parent, a.post_author, a.post_modified_gmt
					FROM {$wpdb->posts} a
					INNER JOIN {$wpdb->posts} p ON p.ID = a.post_parent
					WHERE a.post_type = 'revision' AND a.post_status = 'inherit'
					AND a.post_name = CONCAT( a.post_parent, '-autosave-v1' )
					AND a.post_modified_gmt > %s AND a.post_modified_gmt <= %s AND a.post_modified_gmt > p.post_modified_gmt
					AND p.post_status NOT IN ( 'trash', 'auto-draft' )
					AND a.ID > %d
					ORDER BY a.ID ASC
					LIMIT %d",
					$newer,
					$older,
					$after,
					$scan
				)
			);
			// phpcs:enable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching

			$read   = count( $rows );
			$wanted = array();
			foreach ( $rows as $row ) {
				$after  = max( $after, (int) $row->ID );
				$author = (int) $row->post_author;
				if ( ! isset( $wanted[ $author ] ) ) {
					$wanted[ $author ] = self::wants( $author );
				}
				if ( $wanted[ $author ] ) {
					$found[] = $row;
				}
			}
		} while ( $read >= $scan );

		// Newest write first, as the list for one person reads.
		usort(
			$found,
			static function ( $a, $b ): int {
				$by_date = strcmp( (string) $b->post_modified_gmt, (string) $a->post_modified_gmt );

				return 0 !== $by_date ? $by_date : (int) $a->ID <=> (int) $b->ID;
			}
		);

		return $found;
	}

	/**
	 * One person's forgotten autosaves they may still act on and were not told about.
	 *
	 * @param \WP_User $user Person.
	 * @param object[] $rows Their autosave rows.
	 * @return array[] Each: post_id, title, autosave_id, date_gmt, link.
	 */
	private static function items_for( \WP_User $user, array $rows ): array {
		$sent  = self::sent( (int) $user->ID );
		$items = array();
		foreach ( $rows as $row ) {
			$post_id = (int) $row->post_parent;
			$post    = get_post( $post_id );
			if ( ! $post || ! Plugin::is_enabled( $post->post_type ) ) {
				continue;
			}
			// The person's own rights, not the rights of whoever runs the job.
			if ( ! user_can( $user, Plugin::capability( $post->post_type ) ) || ! user_can( $user, 'edit_post', $post_id ) ) {
				continue;
			}
			if ( isset( $sent[ $post_id ] ) && $sent[ $post_id ] >= (string) $row->post_modified_gmt ) {
				continue;
			}
			// get_edit_post_link() gives no link when the current user cannot edit the post, and WP-Cron has no current user.
			$type = get_post_type_object( $post->post_type );
			if ( ! $type || '' === (string) $type->_edit_link ) {
				continue;
			}
			$edit    = admin_url( sprintf( $type->_edit_link . '&action=edit', $post_id ) );
			$items[] = array(
				'post_id'     => $post_id,
				'title'       => get_the_title( $post ),
				'autosave_id' => (int) $row->ID,
				'date_gmt'    => (string) $row->post_modified_gmt,
				'link'        => add_query_arg(
					array(
						DeepLink::QUERY_ARG => 'history',
						'revision'          => (int) $row->ID,
					),
					$edit
				),
			);
		}

		/**
		 * Filters the posts one person is reminded about.
		 *
		 * Runs after the person's own rights were checked on each post. Keep each item's keys.
		 *
		 * @param array[] $items Each: post_id, title, autosave_id, date_gmt, link.
		 * @param \WP_User $user Person.
		 */
		return array_values( (array) apply_filters( 'axle_block_restore_reminder_items', $items, $user ) );
	}

	/**
	 * Cron callback.
	 */
	public static function run_cron(): void {
		if ( self::enabled() ) {
			self::run( false );
		}
	}

	/**
	 * Mails everybody who has forgotten work, or lists who would get mail.
	 *
	 * @param bool $dry_run List only.
	 * @return array[] One entry per person: user_id, email, posts (a list of post IDs), sent (bool).
	 */
	public static function run( bool $dry_run ): array {
		$by_user = array();
		foreach ( self::forgotten() as $row ) {
			$by_user[ (int) $row->post_author ][] = $row;
		}

		/**
		 * Filters how many posts one reminder lists at most.
		 *
		 * @param int $max Default 10.
		 */
		$max     = max( 1, (int) apply_filters( 'axle_block_restore_reminder_max_posts', 10 ) );
		$results = array();
		foreach ( $by_user as $user_id => $rows ) {
			$user = get_userdata( $user_id );
			if ( ! $user || ! self::wants( $user_id ) ) {
				continue;
			}
			$items = self::items_for( $user, $rows );
			if ( ! $items ) {
				continue;
			}
			$items = array_slice( $items, 0, $max );
			$sent  = false;
			if ( ! $dry_run ) {
				$sent = self::send( $user, $items );
			}
			$results[] = array(
				'user_id' => $user_id,
				'email'   => (string) $user->user_email,
				'posts'   => array_map( 'intval', wp_list_pluck( $items, 'post_id' ) ),
				'sent'    => $sent,
			);
		}

		return $results;
	}

	/**
	 * Sends one reminder and remembers which autosaves it was about.
	 *
	 * @param \WP_User $user  Person.
	 * @param array[]  $items What to list.
	 * @return bool Whether the mail was accepted for delivery.
	 */
	private static function send( \WP_User $user, array $items ): bool {
		$lines = array();
		foreach ( $items as $item ) {
			$when    = strtotime( $item['date_gmt'] . ' UTC' );
			$lines[] = sprintf(
				/* translators: 1: post title, 2: time span such as "2 days", 3: link. */
				__( '%1$s, last autosaved %2$s ago: %3$s', 'axle-block-restore' ),
				'' !== $item['title'] ? wp_specialchars_decode( $item['title'], ENT_QUOTES ) : __( '(no title)', 'axle-block-restore' ),
				$when ? human_time_diff( (int) $when ) : '?',
				$item['link']
			);
		}

		$message = sprintf(
			/* translators: 1: person's name, 2: list of posts, one per line, 3: link to the profile, 4: site name. */
			__( "Hi %1\$s,\n\nYou left unsaved work on these posts. WordPress keeps an autosave until you open the post again, and shows it only there. Each link opens the post with the restore window on that autosave.\n\n%2\$s\n\nTo stop these emails, untick the box under Unsaved work in your profile: %3\$s\n\n%4\$s", 'axle-block-restore' ),
			$user->display_name,
			implode( "\n", $lines ),
			get_edit_profile_url( (int) $user->ID ),
			wp_specialchars_decode( (string) get_bloginfo( 'name' ), ENT_QUOTES )
		);
		$subject = sprintf(
			/* translators: 1: number of posts, 2: site name. */
			_n( 'You left unsaved work on %1$d post on %2$s', 'You left unsaved work on %1$d posts on %2$s', count( $items ), 'axle-block-restore' ),
			count( $items ),
			wp_specialchars_decode( (string) get_bloginfo( 'name' ), ENT_QUOTES )
		);

		/**
		 * Filters the reminder mail before it is sent.
		 *
		 * Return an empty `to` to skip this person.
		 *
		 * @param array    $mail  `to`, `subject` and `message`.
		 * @param \WP_User $user  Person.
		 * @param array[]  $items Posts listed. Each: post_id, title, autosave_id, date_gmt, link.
		 */
		$mail = (array) apply_filters(
			'axle_block_restore_reminder_mail',
			array(
				'to'      => (string) $user->user_email,
				'subject' => $subject,
				'message' => $message,
			),
			$user,
			$items
		);
		if ( empty( $mail['to'] ) ) {
			return false;
		}

		// One mail per opted-in person per day at most, from WP-Cron; not bulk mail.
		$sent = (bool) wp_mail( (string) $mail['to'], (string) ( $mail['subject'] ?? $subject ), (string) ( $mail['message'] ?? $message ) ); // phpcs:ignore WordPressVIPMinimum.Functions.RestrictedFunctions.wp_mail_wp_mail
		if ( $sent ) {
			self::remember( $user, $items );

			/**
			 * Fires after an unsaved work reminder was sent.
			 *
			 * @param int     $user_id Person.
			 * @param array[] $items   Posts listed.
			 */
			do_action( 'axle_block_restore_reminder_sent', (int) $user->ID, $items );
		}

		return $sent;
	}

	/**
	 * Remembers which autosaves a person was told about, so the next run leaves them alone.
	 *
	 * @param \WP_User $user  Person.
	 * @param array[]  $items Posts listed.
	 */
	private static function remember( \WP_User $user, array $items ): void {
		$sent = self::sent( (int) $user->ID );
		foreach ( $items as $item ) {
			$sent[ (int) $item['post_id'] ] = (string) $item['date_gmt'];
		}
		// A note about a post whose autosave is long gone is of no use. Keep the newest.
		arsort( $sent );
		update_user_meta( (int) $user->ID, self::sent_key(), array_slice( $sent, 0, 200, true ) );
	}

	/**
	 * Schedules the daily run. A run with nobody opted in reads a bounded list and sends nothing.
	 */
	public function schedule(): void {
		if ( ! self::enabled() || wp_next_scheduled( self::CRON_EVENT ) ) {
			return;
		}

		wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CRON_EVENT );
	}
}
