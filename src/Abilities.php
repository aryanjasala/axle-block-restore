<?php
/**
 * Abilities: read-only lookups of single blocks in old revisions, for AI agents and other Abilities API clients.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Registers Axle Block Restore's abilities on WordPress 6.9 and later.
 *
 * Every ability only reads: it lists revisions, finds deleted or changed text,
 * or reads the history of one block, in a post the person may edit. None of
 * them changes anything. Putting a block back is done in the editor, or with
 * `wp axle-block-restore restore`.
 *
 * The abilities read saved revisions and the person's own autosave only.
 * Other people's unsaved work stays in the editor, for those allowed to see it.
 */
final class Abilities implements Service {

	public const CATEGORY = 'axle-block-restore';

	/**
	 * Reads the revisions, leaving other people's autosaves out.
	 *
	 * @var BlockRevisions
	 */
	private BlockRevisions $revisions;

	/**
	 * Sets up the abilities.
	 */
	public function __construct() {
		$this->revisions = new BlockRevisions( false );
	}

	/**
	 * Hooks into the Abilities API when WordPress has it.
	 */
	public function register(): void {
		if ( ! function_exists( 'wp_register_ability' ) ) {
			return;
		}

		add_action( 'wp_abilities_api_categories_init', array( $this, 'register_category' ) );
		add_action( 'wp_abilities_api_init', array( $this, 'register_abilities' ) );
	}

	/**
	 * Registers the Axle Block Restore category.
	 */
	public function register_category(): void {
		if ( ! function_exists( 'wp_register_ability_category' ) ) {
			return;
		}

		wp_register_ability_category(
			self::CATEGORY,
			array(
				'label'       => __( 'Axle Block Restore', 'axle-block-restore' ),
				'description' => __( 'Find blocks that were deleted or changed in the old revisions of a post, and read the history of one block. Read-only.', 'axle-block-restore' ),
			)
		);
	}

	/**
	 * Registers the abilities. All of them are read-only.
	 */
	public function register_abilities(): void {
		$post_id   = array(
			'type'        => 'integer',
			'minimum'     => 1,
			'description' => __( 'ID of the post, page or other item.', 'axle-block-restore' ),
		);
		$revisions = array(
			'type'        => 'integer',
			'minimum'     => 1,
			'maximum'     => $this->revisions->max_revisions(),
			'default'     => 20,
			'description' => __( 'How many of the newest revisions to look through.', 'axle-block-restore' ),
		);
		$path      = array(
			'type'        => 'array',
			'items'       => array(
				'type'    => 'integer',
				'minimum' => 0,
			),
			'minItems'    => 1,
			'description' => __( 'Block position from 0, one number per level: [2] is the third top-level block, [2, 0] the first block inside it.', 'axle-block-restore' ),
		);
		$found     = array(
			'type'  => 'array',
			'items' => array(
				'type'       => 'object',
				'properties' => array(
					'revision_id' => array( 'type' => 'integer' ),
					'date'        => array( 'type' => 'string' ),
					'path'        => $path,
					'name'        => array( 'type' => 'string' ),
					'text'        => array( 'type' => 'string' ),
					'in_current'  => array( 'type' => 'boolean' ),
				),
			),
		);

		$this->ability(
			'list-revisions',
			__( 'List revisions', 'axle-block-restore' ),
			__( 'Revisions of a post, newest first, with who saved each one. Read-only.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'post_id' => $post_id,
					'limit'   => $revisions,
				),
				'required'             => array( 'post_id' ),
				'additionalProperties' => false,
			),
			array(
				'type'  => 'array',
				'items' => array(
					'type'       => 'object',
					'properties' => array(
						'id'       => array( 'type' => 'integer' ),
						'date'     => array( 'type' => 'string' ),
						'author'   => array( 'type' => 'string' ),
						'autosave' => array( 'type' => 'boolean' ),
						'blocks'   => array( 'type' => 'integer' ),
					),
				),
			),
			array( $this->revisions, 'list_revisions' )
		);

