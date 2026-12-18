<?php
/**
 * Footnotes that belong to a block that is put back.
 *
 * A footnote in a paragraph is only a marker in the block. The text of the note
 * lives in the post's `footnotes` meta, as JSON. Putting an old paragraph back
 * brings the marker, and the note text has to come back with it or the note is
 * empty. This class reads the notes from the revision the block came from, and
 * gives back the ones the post does not have.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Reads footnotes from revisions, serves them to the editor and merges them into a post.
 */
final class Footnotes implements Service {

	public const META_KEY = 'footnotes';

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( 'rest_api_init', array( $this, 'register_routes' ) );
	}

	/**
	 * Registers `GET /axle-block-restore/v1/footnotes/<post>`.
	 */
	public function register_routes(): void {
		register_rest_route(
			Autosaves::ROUTE_NAMESPACE,
			'/footnotes/(?P<post>\d+)',
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'get_items' ),
				'permission_callback' => array( $this, 'can_read' ),
				'args'                => array(
					'post'     => array(
						'type'     => 'integer',
						'required' => true,
					),
					'revision' => array(
						'type'    => 'integer',
						'default' => 0,
						'minimum' => 0,
					),
					'ids'      => array(
						'type'              => 'array',
						'items'             => array( 'type' => 'string' ),
						'default'           => array(),
						'sanitize_callback' => array( __CLASS__, 'clean_ids' ),
					),
				),
			)
		);
	}

	/**
	 * Whether footnotes are brought back for a post type.
	 *
	 * @param string $post_type Post type.
	 * @return bool
	 */
	public static function enabled_for( string $post_type ): bool {
		/**
		 * Filters whether restoring a block also brings back the footnotes it refers to.
		 *
		 * Off by default for post types that have no footnotes meta, which WordPress registers for post types with the editor, custom fields and revisions.
		 *
		 * @param bool   $enabled   Default true when WordPress registered the `footnotes` meta for the post type.
		 * @param string $post_type Post type.
		 */
		return (bool) apply_filters( 'axle_block_restore_footnotes_enabled', registered_meta_key_exists( 'post', self::META_KEY, $post_type ), $post_type );
	}

	/**
	 * Footnote IDs a text refers to, in the order they appear.
	 *
	 * @param string $markup Serialized block markup.
	 * @return string[]
	 */
	public static function ids_in( string $markup ): array {
		if ( false === strpos( $markup, 'data-fn' ) || ! preg_match_all( '/data-fn="([^"]+)"/', $markup, $found ) ) {
			return array();
		}

		return array_values( array_unique( $found[1] ) );
	}

	/**
	 * Keeps plain footnote IDs: letters, numbers and dashes, at most 100 of them.
	 *
	 * @param mixed $ids Raw list.
	 * @return string[]
	 */
	public static function clean_ids( $ids ): array {
		$ids = is_array( $ids ) ? $ids : wp_parse_list( (string) $ids );

		return array_slice( array_values( array_unique( array_filter( array_map( 'sanitize_key', array_map( 'strval', $ids ) ) ) ) ), 0, 100 );
	}

	/**
	 * Notes stored as JSON in the meta value.
	 *
	 * @param mixed $json Meta value.
	 * @return array<int,array{id:string,content:string}>
	 */
	public static function parse( $json ): array {
		$list = is_string( $json ) && '' !== $json ? json_decode( $json, true ) : null;
		if ( ! is_array( $list ) ) {
			return array();
		}

		$notes = array();
		foreach ( $list as $note ) {
			if ( is_array( $note ) && isset( $note['id'] ) && is_string( $note['id'] ) && '' !== $note['id'] ) {
				$notes[] = array(
					'id'      => $note['id'],
					'content' => isset( $note['content'] ) && is_string( $note['content'] ) ? $note['content'] : '',
				);
			}
		}

		return $notes;
	}

	/**
	 * The notes of a post or one of its revisions, for the IDs asked for.
	 *
	 * @param int      $post_id     Post the notes belong to.
	 * @param int      $revision_id Revision to read, or 0 for the post as it is now.
	 * @param string[] $ids         Footnote IDs.
	 * @return array<int,array{id:string,content:string}>
	 */
	public static function find( int $post_id, int $revision_id, array $ids ): array {
		if ( ! $ids ) {
			return array();
		}

		$source = $revision_id > 0 ? $revision_id : $post_id;
		$notes  = array();
		foreach ( self::parse( get_post_meta( $source, self::META_KEY, true ) ) as $note ) {
			if ( in_array( $note['id'], $ids, true ) ) {
				$note['content'] = wp_kses_post( $note['content'] );
				$notes[]         = $note;
			}
		}

		/**
		 * Filters the footnotes that come back with a restored block.
		 *
		 * @param array[]  $notes       Each: id, content.
		 * @param string[] $ids         Footnote IDs the block refers to.
		 * @param int      $post_id     Post the notes belong to.
		 * @param int      $revision_id Revision they were read from, or 0.
		 */
		$notes = (array) apply_filters( 'axle_block_restore_footnotes', $notes, $ids, $post_id, $revision_id );

		return array_values(
			array_filter(
				$notes,
				static function ( $note ): bool {
					return isset( $note['id'], $note['content'] ) && is_string( $note['id'] ) && is_string( $note['content'] );
				}
			)
		);
	}

	/**
	 * The current notes plus the ones in `$added` that the post does not have yet. A note the post has is never changed, unless its text is empty.
	 *
	 * @param string                                     $current Meta value now.
	 * @param array<int,array{id:string,content:string}> $added   Notes to add.
	 * @return array{json:string,added:array<int,array{id:string,content:string}>}
	 */
	public static function merge( string $current, array $added ): array {
		$notes = self::parse( $current );
		$new   = array();
		foreach ( $added as $note ) {
			if ( '' === trim( $note['content'] ) ) {
				continue;
			}
			// The editor adds an empty note for a marker it does not know yet, so an empty one counts as missing.
			$at = array_search( $note['id'], array_column( $notes, 'id' ), true );
			if ( false === $at ) {
				$notes[] = $note;
				$new[]   = $note;
			} elseif ( '' === trim( $notes[ $at ]['content'] ) ) {
				$notes[ $at ] = $note;
				$new[]        = $note;
			}
		}

		return array(
			'json'  => (string) wp_json_encode( $notes ),
			'added' => $new,
		);
	}

	/**
	 * Saves the notes a restored block refers to into a post. For WP-CLI; the editor does this in the browser.
	 *
	 * @param int    $post_id     Post.
	 * @param int    $source_id   Post the block came from.
	 * @param int    $revision_id Revision of that post, or 0.
	 * @param string $markup      Serialized markup of the restored block.
	 * @return array<int,array{id:string,content:string}> The notes that were added.
	 */
	public static function bring_back( int $post_id, int $source_id, int $revision_id, string $markup ): array {
		$post = get_post( $post_id );
		if ( ! $post || ! self::enabled_for( $post->post_type ) ) {
			return array();
		}

		$merged = self::merge( (string) get_post_meta( $post_id, self::META_KEY, true ), self::find( $source_id, $revision_id, self::ids_in( $markup ) ) );
		if ( $merged['added'] ) {
			update_post_meta( $post_id, self::META_KEY, wp_slash( $merged['json'] ) );

			/**
			 * Fires after the footnotes of a restored block were saved into a post.
			 *
			 * @param int     $post_id     Post.
			 * @param array[] $added       The notes that were added. Each: id, content.
			 * @param int     $revision_id Revision they came from, or 0.
			 */
			do_action( 'axle_block_restore_footnotes_restored', $post_id, $merged['added'], $revision_id );
		}

		return $merged['added'];
	}

	/**
	 * Permission for the route. The same answer for a post that is not there and one that is off limits.
	 *
	 * @param \WP_REST_Request $request Request.
	 * @return bool|\WP_Error
	 */
	public function can_read( $request ) {
		$post_id  = (int) $request['post'];
		$revision = (int) $request['revision'];
		$post     = get_post( $post_id );
		$allowed  = $post && Plugin::is_enabled( $post->post_type ) && self::enabled_for( $post->post_type ) && current_user_can( Plugin::capability( $post->post_type ) ) && current_user_can( 'edit_post', $post_id );
		if ( $allowed && $revision > 0 ) {
			$found   = wp_get_post_revision( $revision );
			$allowed = $found && (int) $found->post_parent === $post_id && Autosaves::can_see( $found );
		}

		if ( $allowed ) {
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
		return rest_ensure_response( self::find( (int) $request['post'], (int) $request['revision'], self::clean_ids( $request['ids'] ) ) );
	}
}
