<?php
/**
 * `wp axle-block-restore` commands.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Cli;

use AryanX\Axle\BlockRestore\Anchors;
use AryanX\Axle\BlockRestore\BlockRevisions;
use AryanX\Axle\BlockRestore\Reminders;
use AryanX\Axle\BlockRestore\DeadAnchors;
use AryanX\Axle\BlockRestore\Unsaved;

defined( 'ABSPATH' ) || exit;

/**
 * Find and restore single blocks of a post from the command line.
 *
 * The commands run as the shell user, so they do not check a logged-in user's
 * capabilities. Only WP-CLI and the editor put blocks back: the abilities only
 * read. Paths count real blocks only, from 0, separated by commas: `2` is the
 * third top-level block, `2,0` the first block inside it.
 */
final class Command {

	/**
	 * Reads revisions and puts blocks back.
	 *
	 * @var BlockRevisions
	 */
	private BlockRevisions $revisions;

	/**
	 * Sets up the command.
	 *
	 * @param BlockRevisions $revisions Reads revisions and puts blocks back.
	 */
	public function __construct( BlockRevisions $revisions ) {
		$this->revisions = $revisions;
	}

	/**
	 * Lists the revisions of a post, newest first.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID.
	 *
	 * [--limit=<number>]
	 * : How many of the newest revisions to list.
	 * ---
	 * default: 20
	 * ---
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore revisions 42
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function revisions( $args, $assoc_args ): void {
		$items = $this->revisions->list_revisions(
			array(
				'post_id' => $this->post_id( $args[0] ),
				'limit'   => (int) ( $assoc_args['limit'] ?? 20 ),
			)
		);
		$this->print_items( $items, array( 'id', 'date', 'author', 'autosave', 'blocks' ), $assoc_args );
	}

	/**
	 * Lists the autosaves other people left on a post, newest first.
	 *
	 * An autosave is replaced the next time its author edits, so restore what you
	 * need soon. Restore a block from one with `restore <post> <autosave-id> <path>`.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID.
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore autosaves 42
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function autosaves( $args, $assoc_args ): void {
		$items = $this->revisions->list_autosaves( array( 'post_id' => $this->post_id( $args[0] ) ) );
		$this->print_items( $items, array( 'id', 'date', 'author', 'blocks' ), $assoc_args );
	}

	/**
	 * Lists blocks that are in old revisions and no longer in the post.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID.
	 *
	 * [--revisions=<number>]
	 * : How many of the newest revisions to look through.
	 * ---
	 * default: 20
	 * ---
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore find-deleted 42
	 *
	 * @subcommand find-deleted
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function find_deleted( $args, $assoc_args ): void {
		$items = $this->revisions->find_deleted(
			array(
				'post_id'   => $this->post_id( $args[0] ),
				'revisions' => (int) ( $assoc_args['revisions'] ?? 20 ),
			)
		);
		$this->print_items( $items, array( 'revision_id', 'date', 'path', 'name', 'text' ), $assoc_args );
	}

	/**
	 * Finds text in old revisions and says whether that block is still in the post.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID.
	 *
	 * <text>
	 * : Text to look for, at least 2 characters.
	 *
	 * [--revisions=<number>]
	 * : How many of the newest revisions to look through.
	 * ---
	 * default: 20
	 * ---
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore find-text 42 "ten dollars"
	 *
	 * @subcommand find-text
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function find_text( $args, $assoc_args ): void {
		if ( mb_strlen( $args[1] ) < 2 ) {
			\WP_CLI::error( 'The text must be at least 2 characters.' );
		}
		$items = $this->revisions->find_text(
			array(
				'post_id'   => $this->post_id( $args[0] ),
				'text'      => $args[1],
				'revisions' => (int) ( $assoc_args['revisions'] ?? 20 ),
			)
		);
		$this->print_items( $items, array( 'revision_id', 'date', 'path', 'name', 'in_current', 'text' ), $assoc_args );
	}

	/**
	 * Shows every version one block had, newest first.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID.
	 *
	 * <path>
	 * : Position of the block in the post as it is now, counting real blocks from 0, one number per level, separated by commas.
	 *
	 * [--revisions=<number>]
	 * : How many of the newest revisions to look through.
	 * ---
	 * default: 100
	 * ---
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     # The history of the third top-level block.
	 *     wp axle-block-restore history 42 2
	 *
	 *     # The first block inside the third block.
	 *     wp axle-block-restore history 42 2,0 --format=json
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function history( $args, $assoc_args ): void {
		$history = $this->revisions->block_history(
			array(
				'post_id'   => $this->post_id( $args[0] ),
				'path'      => $this->path( $args[1] ),
				'revisions' => (int) ( $assoc_args['revisions'] ?? 100 ),
			)
		);
		if ( is_wp_error( $history ) ) {
			\WP_CLI::error( $history->get_error_message() );
		}

		$this->print_items( $history['entries'], array( 'type', 'revision_id', 'date', 'author', 'autosave', 'saves', 'text_changed', 'text' ), $assoc_args );
	}

	/**
	 * Puts one block from an old revision back into a post.
	 *
	 * Saves the post, which makes a new revision, so it can be undone.
	 * Without --user, WP-CLI saves the rest of the post as it is. With --user,
	 * that person's rights apply: for someone without the unfiltered_html
	 * capability, WordPress filters the whole post, as it does in the editor.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID.
	 *
	 * <revision>
	 * : ID of the revision to take the block from.
	 *
	 * <path>
	 * : Position of the block in that revision, counting real blocks from 0, separated by commas.
	 *
	 * [--mode=<mode>]
	 * : Insert the block at a top-level position, or replace the block at a path.
	 * ---
	 * default: insert
	 * options:
	 *   - insert
	 *   - replace
	 * ---
	 *
	 * [--position=<number>]
	 * : Insert: top-level position from 0. Default: the position it had in the revision.
	 *
	 * [--target-path=<path>]
	 * : Replace: path of the current block to replace. Default: the same path as in the revision.
	 *
	 * [--force]
	 * : Save even when someone else has the post open in the editor.
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore restore 42 108 2
	 *     wp axle-block-restore restore 42 108 2 --mode=replace --target-path=1
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function restore( $args, $assoc_args ): void {
		$input = array(
			'post_id'     => $this->post_id( $args[0] ),
			'revision_id' => (int) $args[1],
			'path'        => $this->path( $args[2] ),
			'mode'        => (string) ( $assoc_args['mode'] ?? 'insert' ),
			'force'       => ! empty( $assoc_args['force'] ),
		);
		if ( isset( $assoc_args['position'] ) ) {
			$input['position'] = (int) $assoc_args['position'];
		}
		if ( isset( $assoc_args['target-path'] ) ) {
			$input['target_path'] = $this->path( (string) $assoc_args['target-path'] );
		}

		$result = $this->revisions->restore_block( $input );
		if ( is_wp_error( $result ) ) {
			\WP_CLI::error( $result->get_error_message() );
		}

		\WP_CLI::success(
			sprintf(
				'Put %1$s back into post %2$d (%3$s, new revision %4$d%5$s).',
				$result['name'],
				$result['post_id'],
				$result['mode'],
				$result['revision_id'],
				$result['footnotes'] ? sprintf( ', %d footnotes brought back', $result['footnotes'] ) : ''
			)
		);
	}

	/**
	 * Lists posts with unsaved work: an autosave newer than the post's last save.
	 *
	 * Without --user, WP-CLI sees every autosave. With --user, only what that
	 * person may see: their own, and other people's when they may edit other
	 * people's posts.
	 *
	 * ## OPTIONS
	 *
	 * [--limit=<number>]
	 * : How many posts to list at most. The site's limit applies too.
	 * ---
	 * default: 20
	 * ---
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore unsaved
	 *     wp axle-block-restore unsaved --user=maria --format=json
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function unsaved( $args, $assoc_args ): void {
		unset( $args );
		$this->print_items( Unsaved::find( (int) ( $assoc_args['limit'] ?? 20 ) ), array( 'post_id', 'title', 'author', 'date_gmt', 'autosave_id' ), $assoc_args );
	}

	/**
	 * Lists the pages that link to anchors of a post.
	 *
	 * Reads the index of links, which is kept when posts are saved. Run
	 * `anchors-index` first on a site that had many posts before the plugin.
	 *
	 * ## OPTIONS
	 *
	 * <post>
	 * : Post ID that holds the anchors.
	 *
	 * [--anchor=<anchor>]
	 * : Only this anchor, without the #.
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore anchors 42
	 *     wp axle-block-restore anchors 42 --anchor=pricing --format=json
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function anchors( $args, $assoc_args ): void {
		$only  = isset( $assoc_args['anchor'] ) ? array( (string) $assoc_args['anchor'] ) : array();
		$items = array();
		foreach ( Anchors::links_to( $this->post_id( $args[0] ), $only ) as $anchor => $pages ) {
			foreach ( $pages as $page ) {
				$items[] = array(
					'anchor'  => (string) $anchor,
					'page_id' => $page['id'],
					'title'   => $page['title'],
					'self'    => $page['self'],
					'link'    => $page['link'],
				);
			}
		}
		$this->print_items( $items, array( 'anchor', 'page_id', 'title', 'self', 'link' ), $assoc_args );
	}

	/**
	 * Builds the index of links that end in an anchor, for every post, in batches.
	 *
	 * New and saved posts are indexed on their own. This is for the posts that
	 * were there before, and runs in the background on its own if not run here.
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore anchors-index
	 *
	 * @subcommand anchors-index
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function anchors_index( $args, $assoc_args ): void {
		unset( $args, $assoc_args );
		delete_option( Anchors::OPTION_AFTER );
		delete_option( Anchors::OPTION_DONE );
		$total = 0;
		do {
			$count  = Anchors::run_batch();
			$total += $count;
		} while ( ! Anchors::is_indexed() );
		wp_clear_scheduled_hook( Anchors::CRON_EVENT );

		\WP_CLI::success( sprintf( 'Indexed the links of %d posts.', $total ) );
	}

	/**
	 * Sends the unsaved work reminders now, or lists who would get one.
	 *
	 * Mails each person who opted in on their profile one list of their own
	 * autosaves that are newer than the post and at least a day old. An
	 * autosave is mailed once, until it is written to again.
	 *
	 * ## OPTIONS
	 *
	 * [--dry-run]
	 * : List who would get mail and for which posts, and send nothing.
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore remind --dry-run
	 *     wp axle-block-restore remind
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function remind( $args, $assoc_args ): void {
		unset( $args );
		$items = array();
		foreach ( Reminders::run( isset( $assoc_args['dry-run'] ) ) as $result ) {
			$items[] = array(
				'user_id' => $result['user_id'],
				'email'   => $result['email'],
				'posts'   => implode( ',', $result['posts'] ),
				'sent'    => $result['sent'] ? 'yes' : 'no',
			);
		}
		$this->print_items( $items, array( 'user_id', 'email', 'posts', 'sent' ), $assoc_args );
	}

	/**
	 * Lists the links on the site that jump to an anchor their page no longer has.
	 *
	 * Reads the result of the last check, which runs in the background once a day.
	 * With --rescan it checks every indexed link now. Run `anchors-index` first
	 * on a site that had many posts before the plugin.
	 *
	 * ## OPTIONS
	 *
	 * [--rescan]
	 * : Check every link now instead of reading the last result.
	 *
	 * [--limit=<number>]
	 * : Most links to list.
	 * ---
	 * default: 200
	 * ---
	 *
	 * [--format=<format>]
	 * : Output format.
	 * ---
	 * default: table
	 * options:
	 *   - table
	 *   - json
	 *   - csv
	 *   - yaml
	 *   - count
	 * ---
	 *
	 * ## EXAMPLES
	 *
	 *     wp axle-block-restore dead-anchors
	 *     wp axle-block-restore dead-anchors --rescan --format=json
	 *
	 * @subcommand dead-anchors
	 *
	 * @param string[]             $args       Positional arguments.
	 * @param array<string,string> $assoc_args Flags.
	 */
	public function dead_anchors( $args, $assoc_args ): void {
		unset( $args );
		if ( isset( $assoc_args['rescan'] ) ) {
			if ( ! Anchors::is_indexed() ) {
				\WP_CLI::error( 'The index of links is not complete. Run: wp axle-block-restore anchors-index' );
			}
			$result = DeadAnchors::scan_now();
			// The other formats are read by scripts, so nothing else may be printed with them.
			if ( 'table' === ( $assoc_args['format'] ?? 'table' ) ) {
				\WP_CLI::log( sprintf( 'Found %d links to anchors that are gone.', $result['total'] ) );
			}
		}

		$items = array();
		foreach ( DeadAnchors::find( (int) ( $assoc_args['limit'] ?? 200 ) ) as $item ) {
			$items[] = array(
				'page_id'      => $item['post_id'],
				'title'        => $item['title'],
				'anchor'       => $item['anchor'],
				'target_id'    => $item['target'],
				'target_title' => $item['target_title'],
				'link'         => $item['link'],
			);
		}
		$this->print_items( $items, array( 'page_id', 'title', 'anchor', 'target_id', 'target_title', 'link' ), $assoc_args );
	}