		$this->ability(
			'block-history',
			__( 'Get the history of one block', 'axle-block-restore' ),
			__( 'Every version one block had in the revisions of a post, newest first: who changed it, when, what the text was before, and whether it was removed and added back. Name the block by its path in the post as it is now. Read-only.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'post_id'   => $post_id,
					'path'      => $path,
					'revisions' => array(
						'type'        => 'integer',
						'minimum'     => 1,
						'maximum'     => $this->revisions->max_history_revisions(),
						'default'     => 100,
						'description' => __( 'How many of the newest revisions to look through.', 'axle-block-restore' ),
					),
				),
				'required'             => array( 'post_id', 'path' ),
				'additionalProperties' => false,
			),
			array(
				'type'       => 'object',
				'properties' => array(
					'post_id'           => array( 'type' => 'integer' ),
					'path'              => $path,
					'name'              => array( 'type' => 'string' ),
					'revisions_checked' => array( 'type' => 'integer' ),
					'entries'           => array(
						'type'  => 'array',
						'items' => array(
							'type'       => 'object',
							'properties' => array(
								'type'               => array(
									'type'        => 'string',
									'enum'        => array( 'first', 'added', 'edited', 'removed', 'readded' ),
									'description' => 'first: the oldest version found. added: the block appears. edited: it changed. removed: it is gone from this save on. readded: it came back.',
								),
								'revision_id'        => array( 'type' => 'integer' ),
								'current'            => array(
									'type'        => 'boolean',
									'description' => 'True for the version in the post now when it is newer than the newest revision.',
								),
								'date'               => array( 'type' => 'string' ),
								'author'             => array( 'type' => 'string' ),
								'autosave'           => array( 'type' => 'boolean' ),
								'path'               => $path,
								'text'               => array( 'type' => 'string' ),
								'previous_text'      => array( 'type' => 'string' ),
								'text_changed'       => array( 'type' => 'boolean' ),
								'attributes_changed' => array(
									'type'  => 'array',
									'items' => array( 'type' => 'string' ),
								),
								'inner_changed'      => array( 'type' => 'boolean' ),
								'saves'              => array(
									'type'        => 'integer',
									'description' => 'How many saves kept this version.',
								),
							),
						),
					),
				),
			),
			array( $this->revisions, 'block_history' )
		);

		$this->ability(
			'find-deleted',
			__( 'Find deleted blocks', 'axle-block-restore' ),
			__( 'Blocks whose text is in an old revision but no longer in the post, newest revision first, each with its revision and its path in that revision. Read-only: put a block back in the editor.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'post_id'   => $post_id,
					'revisions' => $revisions,
				),
				'required'             => array( 'post_id' ),
				'additionalProperties' => false,
			),
			$found,
			array( $this->revisions, 'find_deleted' )
		);

		$this->ability(
			'find-text',
			__( 'Find text in old revisions', 'axle-block-restore' ),
			__( 'Blocks in old revisions that contain the given text, newest first, and whether that block is still in the post. Read-only.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'post_id'   => $post_id,
					'text'      => array(
						'type'      => 'string',
						'minLength' => 2,
					),
					'revisions' => $revisions,
				),
				'required'             => array( 'post_id', 'text' ),
				'additionalProperties' => false,
			),
			$found,
			array( $this->revisions, 'find_text' )
		);

		$this->ability(
			'list-unsaved-work',
			__( 'List my unsaved work', 'axle-block-restore' ),
			__( 'Posts where the current person has an autosave newer than the last save, newest first. Only their own work, on posts they may edit. Read-only.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'limit' => array(
						'type'    => 'integer',
						'minimum' => 1,
						'maximum' => 100,
						'default' => 20,
					),
				),
				'additionalProperties' => false,
			),
			array(
				'type'  => 'array',
				'items' => array(
					'type'       => 'object',
					'properties' => array(
						'post_id'     => array( 'type' => 'integer' ),
						'title'       => array( 'type' => 'string' ),
						'post_type'   => array( 'type' => 'string' ),
						'autosave_id' => array( 'type' => 'integer' ),
						'date_gmt'    => array( 'type' => 'string' ),
					),
				),
			),
			array( $this, 'list_unsaved' ),
			array( $this, 'can_list_unsaved' )
		);

		$this->ability(
			'list-anchor-links',
			__( 'List pages that link to an anchor', 'axle-block-restore' ),
			__( 'Pages that link to anchors of a post, such as /about/#team, by anchor. With no anchor named, every anchor something links to. Read-only.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'post_id' => $post_id,
					'anchor'  => array(
						'type'        => 'string',
						'description' => __( 'One anchor, without the #.', 'axle-block-restore' ),
					),
				),
				'required'             => array( 'post_id' ),
				'additionalProperties' => false,
			),
			array(
				'type'                 => 'object',
				'additionalProperties' => array(
					'type'  => 'array',
					'items' => array(
						'type'       => 'object',
						'properties' => array(
							'id'    => array( 'type' => 'integer' ),
							'title' => array( 'type' => 'string' ),
							'link'  => array( 'type' => 'string' ),
							'self'  => array( 'type' => 'boolean' ),
						),
					),
				),
			),
			array( $this, 'list_anchor_links' )
		);

		$this->ability(
			'list-dead-anchors',
			__( 'List links to anchors that are gone', 'axle-block-restore' ),
			__( 'Links on the site that end in an #anchor their page no longer has, from the last check. Only pages the current person may edit. Read-only.', 'axle-block-restore' ),
			array(
				'type'                 => 'object',
				'properties'           => array(
					'limit' => array(
						'type'    => 'integer',
						'minimum' => 1,
						'maximum' => 200,
						'default' => 50,
					),
				),
				'additionalProperties' => false,
			),
			array(
				'type'  => 'array',
				'items' => array(
					'type'       => 'object',
					'properties' => array(
						'post_id'      => array( 'type' => 'integer' ),
						'title'        => array( 'type' => 'string' ),
						'link'         => array( 'type' => 'string' ),
						'anchor'       => array( 'type' => 'string' ),
						'target_id'    => array( 'type' => 'integer' ),
						'target_title' => array( 'type' => 'string' ),
					),
				),
			),
			array( $this, 'list_dead_anchors' ),
			array( $this, 'can_list_unsaved' )
		);
	}

	/**
	 * Permission: editing this post, in a post type that has Axle Block Restore, with the capability the editor asks for.
	 *
	 * @param array|null $input Ability input.
	 * @return bool
	 */
	public function can_edit( $input = null ): bool {
		$post = get_post( (int) ( ( (array) $input )['post_id'] ?? 0 ) );

		// The same capability the editor asks for, so a site that narrowed the filter narrows the abilities too, and edit_post for this post.
		return $post && Plugin::is_enabled( $post->post_type ) && current_user_can( Plugin::capability( $post->post_type ) ) && current_user_can( 'edit_post', $post->ID );
	}

	/**
	 * Permission for the unsaved work list: anybody who can edit posts. The list holds only their own work on posts they may edit.
	 *
	 * @return bool
	 */
	public function can_list_unsaved(): bool {
		return current_user_can( 'edit_posts' );
	}

	/**
	 * Execute callback of `list-unsaved-work`. Leaves other people's autosaves out, as the other abilities do.
	 *
	 * @param array|null $input Ability input.
	 * @return array[]
	 */
	public function list_unsaved( $input = null ): array {
		return array_map(
			static function ( array $item ): array {
				return array(
					'post_id'     => $item['post_id'],
					'title'       => $item['title'],
					'post_type'   => $item['post_type'],
					'autosave_id' => $item['autosave_id'],
					'date_gmt'    => $item['date_gmt'],
				);
			},
			Unsaved::find( (int) ( ( (array) $input )['limit'] ?? 20 ), true )
		);
	}

	/**
	 * Execute callback of `list-anchor-links`.
	 *
	 * @param array|null $input Ability input.
	 * @return array
	 */
	public function list_anchor_links( $input = null ): array {
		$input = (array) $input;
		$found = Anchors::links_to( (int) $input['post_id'], isset( $input['anchor'] ) ? array( (string) $input['anchor'] ) : array() );
		foreach ( $found as $anchor => $pages ) {
			$found[ $anchor ] = array_map(
				static function ( array $page ): array {
					return array(
						'id'    => $page['id'],
						'title' => $page['title'],
						'link'  => $page['link'],
						'self'  => $page['self'],
					);
				},
				$pages
			);
		}

		return $found;
	}

	/**
	 * Execute callback of `list-dead-anchors`.
	 *
	 * @param array|null $input Ability input.
	 * @return array[]
	 */
	public function list_dead_anchors( $input = null ): array {
		return array_map(
			static function ( array $item ): array {
				return array(
					'post_id'      => $item['post_id'],
					'title'        => $item['title'],
					'link'         => $item['link'],
					'anchor'       => $item['anchor'],
					'target_id'    => $item['target'],
					'target_title' => $item['target_title'],
				);
			},
			DeadAnchors::find( (int) ( ( (array) $input )['limit'] ?? 50 ) )
		);
	}

	/**
	 * Registers one ability in the Axle Block Restore category.
	 *
	 * @param string   $name        Name without the namespace.
	 * @param string   $label       Label.
	 * @param string   $description What it does, for people and agents.
	 * @param array    $input       Input schema.
	 * @param array    $output      Output schema.
	 * @param callable $execute     Execute callback. It only reads.
	 * @param callable $permission  Permission callback. Default: editing the post the input names.
	 */
	private function ability( string $name, string $label, string $description, array $input, array $output, callable $execute, ?callable $permission = null ): void {
		wp_register_ability(
			self::CATEGORY . '/' . $name,
			array(
				'label'               => $label,
				'description'         => $description,
				'category'            => self::CATEGORY,
				'input_schema'        => $input,
				'output_schema'       => $output,
				'execute_callback'    => $execute,
				'permission_callback' => $permission ?? array( $this, 'can_edit' ),
				'meta'                => array(
					'annotations'  => array(
						'readonly'    => true,
						'destructive' => false,
						'idempotent'  => true,
					),
					'show_in_rest' => true,
					// Clients such as the MCP adapter only list abilities marked public:
					// `public` from WordPress 7.1, `mcp.public` for the adapter on 6.9 and 7.0.
					'public'       => true,
					'mcp'          => array( 'public' => true ),
				),
			)
		);
	}
}
