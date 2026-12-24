<?php
/**
 * Editor scripts and styles.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore\Editor;

use AryanX\Axle\BlockRestore\Admin\FamilyLine;
use AryanX\Axle\BlockRestore\Anchors;
use AryanX\Axle\BlockRestore\Autosaves;
use AryanX\Axle\BlockRestore\Footnotes;
use AryanX\Axle\BlockRestore\Plugin;
use AryanX\Axle\BlockRestore\Rest\PostSearch;
use AryanX\Axle\BlockRestore\Service;
use const AryanX\Axle\BlockRestore\PLUGIN_FILE;
use const AryanX\Axle\BlockRestore\VERSION;

defined( 'ABSPATH' ) || exit;

/**
 * Loads the three editor scripts in the post editor and the Site Editor.
 *
 * The matching script has no WordPress dependencies (it is unit tested in
 * Node), the components script builds the restore window on top of it, and
 * the index script adds the menu entries.
 */
final class Assets implements Service {

	/**
	 * Adds the hooks.
	 */
	public function register(): void {
		add_action( 'enqueue_block_editor_assets', array( $this, 'enqueue' ) );
	}

	/**
	 * Enqueues the scripts in the post editor for post types with revisions, and in the Site Editor.
	 *
	 * The Site Editor edits many things, so the script gets the list of post
	 * types it may offer restores for and checks the one being edited.
	 */
	public function enqueue(): void {
		$screen = get_current_screen();
		if ( ! $screen ) {
			return;
		}

		$post_types = Plugin::editable_post_types();
		if ( 'post' === $screen->base ) {
			// The post editor keeps following `axle_block_restore_post_types`; the Site Editor types have their own filter.
			if ( ! in_array( $screen->post_type, $post_types, true ) || ! in_array( $screen->post_type, Plugin::post_types(), true ) ) {
				return;
			}
		} elseif ( 'site-editor' !== $screen->base || ! $post_types ) {
			return;
		}

		$url = plugins_url( 'assets/', PLUGIN_FILE );

		wp_register_script( 'axle-block-restore-matching', $url . 'js/matching.js', array(), VERSION, true );
		$config = array(
			'postTypes'       => $post_types,
			'copyPostTypes'   => PostSearch::source_post_types(),
			// Other people's autosaves are only listed in the post editor, to people who may edit other people's posts. The server checks again for every post.
			'canSeeAutosaves' => 'post' === $screen->base && current_user_can( Autosaves::capability( (string) $screen->post_type ) ),
			'userId'          => get_current_user_id(),
			// Footnotes come back with a restored block in the post editor, for post types that have them.
			'footnotes'       => 'post' === $screen->base && Footnotes::enabled_for( (string) $screen->post_type ),
			// The anchor guard lists the pages that link to an anchor of the post being edited.
			'anchorGuard'     => 'post' === $screen->base && Anchors::enabled_for( (string) $screen->post_type ),
			// Blocks removed since the last save are watched in the post editor only: the Site Editor saves many things at once.
			'sinceSave'       => 'post' === $screen->base,
			// The "Works well with" line at the bottom of the restore window, empty when there is nothing to say.
			'worksWith'       => FamilyLine::line(),
		);
		wp_add_inline_script( 'axle-block-restore-matching', 'window.axleBlockRestore.config = ' . wp_json_encode( $config ) . ';' );
		wp_register_script(
			'axle-block-restore-components',
			$url . 'js/components.js',
			array(
				'axle-block-restore-matching',
				'wp-a11y',
				'wp-api-fetch',
				'wp-block-editor',
				'wp-blocks',
				'wp-components',
				'wp-core-data',
				'wp-data',
				'wp-date',
				'wp-editor',
				'wp-element',
				'wp-hooks',
				'wp-i18n',
				'wp-notices',
				'wp-url',
			),
			VERSION,
			true
		);

		$index_dependencies = array( 'axle-block-restore-components', 'wp-data', 'wp-hooks', 'wp-plugins' );
		// The command palette arrived in WordPress 6.3. Without it the menu entries still work.
		if ( wp_script_is( 'wp-commands', 'registered' ) ) {
			$index_dependencies[] = 'wp-commands';
		}
		wp_enqueue_script( 'axle-block-restore', $url . 'js/index.js', $index_dependencies, VERSION, true );

		wp_set_script_translations( 'axle-block-restore-components', 'axle-block-restore' );
		wp_set_script_translations( 'axle-block-restore', 'axle-block-restore' );

		wp_enqueue_style( 'axle-block-restore', $url . 'editor.css', array( 'wp-components' ), VERSION );
	}
}
