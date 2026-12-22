<?php
/**
 * Single blocks in the revisions of a post: find them, read their history, put one back.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * The work behind the WP-CLI commands and the read-only abilities.
 *
 * In the editor, the plugin guesses which old block matches which current one.
 * The commands do not need the guess: they find text that was deleted or
 * changed, then name the exact block to bring back by its revision and path. A
 * path counts real blocks only, from 0: `[2]` is the third top-level block and
 * `[2, 0]` the first block inside it.
 *
 * A restore saves the post through wp_update_post(), so it is a new revision
 * itself and can be undone like any other change. Only WP-CLI restores: no
 * ability changes a post.
 */
final class BlockRevisions {

	private const MATCHES = 50;

	/**
	 * Whether other people's autosaves are read, for those allowed to see them.
	 *
	 * @var bool
	 */
	private bool $others_autosaves;

	/**
	 * Sets up the reader.
	 *
	 * @param bool $others_autosaves Read other people's autosaves too, for those allowed to see them. The abilities pass false, so they only read saved revisions and the person's own autosave.
	 */
	public function __construct( bool $others_autosaves = true ) {
		$this->others_autosaves = $others_autosaves;
	}

	/**
	 * Revisions of a post.
	 *
	 * @param array|null $input post_id, limit.
	 * @return array[]
	 */
	public function list_revisions( $input = null ): array {
		$input = (array) $input;
		$items = array();

		foreach ( $this->revisions( (int) $input['post_id'], (int) ( $input['limit'] ?? 20 ) ) as $revision ) {
			$author  = get_userdata( (int) $revision->post_author );
			$items[] = array(
				'id'       => (int) $revision->ID,
				'date'     => gmdate( 'c', (int) strtotime( $revision->post_date_gmt . ' UTC' ) ),
				'author'   => $author ? $author->display_name : '',
				'autosave' => false !== wp_is_post_autosave( $revision ),
				'blocks'   => count( $this->real_indexes( parse_blocks( $revision->post_content ) ) ),
			);
		}

		return $items;
	}

	/**
	 * The autosaves other people left on a post, for WP-CLI.
	 *
	 * @param array|null $input post_id.
	 * @return array[]
	 */
	public function list_autosaves( $input = null ): array {
		$items = array();
		if ( ! $this->others_autosaves ) {
			return $items;
		}

		foreach ( Autosaves::for_post( (int) ( (array) $input )['post_id'] ) as $autosave ) {
			$items[] = array(
				'id'     => (int) $autosave['id'],
				'date'   => gmdate( 'c', (int) strtotime( $autosave['date_gmt'] . ' UTC' ) ),
				'author' => (string) $autosave['author'],
				'blocks' => count( $this->real_indexes( parse_blocks( (string) $autosave['content'] ) ) ),
			);
		}

		return $items;
	}

	/**
	 * The versions one block had.
	 *
	 * @param array|null $input post_id, path, revisions.
	 * @return array|\WP_Error
	 */
	public function block_history( $input = null ) {
		$input   = (array) $input;
		$post_id = (int) $input['post_id'];
		$post    = get_post( $post_id );
		$path    = array_map( 'intval', (array) $input['path'] );

		if ( ! $post ) {
			return new \WP_Error( 'axle_block_restore_post', __( 'That post does not exist.', 'axle-block-restore' ) );
		}

		$revisions = array();
		foreach ( $this->revisions( $post_id, (int) ( $input['revisions'] ?? 100 ), $this->max_history_revisions() ) as $revision ) {
			$author      = get_userdata( (int) $revision->post_author );
			$revisions[] = array(
				'id'       => (int) $revision->ID,
				'date'     => gmdate( 'c', (int) strtotime( $revision->post_date_gmt . ' UTC' ) ),
				'author'   => $author ? $author->display_name : '',
				'autosave' => false !== wp_is_post_autosave( $revision ),
				'blocks'   => parse_blocks( $revision->post_content ),
			);
		}

		/**
		 * Filters how alike two versions of a block must be for the block history to follow it from one revision to the next.
		 *
		 * @param array $settings `similarity`: the share of words two versions share (default 0.5). `position_similarity`: the share needed when the block is the same type at the same place (default 0.2).
		 * @param int   $post_id  Post.
		 */
		$settings = (array) apply_filters(
			'axle_block_restore_history_similarity',
			array(
				'similarity'          => Timeline::SIMILARITY,
				'position_similarity' => Timeline::POSITION_SIMILARITY,
			),
			$post_id
		);

		$history = Timeline::build( parse_blocks( $post->post_content ), $path, $revisions, $settings );
		if ( null === $history ) {
			return new \WP_Error( 'axle_block_restore_path', __( 'The post has no block at this path.', 'axle-block-restore' ) );
		}

		/**
		 * Fires after the history of a block was read through the abilities or WP-CLI.
		 *
		 * @param int   $post_id Post.
		 * @param int[] $path    Position of the block in the post.
		 * @param array $history The block name, revisions looked through and entries.
		 */
		do_action( 'axle_block_restore_history_read', $post_id, $path, $history );

		return array_merge(
			array(
				'post_id' => $post_id,
				'path'    => $path,
			),
			$history
		);
	}