	/**
	 * A post ID that exists.
	 *
	 * @param string $value Argument.
	 * @return int
	 */
	private function post_id( string $value ): int {
		$post_id = (int) $value;
		if ( $post_id < 1 || ! get_post( $post_id ) ) {
			\WP_CLI::error( sprintf( 'Post %s does not exist.', $value ) );
		}

		return $post_id;
	}

	/**
	 * A block path from "2,0".
	 *
	 * @param string $value Argument.
	 * @return int[]
	 */
	private function path( string $value ): array {
		$parts = array_filter( array_map( 'trim', explode( ',', $value ) ), 'is_numeric' );
		if ( ! $parts ) {
			\WP_CLI::error( 'The path must be numbers separated by commas, such as 2 or 2,0.' );
		}

		return array_map( 'intval', $parts );
	}

	/**
	 * Prints rows, with lists and booleans as text.
	 *
	 * @param array[]              $items      Rows.
	 * @param string[]             $fields     Columns for the table.
	 * @param array<string,string> $assoc_args Flags.
	 */
	private function print_items( array $items, array $fields, array $assoc_args ): void {
		$format = (string) ( $assoc_args['format'] ?? 'table' );
		if ( 'json' !== $format && 'yaml' !== $format ) {
			$items = array_map(
				static function ( array $item ): array {
					return array_map(
						static function ( $value ) {
							if ( is_array( $value ) ) {
								return implode( ',', $value );
							}

							return is_bool( $value ) ? ( $value ? 'yes' : 'no' ) : $value;
						},
						$item
					);
				},
				$items
			);
		}

		\WP_CLI\Utils\format_items( $format, $items, $fields );
	}
}