	/**
	 * Blocks that were deleted.
	 *
	 * @param array|null $input post_id, revisions.
	 * @return array[]
	 */
	public function find_deleted( $input = null ): array {
		$input = (array) $input;

		return $this->search(
			(int) $input['post_id'],
			(int) ( $input['revisions'] ?? 20 ),
			static function ( string $text, bool $in_current ): bool {
				return ! $in_current;
			}
		);
	}

	/**
	 * Blocks containing some text.
	 *
	 * @param array|null $input post_id, text, revisions.
	 * @return array[]
	 */
	public function find_text( $input = null ): array {
		$input  = (array) $input;
		$needle = $this->normalize( (string) ( $input['text'] ?? '' ) );

		return $this->search(
			(int) $input['post_id'],
			(int) ( $input['revisions'] ?? 20 ),
			static function ( string $text ) use ( $needle ): bool {
				return '' !== $needle && false !== stripos( $text, $needle );
			}
		);
	}

	/**
	 * Puts one block back, for WP-CLI.
	 *
	 * @param array|null $input post_id, revision_id, path, mode, position, target_path, force.
	 * @return array|\WP_Error
	 */
	public function restore_block( $input = null ) {
		$input       = (array) $input;
		$post_id     = (int) $input['post_id'];
		$revision_id = (int) $input['revision_id'];
		$path        = array_map( 'intval', (array) $input['path'] );
		$mode        = 'replace' === ( $input['mode'] ?? 'insert' ) ? 'replace' : 'insert';
		$post        = get_post( $post_id );
		$revision    = wp_get_post_revision( $revision_id );

		if ( ! $post || ! $revision || (int) $revision->post_parent !== $post_id || ! $this->may_read( $revision ) ) {
			return new \WP_Error( 'axle_block_restore_revision', __( 'That revision does not belong to this post.', 'axle-block-restore' ) );
		}

		$block = $this->node_at( parse_blocks( $revision->post_content ), $path );
		if ( ! $block ) {
			return new \WP_Error( 'axle_block_restore_path', __( 'That revision has no block at this path.', 'axle-block-restore' ) );
		}

		if ( empty( $input['force'] ) ) {
			if ( ! function_exists( 'wp_check_post_lock' ) ) {
				require_once ABSPATH . 'wp-admin/includes/post.php';
			}
			$editing = wp_check_post_lock( $post_id );
			if ( $editing ) {
				$user = get_userdata( (int) $editing );
				return new \WP_Error(
					'axle_block_restore_locked',
					/* translators: %s: user name. */
					sprintf( __( '%s has this post open in the editor, and saving now could overwrite their work. Try again later, or add --force.', 'axle-block-restore' ), $user ? $user->display_name : __( 'Someone', 'axle-block-restore' ) )
				);
			}
		}

		$blocks = parse_blocks( $post->post_content );
		if ( 'replace' === $mode ) {
			$target = isset( $input['target_path'] ) ? array_map( 'intval', (array) $input['target_path'] ) : $path;
			if ( ! $this->replace_at( $blocks, $target, $block ) ) {
				return new \WP_Error( 'axle_block_restore_target', __( 'The post has no block at the target path.', 'axle-block-restore' ) );
			}
			$where = $target;
		} else {
			$where = array( $this->insert_at( $blocks, (int) ( $input['position'] ?? $path[0] ), $block ) );
		}

		// Nobody is signed in on the command line, so WordPress would run its content filter and strip iframes, forms and
		// attributes from a block that is already stored. A signed-in user keeps their own filter.
		$unfiltered = 0 === get_current_user_id();
		if ( $unfiltered ) {
			kses_remove_filters();
		}
		$saved = wp_update_post(
			array(
				'ID'           => $post_id,
				'post_content' => wp_slash( serialize_blocks( $blocks ) ),
			),
			true
		);
		if ( $unfiltered ) {
			kses_init();
		}
		if ( is_wp_error( $saved ) ) {
			return $saved;
		}

		// The text of a footnote lives in the post's meta, not in the block, so it comes back separately.
		$footnotes = Footnotes::bring_back( $post_id, $post_id, $revision_id, serialize_block( $block ) );

		/**
		 * Fires after a block from an old revision is saved back into a post.
		 *
		 * The JavaScript `axleBlockRestore.restored` action is the editor's
		 * counterpart; this one covers restores made with WP-CLI.
		 *
		 * @param int    $post_id     Post.
		 * @param array  $block       The restored block, as parse_blocks() returns it.
		 * @param int    $revision_id Revision it came from.
		 * @param string $mode        insert or replace.
		 */
		do_action( 'axle_block_restore_restored', $post_id, $block, $revision_id, $mode );

		$latest = $this->revisions( $post_id, 1 );

		return array(
			'post_id'     => $post_id,
			'mode'        => $mode,
			'name'        => $this->name( $block ),
			'path'        => $where,
			'revision_id' => $latest ? (int) $latest[0]->ID : 0,
			'footnotes'   => count( $footnotes ),
		);
	}

	/**
	 * Most revisions one search looks through.
	 *
	 * @return int
	 */
	public function max_revisions(): int {
		/**
		 * Filters how many revisions the find abilities and commands may look through at most.
		 *
		 * @param int $max Default 50.
		 */
		return max( 1, (int) apply_filters( 'axle_block_restore_max_revisions', 50 ) );
	}

	/**
	 * Most revisions the block history may look through.
	 *
	 * @return int
	 */
	public function max_history_revisions(): int {
		/**
		 * Filters how many revisions the block history ability and command may look through at most.
		 *
		 * @param int $max Default 200.
		 */
		return max( 1, (int) apply_filters( 'axle_block_restore_history_max_revisions', 200 ) );
	}

	/**
	 * Revisions of a post, newest first.
	 *
	 * @param int $post_id Post.
	 * @param int $limit   How many.
	 * @param int $max     The most that may be asked for. Default the limit for searches.
	 * @return \WP_Post[]
	 */
	private function revisions( int $post_id, int $limit, int $max = 0 ): array {
		return array_values(
			array_filter(
				wp_get_post_revisions(
					$post_id,
					array(
						'posts_per_page' => max( 1, min( $max > 0 ? $max : $this->max_revisions(), $limit ) ),
						'orderby'        => 'date ID',
						'order'          => 'DESC',
					)
				),
				array( $this, 'may_read' )
			)
		);
	}

	/**
	 * Whether a revision may be read: Autosaves::can_see() decides, and other people's autosaves are left out when this reader skips them.
	 *
	 * @param \WP_Post $revision Revision.
	 * @return bool
	 */
	public function may_read( \WP_Post $revision ): bool {
		if ( ! $this->others_autosaves && Autosaves::is_others( $revision ) ) {
			return false;
		}

		return Autosaves::can_see( $revision );
	}

	/**
	 * Blocks in revisions that a test accepts, each text reported once, newest revision first.
	 *
	 * @param int      $post_id   Post.
	 * @param int      $revisions How many revisions to look through.
	 * @param callable $accept    ( string $text, bool $in_current ) => bool.
	 * @return array[]
	 */
	private function search( int $post_id, int $revisions, callable $accept ): array {
		$post = get_post( $post_id );
		if ( ! $post ) {
			return array();
		}

		$current = array();
		foreach ( $this->leaves( parse_blocks( $post->post_content ) ) as $leaf ) {
			$current[ $leaf['text'] ] = true;
		}

		$found = array();
		$seen  = array();
		foreach ( $this->revisions( $post_id, $revisions ) as $revision ) {
			foreach ( $this->leaves( parse_blocks( $revision->post_content ) ) as $leaf ) {
				$in_current = isset( $current[ $leaf['text'] ] );
				if ( isset( $seen[ $leaf['text'] ] ) || ! $accept( $leaf['text'], $in_current ) ) {
					continue;
				}
				$seen[ $leaf['text'] ] = true;
				$found[]               = array(
					'revision_id' => (int) $revision->ID,
					'date'        => gmdate( 'c', (int) strtotime( $revision->post_date_gmt . ' UTC' ) ),
					'path'        => $leaf['path'],
					'name'        => $leaf['name'],
					'text'        => mb_substr( $leaf['text'], 0, 300 ),
					'in_current'  => $in_current,
				);
				if ( count( $found ) >= self::MATCHES ) {
					return $found;
				}
			}
		}

		return $found;
	}

	/**
	 * Blocks without inner blocks that have text, with their paths.
	 *
	 * @param array $blocks Parsed blocks.
	 * @param int[] $prefix Path of the block they sit in.
	 * @return array[] Each with path, name and text.
	 */
	private function leaves( array $blocks, array $prefix = array() ): array {
		$leaves = array();
		foreach ( $this->real_indexes( $blocks ) as $position => $raw ) {
			$block = $blocks[ $raw ];
			$path  = array_merge( $prefix, array( $position ) );
			if ( ! empty( $block['innerBlocks'] ) ) {
				$leaves = array_merge( $leaves, $this->leaves( $block['innerBlocks'], $path ) );
				continue;
			}
			$text = $this->normalize( (string) $block['innerHTML'] );
			if ( '' !== $text ) {
				$leaves[] = array(
					'path' => $path,
					'name' => $this->name( $block ),
					'text' => $text,
				);
			}
		}

		return $leaves;
	}

	/**
	 * The block at a path.
	 *
	 * @param array $blocks Parsed blocks.
	 * @param int[] $path   Path.
	 * @return array|null
	 */
	private function node_at( array $blocks, array $path ): ?array {
		$indexes = $this->real_indexes( $blocks );
		$first   = array_shift( $path );
		if ( null === $first || ! isset( $indexes[ $first ] ) ) {
			return null;
		}

		$block = $blocks[ $indexes[ $first ] ];

		return $path ? $this->node_at( $block['innerBlocks'], $path ) : $block;
	}

	/**
	 * Replaces the block at a path with another block.
	 *
	 * Nested blocks keep their place in innerContent, because one block takes the place of one block.
	 *
	 * @param array $blocks Parsed blocks, changed in place.
	 * @param int[] $path   Path.
	 * @param array $block  New block.
	 * @return bool Whether there was a block at the path.
	 */
	private function replace_at( array &$blocks, array $path, array $block ): bool {
		$indexes = $this->real_indexes( $blocks );
		$first   = array_shift( $path );
		if ( null === $first || ! isset( $indexes[ $first ] ) ) {
			return false;
		}

		$raw = $indexes[ $first ];
		if ( ! $path ) {
			$blocks[ $raw ] = $block;
			return true;
		}

		return $this->replace_at( $blocks[ $raw ]['innerBlocks'], $path, $block );
	}

	/**
	 * Inserts a block at a top-level position, with the blank line WordPress puts between blocks.
	 *
	 * @param array $blocks   Parsed top-level blocks, changed in place.
	 * @param int   $position Position from 0 among real blocks, clamped to the end.
	 * @param array $block    Block.
	 * @return int The position it ended up at.
	 */
	private function insert_at( array &$blocks, int $position, array $block ): int {
		$indexes   = $this->real_indexes( $blocks );
		$position  = max( 0, min( $position, count( $indexes ) ) );
		$separator = array(
			'blockName'    => null,
			'attrs'        => array(),
			'innerBlocks'  => array(),
			'innerHTML'    => "\n\n",
			'innerContent' => array( "\n\n" ),
		);

		if ( isset( $indexes[ $position ] ) ) {
			array_splice( $blocks, $indexes[ $position ], 0, array( $block, $separator ) );
		} else {
			array_push( $blocks, $separator, $block );
		}

		return $position;
	}

	/**
	 * Raw indexes of real blocks: everything except the blank lines between blocks.
	 *
	 * @param array $blocks Parsed blocks.
	 * @return int[] Position among real blocks => raw index.
	 */
	private function real_indexes( array $blocks ): array {
		$indexes = array();
		foreach ( $blocks as $raw => $block ) {
			if ( null !== $block['blockName'] || '' !== trim( (string) $block['innerHTML'] ) ) {
				$indexes[] = (int) $raw;
			}
		}

		return $indexes;
	}

	/**
	 * Block name; classic content without block markup counts as core/freeform.
	 *
	 * @param array $block Parsed block.
	 * @return string
	 */
	private function name( array $block ): string {
		return null === $block['blockName'] ? 'core/freeform' : (string) $block['blockName'];
	}

	/**
	 * Text of some HTML, for comparing blocks across revisions.
	 *
	 * @param string $html HTML.
	 * @return string
	 */
	private function normalize( string $html ): string {
		return trim( (string) preg_replace( '/\s+/u', ' ', html_entity_decode( wp_strip_all_tags( $html ), ENT_QUOTES, 'UTF-8' ) ) );
	}
}
