/**
 * Axle Block Restore: the restore window and its parts.
 *
 * Exposes window.axleBlockRestore.RestoreModal. Matching logic lives in
 * matching.js so it can be unit tested without WordPress.
 *
 * @param {Object} wp       The WordPress script globals.
 * @param {Object} matching The helpers from matching.js.
 */
( function ( wp, matching ) {
	'use strict';

	const el = wp.element.createElement;
	const { Fragment, useState, useEffect, useMemo, useRef } = wp.element;
	const { __, sprintf, _n } = wp.i18n;
	const { BlockPreview } = wp.blockEditor;
	const { Modal, Button, Spinner, Notice, ToggleControl, SearchControl, SelectControl, Card, CardHeader, CardBody, PanelBody, TabPanel, ExternalLink } = wp.components;
	const { useSelect, useDispatch } = wp.data;
	const { parse, serialize, cloneBlock, createBlock, getBlockType } = wp.blocks;
	const { addQueryArgs } = wp.url;
	const { dateI18n, getSettings: getDateSettings, humanTimeDiff } = wp.date;
	const { applyFilters, doAction } = wp.hooks;
	const speak = ( message, politeness ) => ( wp.a11y && wp.a11y.speak ? wp.a11y.speak( message, politeness ) : undefined );

	/**
	 * Revisions loaded at a time. Read when the window opens, so filters added by
	 * scripts that load later still count.
	 *
	 * @return {number} Between 1 and 100, the most the REST API allows.
	 */
	function perPage() {
		/**
		 * Filters how many revisions load at a time.
		 *
		 * @param {number} perPage Default 50.
		 */
		return Math.min( 100, Math.max( 1, parseInt( applyFilters( 'axleBlockRestore.revisionsPerPage', 50 ), 10 ) || 50 ) );
	}

	/**
	 * Revisions the removed blocks view looks through. Read when the window opens.
	 *
	 * @return {number} Between 1 and 100.
	 */
	function removedRevisions() {
		/**
		 * Filters how many of the newest revisions the removed blocks view looks through.
		 *
		 * @param {number} count Default 20. Limited to 1 to 100.
		 */
		return Math.min( 100, Math.max( 1, parseInt( applyFilters( 'axleBlockRestore.removedRevisions', 20 ), 10 ) || 20 ) );
	}

	/**
	 * How alike two blocks of one type must be for the newer to count as an edit of the older, not a removal.
	 *
	 * @return {number} Between 0 and 1.
	 */
	function removedSimilarity() {
		/**
		 * Filters how similar the text of a block now must be to an old block for that old block to count as edited, not removed.
		 *
		 * @param {number} similarity Default 0.6, the share of words the two have in common. 1 means only an identical block hides a removal.
		 */
		const value = parseFloat( applyFilters( 'axleBlockRestore.removedSimilarity', 0.6 ) );
		return isNaN( value ) ? 0.6 : Math.min( 1, Math.max( 0, value ) );
	}

	/**
	 * Post types the "Another post" view may copy blocks from. The server limits the list too.
	 *
	 * @return {string[]} Post types, empty when the view is off.
	 */
	function copyPostTypes() {
		const types = ( config().copyPostTypes || [] ).slice();

		/**
		 * Filters the post types blocks can be copied from in the "Another post" view.
		 *
		 * Return an empty array to hide the view. The search endpoint applies the PHP filter
		 * `axle_block_restore_copy_post_types` as well, so this can only narrow the list.
		 *
		 * @param {string[]} postTypes Default the post types the user can edit that have Axle Block Restore.
		 */
		const filtered = applyFilters( 'axleBlockRestore.copyPostTypes', types );
		return Array.isArray( filtered ) ? filtered.filter( ( type ) => types.indexOf( type ) !== -1 ) : types;
	}

	/**
	 * Revisions the block history looks through before it asks to look further. Read when the window opens.
	 *
	 * @return {number} Between 1 and 1000.
	 */
	function historyRevisions() {
		/**
		 * Filters how many revisions the block history looks through before it offers to look further back.
		 *
		 * @param {number} count Default 200. Limited to 1 to 1000.
		 */
		return Math.min( 1000, Math.max( 1, parseInt( applyFilters( 'axleBlockRestore.historyRevisions', 200 ), 10 ) || 200 ) );
	}

	/**
	 * How alike two versions of a block must be for the history to count them as one block.
	 *
	 * @return {{similarity: number, positionSimilarity: number}} Thresholds from 0 to 1.
	 */
	function historySettings() {
		/**
		 * Filters how alike two versions of a block must be for the block history to follow it from one revision to the next,
		 * and for the whole-post view to compare a block of a revision with the same block now.
		 *
		 * @param {{similarity: number, positionSimilarity: number}} settings `similarity`: the share of words two versions share (default 0.5). `positionSimilarity`: the share needed when the block sits at the same place and is the same type (default 0.2).
		 */
		const settings = applyFilters( 'axleBlockRestore.historySimilarity', { similarity: 0.5, positionSimilarity: 0.2 } );
		return settings && 'object' === typeof settings ? settings : {};
	}
	const MAX_CANDIDATES = 6;
	const MAX_HISTORY_ENTRIES = 20;
	const MAX_SOURCE_BLOCKS = 30;

	// Blocks whose inner blocks are not part of their own entity (a template part is a document of its own), so they are never compared.
	const OWN_NOTHING_INSIDE = [ 'core/template-part', 'core/post-content', 'core/block' ];

	// The five tones, as the intents of core's Badge.
	const INTENTS = { good: 'success', warning: 'warning', error: 'error', info: 'info', neutral: 'default' };

	/**
	 * A short label with a tone, in the markup of core's Badge component.
	 *
	 * Core does not export Badge to the `wp.components` global, but its stylesheet is
	 * loaded with the rest of the components, so the same classes get the same look.
	 *
	 * @param {Object} props Tone (good, warning, error, info, neutral), state name for styling hooks, and the label.
	 * @return {Element} Badge.
	 */
	function Tone( { tone, state, children } ) {
		return el(
			'span',
			{ className: 'components-badge is-' + INTENTS[ tone ] + ' axle-block-restore-badge axle-block-restore-badge--' + state },
			el( 'span', { className: 'components-badge__flex-wrapper' }, el( 'span', { className: 'components-badge__content' }, children ) )
		);
	}

	/**
	 * Tone of a block's state in a revision.
	 *
	 * @type {Object<string, string>}
	 */
	const STATE_TONES = { same: 'good', changed: 'warning', missing: 'error', match: 'info', found: 'info', added: 'good', removed: 'error', edited: 'info', first: 'neutral', readded: 'good', current: 'warning' };

	/**
	 * Settings of the plugin, printed by PHP.
	 *
	 * @return {{postTypes: string[], canSeeAutosaves: boolean, userId: number}} Post types the current user can restore blocks in, whether the user may see other people's autosaves, and who the user is.
	 */
	function config() {
		return ( window.axleBlockRestore && window.axleBlockRestore.config ) || { postTypes: [], canSeeAutosaves: false, userId: 0, footnotes: false, anchorGuard: false };
	}

	/**
	 * Which post, template, template part or pattern a block belongs to.
	 *
	 * A block inside a template part (in the Site Editor, edited from inside a
	 * template) belongs to that template part, so its revisions are the part's.
	 * Everything else belongs to the entity being edited.
	 *
	 * @param {Function} select   The data registry's select.
	 * @param {string}   clientId Block, or null for the whole entity being edited.
	 * @return {{postType: string, id: (number|string)}} Entity.
	 */
	function resolveEntity( select, clientId ) {
		const editor = select( 'core/editor' );
		let postType = editor.getCurrentPostType();
		let id = editor.getCurrentPostId();

		if ( clientId ) {
			const blockEditor = select( 'core/block-editor' );
			const part = blockEditor
				.getBlockParents( clientId, true )
				.map( ( parentId ) => blockEditor.getBlock( parentId ) )
				.find( ( block ) => block && 'core/template-part' === block.name && block.attributes.slug );

			if ( part ) {
				const theme = part.attributes.theme || ( select( 'core' ).getCurrentTheme() || {} ).stylesheet;
				if ( theme ) {
					postType = 'wp_template_part';
					id = theme + '//' + part.attributes.slug;
				}
			}
		}

		return { postType, id };
	}

	/**
	 * Whether the entity has revisions this plugin can restore from.
	 *
	 * @param {{postType: string}} entity Result of resolveEntity().
	 * @return {boolean} True when the server listed the post type for this user.
	 */
	function isSupported( entity ) {
		return !! entity.postType && config().postTypes.indexOf( entity.postType ) !== -1;
	}

	/**
	 * Attribute names of a block type that hold an HTML id: the anchor, and any attribute that is saved as the `id` of the markup.
	 *
	 * @param {string} blockName Block type name.
	 * @return {string[]} Attribute names.
	 */
	function anchorKeysFor( blockName ) {
		const type = getBlockType( blockName );
		const schema = ( type && type.attributes ) || {};
		const keys = [ 'anchor' ];

		Object.keys( schema ).forEach( ( name ) => {
			if ( schema[ name ] && 'attribute' === schema[ name ].source && 'id' === schema[ name ].attribute && -1 === keys.indexOf( name ) ) {
				keys.push( name );
			}
		} );

		return keys;
	}

	/**
	 * A copy of a block that is safe to put in the post: new client IDs, and no anchor the post already uses.
	 *
	 * An anchor that is taken gets "-copy" added (then "-copy-2"). When the copy
	 * replaces a block, that block's own anchors count as free, and its Note
	 * thread (`metadata.noteId`) stays on the new block. Any other copy loses the
	 * Note link, as it would otherwise point at the original's thread.
	 *
	 * @param {Object} block       Block from a revision, another post or the removed list.
	 * @param {string} [replacing] Client ID of the block the copy takes the place of.
	 * @return {Object} Block to insert.
	 */
	function freshCopy( block, replacing ) {
		let copy = cloneBlock( matching.withoutNoteIds( block ) );

		// A copy never shares the Note thread of the block it came from. A block that replaces another one keeps that block's thread.
		const kept = replacing ? wp.data.select( 'core/block-editor' ).getBlock( replacing ) : null;
		const keptNote = kept && kept.attributes.metadata ? kept.attributes.metadata.noteId : undefined;
		if ( undefined !== keptNote ) {
			copy = Object.assign( {}, copy, { attributes: Object.assign( {}, copy.attributes, { metadata: Object.assign( {}, copy.attributes.metadata, { noteId: keptNote } ) } ) } );
		}

		/**
		 * Filters whether a block put into the post from an old version gets unique anchors.
		 *
		 * When true, an anchor that another block in the post already uses is changed on the copy, so the post
		 * never ends up with two elements with the same id.
		 *
		 * @param {boolean} unique Default true.
		 * @param {Object}  block  The block being inserted.
		 */
		if ( ! applyFilters( 'axleBlockRestore.uniqueAnchors', true, copy ) ) {
			return copy;
		}

		const reader = wp.data.select( 'core/block-editor' );
		const taken = matching.collectAnchors( reader.getBlocks(), anchorKeysFor );
		const replaced = replacing ? reader.getBlock( replacing ) : null;
		if ( replaced ) {
			matching.collectAnchors( [ replaced ], anchorKeysFor ).forEach( ( id ) => taken.delete( id ) );
		}

		return matching.uniqueAnchors( copy, taken, anchorKeysFor );
	}

	/**
	 * Selects a block and scrolls the canvas to it, for the "Compare" button of the restore notice.
	 *
	 * @param {string} clientId Block client ID.
	 */
	function scrollToBlock( clientId ) {
		wp.data.dispatch( 'core/block-editor' ).selectBlock( clientId );
		window.setTimeout( () => {
			const frame = document.querySelector( 'iframe[name="editor-canvas"]' );
			const doc = frame && frame.contentDocument ? frame.contentDocument : document;
			const node = doc.getElementById( 'block-' + clientId ) || document.getElementById( 'block-' + clientId );
			if ( node && node.scrollIntoView ) {
				node.scrollIntoView( { block: 'center', behavior: 'smooth' } );
			}
		}, 50 );
	}

	/**
	 * Whether a block is in the editor. The editor quietly leaves a new block out where a
	 * template lock, or the list of blocks a place allows, refuses it.
	 *
	 * @param {string} clientId Block client ID.
	 * @return {boolean} True when the block is there.
	 */
	function inEditor( clientId ) {
		return !! wp.data.select( 'core/block-editor' ).getBlock( clientId );
	}

	/**
	 * Brings back the footnotes a restored block refers to.
	 *
	 * A footnote in a paragraph is a marker in the block. Its text lives in the post's `footnotes` meta, so a block put
	 * back from an old revision has notes with no text unless the text comes back too. This reads the notes from the
	 * revision the block came from and adds the ones the post does not have. A note the post has is left as it is.
	 * Runs after the restore, in the background: the restore itself never waits for it.
	 *
	 * @param {Object}        block      The block that was restored.
	 * @param {number|string} revisionId Revision it came from, or "current" for the live version of the source post.
	 * @param {number}        sourceId   Post the revision belongs to.
	 */
	function bringBackFootnotes( block, revisionId, sourceId ) {
		const editor = wp.data.select( 'core/editor' );
		const meta = editor.getEditedPostAttribute( 'meta' );
		const now = wp.data.select( 'core/block-editor' ).getBlock( block.clientId ) || block;
		const ids = matching.footnoteIds( serialize( [ now ] ) );

		/**
		 * Filters whether restoring a block also brings back the footnotes it refers to.
		 *
		 * @param {boolean} enabled Default true in the post editor, for post types that have footnotes.
		 * @param {Object}  block   The restored block.
		 */
		if ( ! ids.length || ! config().footnotes || ! meta || 'string' !== typeof meta.footnotes || ! applyFilters( 'axleBlockRestore.footnotesEnabled', true, block ) ) {
			return;
		}

		const revision = parseInt( revisionId, 10 );
		wp.apiFetch( {
			path: addQueryArgs( '/axle-block-restore/v1/footnotes/' + Number( sourceId ), { revision: revision > 0 ? revision : 0, ids } ),
		} ).then(
			( notes ) => {
				const current = wp.data.select( 'core/editor' ).getEditedPostAttribute( 'meta' ) || {};
				const merged = matching.mergeFootnotes( current.footnotes, Array.isArray( notes ) ? notes : [] );
				if ( ! merged.added.length ) {
					return;
				}
				wp.data.dispatch( 'core/editor' ).editPost( { meta: Object.assign( {}, current, { footnotes: merged.json } ) } );

				/**
				 * Filters the message shown after footnotes came back with a restored block.
				 *
				 * @param {string}   message Default "Brought back 2 footnotes."
				 * @param {Object[]} notes   The notes that were added.
				 */
				const message = applyFilters(
					'axleBlockRestore.footnotesMessage',
					sprintf(
						/* translators: %d: number of footnotes brought back with the block. */
						_n( 'Brought back %d footnote.', 'Brought back %d footnotes.', merged.added.length, 'axle-block-restore' ),
						merged.added.length
					),
					merged.added
				);
				wp.data.dispatch( 'core/notices' ).createSuccessNotice( message, { type: 'snackbar' } );
				speak( message, 'polite' );

				/**
				 * Fires after the footnotes of a restored block were added to the post.
				 *
				 * @param {Object}   details            What happened.
				 * @param {Object[]} details.notes      The notes that were added: id and content.
				 * @param {Object}   details.block      The restored block.
				 * @param {number}   details.revisionId Revision they came from, or 0 for the live version.
				 */
				doAction( 'axleBlockRestore.footnotesRestored', { notes: merged.added, block, revisionId: revision > 0 ? revision : 0 } );
			},
			() => {
				wp.data.dispatch( 'core/notices' ).createWarningNotice( __( 'The block was restored, but its footnotes could not be brought back. They may be empty.', 'axle-block-restore' ), { isDismissible: true } );
			}
		);
	}

	/**
	 * Attributes that turn a block's attributes into others when merged in: every key of `next`, and nothing for keys only `now` has.
	 *
	 * @param {Object} now  Attributes the block has.
	 * @param {Object} next Attributes it should have.
	 * @return {Object} Attributes for updateBlockAttributes().
	 */
	function attributesFor( now, next ) {
		const out = Object.assign( {}, next );
		Object.keys( now || {} ).forEach( ( key ) => {
			if ( ! ( key in out ) ) {
				out[ key ] = undefined;
			}
		} );
		return out;
	}

	// IDs of the notices a restore shows. One at a time: a new restore replaces the notice of the one before.
	const RESTORE_NOTICES = [ 'axle-block-restore-copy', 'axle-block-restore-restored' ];
	let stopWatching = () => undefined;

	/**
	 * Takes a restore's notice away once the restored block is edited or gone, so its Undo never takes back more than the restore.
	 *
	 * @param {string} noticeId Notice to take away.
	 * @param {string} clientId The restored block.
	 */
	function watchRestored( noticeId, clientId ) {
		stopWatching();
		const reader = wp.data.select( 'core/block-editor' );
		let seen = reader.getBlock( clientId );
		const print = seen ? matching.signature( seen ) : '';
		let unsubscribe = () => undefined;
		const stop = () => {
			unsubscribe();
			if ( stopWatching === stop ) {
				stopWatching = () => undefined;
			}
		};

		unsubscribe = wp.data.subscribe( () => {
			if ( ! wp.data.select( 'core/notices' ).getNotices().some( ( notice ) => notice.id === noticeId ) ) {
				stop();
				return;
			}
			const now = reader.getBlock( clientId );
			if ( now === seen ) {
				return;
			}
			// A new object for the same block can mean nothing changed, so compare what it holds.
			if ( now && matching.signature( now ) === print ) {
				seen = now;
				return;
			}
			stop();
			wp.data.dispatch( 'core/notices' ).removeNotice( noticeId );
		} );
		stopWatching = stop;
	}

	/**
	 * Whether a revision is an autosave.
	 *
	 * @param {Object} revision Revision from the REST API.
	 * @return {boolean} True for autosaves.
	 */
	function isAutosave( revision ) {
		return !! revision.slug && revision.slug.indexOf( '-autosave-' ) !== -1;
	}

	/**
	 * Role of each attribute of a block type: content, style or keep.
	 *
	 * Read when a restore window opens, so filters added by scripts that load later still count.
	 *
	 * @param {string} blockName Block type name.
	 * @return {function(string): string} Role of an attribute name.
	 */
	function roleResolver( blockName ) {
		const type = getBlockType( blockName );
		const schema = ( type && type.attributes ) || {};

		/**
		 * Filters the attribute names that count as style when restoring only the styling or only the content.
		 *
		 * @param {string[]} names     Default style, className, align, layout, backgroundColor, textColor, fontSize, fontFamily, gradient, borderColor.
		 * @param {string}   blockName Block type name.
		 */
		const styleNames = applyFilters( 'axleBlockRestore.styleAttributes', matching.STYLE_ATTRIBUTES.slice(), blockName );

		return ( name ) => {
			const fallback = matching.attributeRole( name, schema[ name ], Array.isArray( styleNames ) ? styleNames : matching.STYLE_ATTRIBUTES );

			/**
			 * Filters whether an attribute is content, style, or kept as it is now by a partial restore.
			 *
			 * "Restore content only" takes the content attributes and inner blocks from the revision. "Restore styling
			 * only" takes the style attributes. Attributes with the role "keep" are never taken from the revision.
			 *
			 * @param {string} role      "content", "style" or "keep". Default from the block.json role, the attribute's source and the style list.
			 * @param {string} name      Attribute name.
			 * @param {string} blockName Block type name.
			 * @param {Object} schema    The attribute's definition from block.json, if any.
			 */
			const role = applyFilters( 'axleBlockRestore.attributeRole', fallback, name, blockName, schema[ name ] );
			return -1 !== [ 'content', 'style', 'keep' ].indexOf( role ) ? role : fallback;
		};
	}

	/**
	 * The ways a block can be restored.
	 *
	 * @return {string[]} Some of "replace", "content" and "style".
	 */
	function restoreModes() {
		/**
		 * Filters the ways one block can be restored from a revision.
		 *
		 * @param {string[]} modes Default replace, content, style. Unknown names are dropped, and replace is always kept.
		 */
		const modes = applyFilters( 'axleBlockRestore.restoreModes', [ 'replace', 'content', 'style' ] );
		return [ 'replace', 'content', 'style' ].filter( ( mode ) => 'replace' === mode || ( Array.isArray( modes ) && modes.indexOf( mode ) !== -1 ) );
	}

	/**
	 * Type, text and fingerprint of a block, used for every comparison.
	 *
	 * @param {Object} block Parsed block.
	 * @return {{block: Object, name: string, title: string, text: string, print: string}} Description.
	 */
	function describe( block ) {
		const type = getBlockType( block.name );
		const print = serialize( [ block ] ).trim();

		return {
			block,
			name: block.name,
			title: type ? type.title : block.name,
			text: matching.textFromMarkup( print ),
			print,
		};
	}

	/**
	 * Parses a revision once and describes its blocks, top level and nested.
	 *
	 * Template revisions come from the templates controller: their `id` is the
	 * template's ID, the revision's own ID is `wp_id`, and the date is `modified`
	 * in the site's time zone.
	 *
	 * @param {Object} revision Revision from the REST API.
	 * @return {Object} Revision with `top` and `all` block lists, `id` and `when`.
	 */
	function prepare( revision ) {
		const blocks = parse( ( revision.content && revision.content.raw ) || '' );

		return Object.assign( {}, revision, {
			id: revision.wp_id || revision.id,
			// date_gmt has no zone marker; adding "Z" makes it UTC. dateI18n shows either in the site's time zone.
			when: revision.date_gmt ? revision.date_gmt + 'Z' : revision.modified,
			top: blocks.map( describe ),
			all: matching.flatten( blocks ).map( ( item ) => Object.assign( describe( item.block ), { path: item.path } ) ),
		} );
	}

	/**
	 * Loads revisions page by page, newest first.
	 *
	 * Asks for raw content only: requesting "rendered" would make the server
	 * render every revision.
	 *
	 * @param {Object} post Entity: post type, ID, REST base and namespace.
	 * @return {Object} Revisions, loading flag, error, empty flag, loadMore() and retry().
	 */
	function useRevisions( post ) {
		const PER_PAGE = useMemo( perPage, [] );
		const [ revisions, setRevisions ] = useState( [] );
		const [ page, setPage ] = useState( 1 );
		const [ attempt, setAttempt ] = useState( 0 );
		const [ hasMore, setHasMore ] = useState( false );
		const [ loading, setLoading ] = useState( true );
		const [ error, setError ] = useState( null );
		const [ none, setNone ] = useState( false );

		useEffect( () => {
			if ( ! post.restBase || ! post.id ) {
				return;
			}
			setError( null );
			// A template or part that still comes from the theme's files has no post, so no revisions to ask for.
			setNone( !! post.fromTheme );
			if ( post.fromTheme ) {
				setLoading( false );
				return;
			}
			setLoading( true );
			wp.apiFetch( {
				path: addQueryArgs( `/${ post.restNamespace }/${ post.restBase }/${ post.id }/revisions`, {
					context: 'edit',
					per_page: PER_PAGE,
					page,
					_fields: 'id,wp_id,author,modified,date_gmt,slug,content.raw,axle_block_restore_author',
				} ),
			} )
				.then( ( items ) => {
					// A revision saved while the window is open shifts the pages, so skip ones already listed.
					setRevisions( ( previous ) => {
						const seen = new Set( previous.map( ( revision ) => revision.id ) );
						// Somebody else's autosave is unsaved work, not history. It is listed apart, and only for people who may see it.
						const mine = ( item ) => ! isAutosave( item ) || undefined === item.author || Number( item.author ) === Number( config().userId );
						return previous.concat( items.filter( mine ).map( prepare ).filter( ( item ) => ! seen.has( item.id ) ) );
					} );
					setHasMore( items.length === PER_PAGE );
				} )
				.catch( ( fetchError ) => {
					// A template that still comes from the theme's files has no revisions to list.
					if ( fetchError && 'rest_invalid_template' === fetchError.code ) {
						setNone( true );
					} else {
						setError( ( fetchError && fetchError.message ) || __( 'Could not load revisions. Check your connection, then try again.', 'axle-block-restore' ) );
					}
				} )
				.finally( () => setLoading( false ) );
		}, [ post.id, post.restBase, post.restNamespace, post.fromTheme, page, attempt, PER_PAGE ] );

		return { revisions, loading, error, none, hasMore, loadMore: () => setPage( page + 1 ), retry: () => setAttempt( attempt + 1 ) };
	}

	/**
	 * Other people's autosaves of a post: their unsaved work.
	 *
	 * Only asked for when the server says the person may see them. The server
	 * checks again, per post, and answers with nothing otherwise.
	 *
	 * @param {Object} post Entity: post type and ID.
	 * @return {Object[]} Prepared autosaves, newest first, each with `foreignAutosave: true`.
	 */
	function useAutosaves( post ) {
		const [ items, setItems ] = useState( [] );
		const allowed = !! config().canSeeAutosaves && config().postTypes.indexOf( post.postType ) !== -1 && Number( post.id ) > 0;

		useEffect( () => {
			if ( ! allowed ) {
				return undefined;
			}
			let cancelled = false;
			wp.apiFetch( { path: '/axle-block-restore/v1/autosaves/' + Number( post.id ) } ).then(
				( found ) => {
					if ( ! cancelled ) {
						setItems( found.map( ( item ) => Object.assign( prepare( item ), { foreignAutosave: true } ) ) );
					}
				},
				() => {
					if ( ! cancelled ) {
						setItems( [] );
					}
				}
			);
			return () => {
				cancelled = true;
			};
		}, [ allowed, post.id ] );

		return items;
	}

	/**
	 * Text with every match of a query wrapped in <mark>.
	 *
	 * @param {Object} props Text and query.
	 * @return {Element} Highlighted text.
	 */
	function Highlight( { text, query } ) {
		const needle = ( query || '' ).trim();
		if ( needle.length < 2 ) {
			return text;
		}

		const parts = [];
		const lower = text.toLowerCase();
		const target = needle.toLowerCase();
		let from = 0;
		let at = lower.indexOf( target );

		while ( at !== -1 ) {
			parts.push( text.slice( from, at ), el( 'mark', { key: at }, text.slice( at, at + needle.length ) ) );
			from = at + needle.length;
			at = lower.indexOf( target, from );
		}
		parts.push( text.slice( from ) );

		return el( Fragment, null, ...parts );
	}

	/**
	 * Word-level changes from the current text to the revision's text.
	 *
	 * @param {Object} props Text before and text after, and a label for assistive technology.
	 * @return {Element} Paragraph with <del> and <ins>.
	 */
	function DiffView( { before, after, label } ) {
		return el(
			'p',
			{ className: 'axle-block-restore-diff', 'aria-label': label || __( 'Changes this restore would make', 'axle-block-restore' ) },
			matching.wordDiff( before, after ).map( ( part, index ) => {
				if ( 'same' === part.type ) {
					return part.text;
				}
				return el( 'added' === part.type ? 'ins' : 'del', { key: index }, part.text );
			} )
		);
	}

	/**
	 * A value from block attributes in a few characters.
	 *
	 * @param {*} value Attribute value.
	 * @return {string} Short text.
	 */
	function shortValue( value ) {
		if ( undefined === value ) {
			return __( 'not set', 'axle-block-restore' );
		}
		const text = 'string' === typeof value ? value : JSON.stringify( value );
		return text.length > 48 ? text.slice( 0, 47 ) + '…' : text;
	}

	/**
	 * Settings that a restore would change, one line each.
	 *
	 * @param {Object} props Changed attributes from matching.changedAttributes().
	 * @return {Element|null} List.
	 */
	function SettingChanges( { changes } ) {
		if ( ! changes.length ) {
			return null;
		}

		return el(
			'ul',
			{ className: 'axle-block-restore-settings', 'aria-label': __( 'Settings that would change', 'axle-block-restore' ) },
			changes.map( ( change ) =>
				el(
					'li',
					{ key: change.name },
					el( 'code', null, change.name ),
					' ',
					/* translators: 1: value now, 2: value in the revision. */
					sprintf( __( '%1$s to %2$s', 'axle-block-restore' ), shortValue( change.before ), shortValue( change.after ) )
				)
			)
		);
	}

	/**
	 * What differs inside a block that holds other blocks, with a restore button for each.
	 *
	 * Shows nothing when the inner blocks match. The summary line counts blocks
	 * that restoring the whole block would add, remove and change.
	 *
	 * @param {Object} props Block in the revision, block now (or null), and the restore callback.
	 * @return {Element|null} Collapsed panel.
	 */
	function InnerChanges( { old, cur, onRestore, onInsertBelow } ) {
		const entries = useMemo( () => ( cur && -1 === OWN_NOTHING_INSIDE.indexOf( old.name ) ? matching.diffTree( old, cur ) : [] ), [ old, cur ] );
		if ( ! entries.length ) {
			return null;
		}
		const counts = matching.summarizeDiff( entries );
		const labels = {
			added: __( 'Added', 'axle-block-restore' ),
			removed: __( 'Removed', 'axle-block-restore' ),
			changed: __( 'Changed', 'axle-block-restore' ),
		};

		return el(
			PanelBody,
			{
				className: 'axle-block-restore-inner',
				initialOpen: false,
				title: sprintf(
					/* translators: 1: blocks inside that would be added, 2: removed, 3: changed. */
					__( 'Inside: %1$d added, %2$d removed, %3$d changed', 'axle-block-restore' ),
					counts.added,
					counts.removed,
					counts.changed
				),
			},
			el(
				'ul',
				{ className: 'axle-block-restore-inner__list', 'aria-label': __( 'Differences inside this block', 'axle-block-restore' ) },
				entries.map( ( entry, index ) => {
					const shown = describe( 'removed' === entry.type ? entry.curBlock : entry.oldBlock );
					const before = 'changed' === entry.type ? describe( entry.curBlock ).text : null;

					return el(
						'li',
						{ key: index, className: 'axle-block-restore-inner__item' },
						el(
							'div',
							{ className: 'axle-block-restore-card__head' },
							el( 'strong', null, shown.title ),
							el( Tone, { tone: STATE_TONES[ entry.type ], state: 'inner-' + entry.type }, labels[ entry.type ] )
						),
						shown.text && el( 'p', { className: 'axle-block-restore-card__excerpt' }, matching.excerpt( shown.text, '', 160 ) ),
						null !== before && before !== shown.text && el( DiffView, { before, after: shown.text } ),
						'removed' !== entry.type &&
							el(
								'div',
								{ className: 'axle-block-restore-card__actions' },
								el(
									Button,
									{ variant: 'secondary', size: 'small', onClick: () => onRestore( entry ) },
									/* translators: %s: block type, e.g. "Paragraph". */
									sprintf( __( 'Restore this %s', 'axle-block-restore' ), shown.title )
								),
								'changed' === entry.type &&
									el(
										Button,
										{ variant: 'secondary', size: 'small', onClick: () => onInsertBelow( entry ) },
										/* translators: %s: block type, e.g. "Paragraph". */
										sprintf( __( 'Insert this %s below as a copy', 'axle-block-restore' ), shown.title )
									)
							)
					);
				} )
			)
		);
	}

	/**
	 * One block from a revision: label, text, optional preview and diff, and actions.
	 *
	 * With `variants` (whole block, content only, styling only) the changes and
	 * the preview follow the one picked in the changes view.
	 *
	 * @param {Object} props Item, status, actions, text to diff against, variants, inner changes, search query, focus flag, extra lines under the text.
	 * @return {Element} Card.
	 */
	function BlockCard( { item, status, actions, compareText, variants, inner, query, focused, meta } ) {
		const usable = ( variants || [] ).filter( ( variant ) => ! variant.same );
		const [ view, setView ] = useState( focused && null !== compareText ? 'diff' : null );
		const [ variantId, setVariantId ] = useState( null );
		const ref = useRef();
		const variant = usable.find( ( candidate ) => candidate.id === variantId ) || usable[ 0 ] || null;
		const previewBlocks = useMemo( () => [ variant ? variant.block : item.block ], [ item.block, variant ] );
		const shownText = variant ? variant.text : item.text;
		const canDiff = variant ? true : null !== compareText && undefined !== compareText && compareText !== item.text;
		const inside = matching.countBlocks( item.block ) - 1;

		useEffect( () => {
			if ( focused && ref.current ) {
				ref.current.scrollIntoView( { block: 'center' } );
			}
		}, [ focused ] );

		const toggle = ( name ) => setView( view === name ? null : name );

		return el(
			Card,
			{ className: 'axle-block-restore-card' + ( focused ? ' is-focused' : '' ), size: 'small', ref },
			el(
				CardHeader,
				null,
				el( 'strong', null, item.title ),
				el(
					'span',
					{ className: 'axle-block-restore-card__badges' },
					focused && el( Tone, { tone: 'info', state: 'found' }, __( 'Found by your search', 'axle-block-restore' ) ),
					status && el( Tone, { tone: STATE_TONES[ status.type ], state: status.type }, status.label )
				)
			),
			el(
				CardBody,
				null,
				item.text
					? el( 'p', { className: 'axle-block-restore-card__excerpt' }, el( Highlight, { text: matching.excerpt( item.text, query, 240 ), query } ) )
					: el( 'p', { className: 'axle-block-restore-card__excerpt is-empty' }, __( 'No text in this block.', 'axle-block-restore' ) ),
				meta,
				inside > 0 &&
					el(
						'p',
						{ className: 'axle-block-restore-card__meta' },
						sprintf(
							/* translators: %d: number of blocks inside this block. */
							_n( 'Holds %d inner block. Restoring it brings them all back in one step.', 'Holds %d inner blocks. Restoring it brings them all back in one step.', inside, 'axle-block-restore' ),
							inside
						)
					),
				inner,
				'diff' === view &&
					el(
						Fragment,
						null,
						usable.length > 1 &&
							el( SelectControl, {
								label: __( 'Show changes for', 'axle-block-restore' ),
								value: variant ? variant.id : '',
								options: usable.map( ( candidate ) => ( { value: candidate.id, label: candidate.name } ) ),
								onChange: setVariantId,
								__nextHasNoMarginBottom: true,
								__next40pxDefaultSize: true,
							} ),
						compareText !== shownText && el( DiffView, { before: compareText, after: shownText } ),
						variant && el( SettingChanges, { changes: variant.changes } ),
						variant && compareText === shownText && ! variant.changes.length && el( 'p', null, __( 'Nothing in this block would change.', 'axle-block-restore' ) )
					),
				'preview' === view && el( 'div', { className: 'axle-block-restore-card__preview' }, el( BlockPreview, { blocks: previewBlocks, viewportWidth: 800 } ) ),
				el(
					'div',
					{ className: 'axle-block-restore-card__actions' },
					el( Button, { variant: 'tertiary', isPressed: 'preview' === view, onClick: () => toggle( 'preview' ) }, __( 'Preview', 'axle-block-restore' ) ),
					canDiff && el( Button, { variant: 'tertiary', isPressed: 'diff' === view, onClick: () => toggle( 'diff' ) }, __( 'Show changes', 'axle-block-restore' ) ),
					actions
				)
			)
		);
	}

	/**
	 * The block as it would be after a restore in one of the three ways.
	 *
	 * @param {Object} target Block in the editor, described.
	 * @param {Object} item   Candidate in the revision, described.
	 * @param {string} mode   "replace", "content" or "style".
	 * @return {Object} Block to insert, its text, changed settings, and whether it equals the block now.
	 */
	function restoreVariant( target, item, mode ) {
		const roleFor = roleResolver( target.name );
		const merged = matching.mergeBlock( target.block, item.block, mode, roleFor );
		const block = 'replace' === mode ? item.block : createBlock( merged.name, merged.attributes, merged.innerBlocks.map( ( inner ) => cloneBlock( inner ) ) );
		const text = 'replace' === mode ? item.text : matching.textFromMarkup( serialize( [ block ] ) );
		const changes = matching.changedAttributes( target.block, block, roleFor ).filter( ( change ) => 'keep' !== change.role && ( 'style' === change.role || text === target.text ) );

		return {
			id: mode,
			block,
			text,
			changes,
			same: matching.signature( block ) === matching.signature( target.block ),
		};
	}

	/**
	 * Versions of the selected block in one revision, best match first.
	 *
	 * @param {Object} props Revision, target block, query, focus text and callbacks.
	 * @return {Element} List.
	 */
	function BlockVersions( { revision, target, query, focusText, onRestore, onInsertAfter, onRestoreInner } ) {
		const [ showSame, setShowSame ] = useState( false );
		const ranked = matching.rankCandidates( revision.all, target );
		const different = ranked.filter( ( item ) => ! item.same );
		const shown = ( showSame ? ranked : different ).slice( 0, MAX_CANDIDATES );
		const modes = useMemo( restoreModes, [] );
		const names = {
			replace: __( 'Whole block', 'axle-block-restore' ),
			content: __( 'Content only', 'axle-block-restore' ),
			style: __( 'Styling only', 'axle-block-restore' ),
		};
		// Building each way of restoring a block is the costly part, so it only repeats when the revision or the block changes.
		const rows = useMemo(
			() =>
				shown.map( ( item ) => {
					const variants = item.same ? [] : modes.map( ( mode ) => Object.assign( restoreVariant( target, item, mode ), { name: names[ mode ] } ) );
					const byMode = {};
					variants.forEach( ( variant ) => {
						byMode[ variant.id ] = variant;
					} );
					return { item, variants, byMode };
				} ),
			// eslint-disable-next-line react-hooks/exhaustive-deps
			[ revision, target.print, showSame, modes ]
		);

		if ( ! ranked.length ) {
			/* translators: %s: block type, e.g. "Paragraph". */
			return el( 'p', null, sprintf( __( 'This revision has no %s blocks.', 'axle-block-restore' ), target.title ) );
		}

		return el(
			Fragment,
			null,
			! different.length && el( Notice, { status: 'info', isDismissible: false }, __( 'This block is the same in this revision as it is now.', 'axle-block-restore' ) ),
			ranked.length !== different.length &&
				el( ToggleControl, {
					label: __( 'Also show versions that match the current block', 'axle-block-restore' ),
					checked: showSame,
					onChange: setShowSame,
					__nextHasNoMarginBottom: true,
				} ),
			rows.map( ( { item, variants, byMode }, index ) => {
				// One primary action per view, as in core: the first block that can be restored.
				const primary = index === rows.findIndex( ( row ) => ! row.item.same ) ? 'primary' : 'secondary';
				const notes = [];
				if ( byMode.content && byMode.content.same ) {
					notes.push( __( 'The content is the same as now.', 'axle-block-restore' ) );
				}
				if ( byMode.style && byMode.style.same ) {
					notes.push( __( 'The styling is the same as now.', 'axle-block-restore' ) );
				}

				let status = null;
				if ( item.same ) {
					status = { type: 'same', label: __( 'Same as now', 'axle-block-restore' ) };
				} else if ( 0 === index && item.samePosition ) {
					status = { type: 'match', label: __( 'Best match', 'axle-block-restore' ) };
				}

				return el( BlockCard, {
					key: item.path.join( '.' ),
					item,
					query,
					variants,
					focused: focusText === item.text,
					compareText: target.text,
					status,
					inner: el( InnerChanges, { old: item.block, cur: target.block, onRestore: ( entry ) => onRestoreInner( entry, target.block ), onInsertBelow: ( entry ) => onRestoreInner( entry, target.block, 'below' ) } ),
					actions: item.same
						? null
						: el(
								Fragment,
								null,
								el( Button, { variant: primary, onClick: () => onRestore( 'replace', item.block ) }, __( 'Replace current block', 'axle-block-restore' ) ),
								byMode.content &&
									el(
										Button,
										{ variant: 'secondary', disabled: byMode.content.same, onClick: () => onRestore( 'content', byMode.content.block ) },
										__( 'Restore content only', 'axle-block-restore' )
									),
								byMode.style &&
									el(
										Button,
										{ variant: 'secondary', disabled: byMode.style.same, onClick: () => onRestore( 'style', byMode.style.block ) },
										__( 'Restore styling only', 'axle-block-restore' )
									),
								el( Button, { variant: 'secondary', onClick: () => onInsertAfter( item.block ) }, __( 'Insert below as a copy', 'axle-block-restore' ) ),
								notes.length > 0 && el( 'span', { className: 'axle-block-restore-card__note' }, notes.join( ' ' ) )
						  ),
				} );
			} )
		);
	}

	/**
	 * A revision's top-level blocks compared with the entity now.
	 *
	 * @param {Object} props Revision, current blocks, query, focus text and callbacks.
	 * @return {Element} List.
	 */
	function RevisionBlocks( { revision, current, settings, query, focusText, onReplaceAt, onInsertAt, onInsertBelow, onRestoreInner } ) {
		const [ showAll, setShowAll ] = useState( !! focusText );
		// Each block is compared with the same block now, found by the matcher, never with whatever sits at its old index.
		const paired = useMemo( () => matching.pairBlocks( revision.top, current, settings ), [ revision, current, settings ] );
		const items = revision.top.map( ( item, index ) => ( { item, index, status: paired.pairs[ index ].status, at: paired.pairs[ index ].current } ) );
		const differing = items.filter( ( row ) => 'same' !== row.status );
		const shown = showAll ? items : differing;
		// One primary action per view, as in core: the first block that can be restored.
		const firstActionable = shown.findIndex( ( row ) => 'same' !== row.status );
		const labels = {
			same: __( 'Same as now', 'axle-block-restore' ),
			changed: __( 'Changed since', 'axle-block-restore' ),
			missing: __( 'Not in the post now', 'axle-block-restore' ),
		};

		return el(
			Fragment,
			null,
			el(
				'p',
				{ className: 'axle-block-restore-summary' },
				sprintf(
					/* translators: 1: blocks in the revision, 2: how many differ from now. */
					_n( '%1$d block in this revision, %2$d different from now.', '%1$d blocks in this revision, %2$d different from now.', items.length, 'axle-block-restore' ),
					items.length,
					differing.length
				)
			),
			el( ToggleControl, {
				label: __( 'Show unchanged blocks too', 'axle-block-restore' ),
				checked: showAll,
				onChange: setShowAll,
				__nextHasNoMarginBottom: true,
			} ),
			! shown.length && el( Notice, { status: 'info', isDismissible: false }, __( 'Every block in this revision is the same as in the post now.', 'axle-block-restore' ) ),
			shown.map( ( row, position ) =>
				el( BlockCard, {
					key: row.index,
					item: row.item,
					query,
					focused: !! focusText && row.item.text.indexOf( focusText ) !== -1,
					compareText: 'changed' === row.status ? current[ row.at ].text : null,
					status: { type: row.status, label: labels[ row.status ] },
					inner:
						'changed' === row.status
							? el( InnerChanges, { old: row.item.block, cur: current[ row.at ].block, onRestore: ( entry ) => onRestoreInner( entry, current[ row.at ].block ), onInsertBelow: ( entry ) => onRestoreInner( entry, current[ row.at ].block, 'below' ) } )
							: null,
					actions:
						'same' === row.status
							? null
							: el(
									Fragment,
									null,
									'changed' === row.status &&
										el( Button, { variant: position === firstActionable ? 'primary' : 'secondary', onClick: () => onReplaceAt( row.item.block, row.at ) }, __( 'Replace current version', 'axle-block-restore' ) ),
									'missing' === row.status &&
										el(
											Button,
											{ variant: position === firstActionable ? 'primary' : 'secondary', onClick: () => onInsertAt( row.item.block, matching.insertionIndex( paired.pairs, row.index, current.length ) ) },
											__( 'Restore it here', 'axle-block-restore' )
										),
									// A copy goes next to the block it could replace, so only a block that is still there has one.
									'changed' === row.status && el( Button, { variant: 'secondary', onClick: () => onInsertBelow( row.item.block, row.at ) }, __( 'Insert below as a copy', 'axle-block-restore' ) )
							  ),
				} )
			)
		);
	}

	/**
	 * One step in the history of a block: what happened, who did it and when, what changed, and what to do with that version.
	 *
	 * @param {Object} props Timeline entry, the block in the editor, date format and the restore callbacks.
	 * @return {Element} Card.
	 */
	function HistoryEntry( { entry, target, format, linked, onRestore, onInsertAfter, onCopy } ) {
		const [ view, setView ] = useState( null );
		const cardRef = useRef();
		// The version a link pointed at is brought into view.
		useEffect( () => {
			if ( linked && cardRef.current && cardRef.current.scrollIntoView ) {
				cardRef.current.scrollIntoView( { block: 'center' } );
			}
		}, [ linked ] );
		const labels = {
			first: __( 'Oldest version found', 'axle-block-restore' ),
			added: __( 'Added', 'axle-block-restore' ),
			edited: __( 'Edited', 'axle-block-restore' ),
			removed: __( 'Removed', 'axle-block-restore' ),
			readded: __( 'Added back', 'axle-block-restore' ),
		};
		const isCurrent = 'current' === entry.revisionId;
		const item = entry.item;
		const change = entry.change;
		const same = !! item && ! isCurrent && item.print === target.print;
		const later = entry.revisionIds.length - 1;
		const names = { content: __( 'Content only', 'axle-block-restore' ), style: __( 'Styling only', 'axle-block-restore' ) };
		const modes = useMemo( restoreModes, [] );
		// Building the partial restores is the costly part, so it waits until they are asked for.
		const variants = useMemo(
			() => ( 'more' === view && item ? modes.filter( ( mode ) => 'replace' !== mode ).map( ( mode ) => Object.assign( restoreVariant( target, item, mode ), { name: names[ mode ] } ) ) : [] ),
			// eslint-disable-next-line react-hooks/exhaustive-deps
			[ view, item, target.print, modes ]
		);
		const toggle = ( name ) => setView( view === name ? null : name );
		const previousText = entry.previous ? entry.previous.text : '';
		let body = null;

		if ( 'removed' === entry.type ) {
			body = el(
				'p',
				{ className: 'axle-block-restore-card__excerpt' },
				previousText
					? /* translators: %s: the text the block had. */
					  sprintf( __( 'It was gone from this save on. The last version said: %s', 'axle-block-restore' ), matching.excerpt( previousText, '', 160 ) )
					: __( 'It was gone from this save on. It had no text.', 'axle-block-restore' )
			);
		} else if ( change && change.text && entry.previous ) {
			body = el( DiffView, { before: previousText, after: item.text, label: __( 'Changes in this version', 'axle-block-restore' ) } );
		} else if ( item.text ) {
			body = el( 'p', { className: 'axle-block-restore-card__excerpt' }, matching.excerpt( item.text, '', 240 ) );
		} else {
			body = el( 'p', { className: 'axle-block-restore-card__excerpt is-empty' }, __( 'No text in this block.', 'axle-block-restore' ) );
		}

		return el(
			Card,
			{ className: 'axle-block-restore-card axle-block-restore-history__entry' + ( linked ? ' is-linked' : '' ), size: 'small', ref: cardRef },
			el(
				CardHeader,
				null,
				el( Tone, { tone: STATE_TONES[ entry.type ], state: 'history-' + entry.type }, labels[ entry.type ] ),
				el(
					'span',
					{ className: 'axle-block-restore-card__badges' },
					linked && el( Tone, { tone: 'info', state: 'linked' }, __( 'From your link', 'axle-block-restore' ) ),
					isCurrent && el( Tone, { tone: STATE_TONES.current, state: 'current' }, __( 'Not saved yet', 'axle-block-restore' ) ),
					same && el( Tone, { tone: 'good', state: 'same' }, __( 'Same as now', 'axle-block-restore' ) )
				)
			),
			el(
				CardBody,
				null,
				el(
					'p',
					{ className: 'axle-block-restore-card__meta' },
					isCurrent
						? __( 'In the editor now', 'axle-block-restore' )
						: [
								entry.author
									? /* translators: %s: name of the person who saved the revision. */
									  sprintf( __( 'Saved by %s', 'axle-block-restore' ), entry.author )
									: __( 'Saved', 'axle-block-restore' ),
								' · ',
								el( When, { key: 'when', value: entry.when, format } ),
								entry.autosave && el( 'span', { key: 'auto', className: 'axle-block-restore-tag' }, __( 'Autosave', 'axle-block-restore' ) ),
								later > 0 &&
									' · ' +
										sprintf(
											/* translators: %d: number of later saves that kept this version. */
											_n( 'Kept in %d later save', 'Kept in %d later saves', later, 'axle-block-restore' ),
											later
										),
						  ]
				),
				body,
				change && change.attributes.length > 0 && el( 'p', { className: 'axle-block-restore-card__meta' }, __( 'Settings changed:', 'axle-block-restore' ), ' ', change.attributes.map( ( name, index ) => el( Fragment, { key: name }, index > 0 && ', ', el( 'code', null, name ) ) ) ),
				change &&
					change.inner &&
					el(
						'p',
						{ className: 'axle-block-restore-card__meta' },
						sprintf(
							/* translators: 1: blocks inside that were added, 2: removed, 3: changed. */
							__( 'Inside: %1$d added, %2$d removed, %3$d changed', 'axle-block-restore' ),
							change.inner.added,
							change.inner.removed,
							change.inner.changed
						)
					),
				'preview' === view && item && el( 'div', { className: 'axle-block-restore-card__preview' }, el( BlockPreview, { blocks: [ item.block ], viewportWidth: 800 } ) ),
				'more' === view &&
					item &&
					el(
						'div',
						{ className: 'axle-block-restore-card__actions' },
						variants.map( ( variant ) =>
							el(
								Button,
								{ key: variant.id, variant: 'secondary', disabled: variant.same, onClick: () => onRestore( variant.id, variant.block ) },
								'content' === variant.id ? __( 'Restore content only', 'axle-block-restore' ) : __( 'Restore styling only', 'axle-block-restore' )
							)
						),
						el( Button, { variant: 'secondary', onClick: () => onCopy( item.block ) }, __( 'Copy block', 'axle-block-restore' ) )
					),
				item &&
					el(
						'div',
						{ className: 'axle-block-restore-card__actions' },
						el( Button, { variant: 'tertiary', isPressed: 'preview' === view, onClick: () => toggle( 'preview' ) }, __( 'Preview', 'axle-block-restore' ) ),
						! isCurrent && ! same && el( Button, { variant: 'primary', onClick: () => onRestore( 'replace', item.block ) }, __( 'Replace current block', 'axle-block-restore' ) ),
						! isCurrent && ! same && el( Button, { variant: 'secondary', onClick: () => onInsertAfter( item.block ) }, __( 'Insert below as a copy', 'axle-block-restore' ) ),
						! isCurrent && ! same && el( Button, { variant: 'tertiary', isPressed: 'more' === view, onClick: () => toggle( 'more' ) }, __( 'More ways to restore', 'axle-block-restore' ) )
					)
			)
		);
	}

	/**
	 * The window's title: it names what the open tab shows.
	 *
	 * @param {string}      view   Open tab: revisions, history, removed or other.
	 * @param {Object|null} target The block the window was opened for, described.
	 * @return {string} Title.
	 */
	function modalTitle( view, target ) {
		let title;
		if ( 'history' === view && target ) {
			/* translators: %s: block type, e.g. "Paragraph". */
			title = sprintf( __( 'History of this %s', 'axle-block-restore' ), target.title );
		} else if ( 'removed' === view ) {
			title = __( 'Removed blocks', 'axle-block-restore' );
		} else if ( 'other' === view ) {
			title = __( 'Copy from another post', 'axle-block-restore' );
		} else if ( target ) {
			/* translators: %s: block type, e.g. "Paragraph". */
			title = sprintf( __( 'Restore this %s from a revision', 'axle-block-restore' ), target.title );
		} else {
			title = __( 'Restore blocks from a revision', 'axle-block-restore' );
		}

		/**
		 * Filters the title of the restore window.
		 *
		 * @param {string}      title  Default: names the open tab.
		 * @param {string}      view   Open tab: revisions, history, removed or other.
		 * @param {Object|null} target The block the window was opened for, or null.
		 */
		const filtered = applyFilters( 'axleBlockRestore.windowTitle', title, view, target );
		return 'string' === typeof filtered && filtered ? filtered : title;
	}

	/**
	 * Every version the selected block had, newest first, built a page of revisions at a time.
	 *
	 * @param {Object} props The block, the loaded revisions and their state, and the restore callbacks.
	 * @return {Element} View.
	 */
	function BlockHistory( { target, blocks, revisions, loading, error, none, hasMore, loadMore, retry, noun, linkedRevision, onRestore, onInsertAfter, onCopy } ) {
		const limit = useMemo( historyRevisions, [] );
		const settings = useMemo( historySettings, [] );
		const [ cap, setCap ] = useState( limit );
		const [ shown, setShown ] = useState( MAX_HISTORY_ENTRIES );
		const cache = useRef( null );
		const format = getDateSettings().formats.datetime;
		const key = [ target.name, target.print, target.path.join( '.' ) ].join( '|' );
		const looked = revisions.slice( 0, cap );
		const fetching = loading || ( revisions.length < cap && hasMore && ! error );

		// Loaded 50 at a time, so keep asking for the next page until the cap.
		useEffect( () => {
			if ( revisions.length < cap && hasMore && ! loading && ! error ) {
				loadMore();
			}
		}, [ revisions.length, cap, hasMore, loading, error ] ); // eslint-disable-line react-hooks/exhaustive-deps

		// Each page of revisions only adds steps to the timeline that is there already.
		const timeline = useMemo( () => {
			let held = cache.current && cache.current.key === key && cache.current.timeline.steps.length <= looked.length ? cache.current.timeline : null;
			if ( ! held ) {
				held = matching.startTimeline(
					target,
					matching.flatten( blocks ).map( ( item ) => Object.assign( describe( item.block ), { path: item.path } ) )
				);
			}
			const fresh = looked.slice( held.steps.length ).map( ( revision ) => ( {
				id: revision.id,
				when: revision.when,
				author: revision.axle_block_restore_author || '',
				autosave: isAutosave( revision ),
				items: revision.all,
			} ) );
			if ( fresh.length ) {
				held = matching.advanceTimeline( held, fresh, settings );
			}
			cache.current = { key, timeline: held };
			return held;
		}, [ key, looked.length, revisions ] ); // eslint-disable-line react-hooks/exhaustive-deps

		const entries = useMemo( () => {
			const found = matching.timelineEntries( timeline, roleResolver( target.name ) );

			/**
			 * Filters the entries of a block's history.
			 *
			 * @param {Object[]} entries Newest first. Each has type (first, added, edited, removed or readded), revisionId (or "current" for what is not saved yet), revisionIds, when, author, autosave, item (the block version, with `block`, `text` and `name`, or null for removed), previous and change.
			 * @param {Object}   details `clientId` of the block and `revisionIds` looked through.
			 */
			const filtered = applyFilters( 'axleBlockRestore.historyEntries', found, { clientId: target.block.clientId, revisionIds: looked.map( ( revision ) => revision.id ) } );
			return Array.isArray( filtered ) ? filtered : found;
		}, [ timeline ] ); // eslint-disable-line react-hooks/exhaustive-deps

		// The entry a link names, so it is shown even when it is further down the list than the first page.
		const linkedIndex = linkedRevision ? entries.findIndex( ( entry ) => entry.revisionIds && entry.revisionIds.indexOf( linkedRevision ) !== -1 ) : -1;
		useEffect( () => {
			if ( linkedIndex >= shown ) {
				setShown( linkedIndex + 1 );
			}
		}, [ linkedIndex ] ); // eslint-disable-line react-hooks/exhaustive-deps

		const finished = ! fetching && ! error && looked.length > 0;
		useEffect( () => {
			if ( finished ) {
				speak(
					sprintf(
						/* translators: 1: number of changes, 2: number of revisions looked through. */
						__( '%1$d changes to this block found in %2$d revisions.', 'axle-block-restore' ),
						entries.length,
						looked.length
					)
				);
			}
		}, [ finished ] ); // eslint-disable-line react-hooks/exhaustive-deps

		if ( error ) {
			return el( Notice, { status: 'error', isDismissible: false, actions: [ { label: __( 'Try again', 'axle-block-restore' ), onClick: retry } ] }, error );
		}
		if ( none ) {
			return el(
				Notice,
				{ status: 'info', isDismissible: false },
				/* translators: %s: what is being edited, e.g. "template". */
				sprintf( __( 'This %s still comes from the theme, so it has no revisions. Change it and save, and come back to see this block\'s history.', 'axle-block-restore' ), noun )
			);
		}
		if ( loading && ! looked.length ) {
			return el( 'p', { className: 'axle-block-restore-loading', role: 'status', 'aria-busy': 'true' }, el( Spinner ), ' ', __( 'Looking through revisions…', 'axle-block-restore' ) );
		}
		if ( ! looked.length ) {
			return el(
				Notice,
				{ status: 'info', isDismissible: false },
				/* translators: %s: what is being edited, e.g. "post". */
				sprintf( __( 'This %s has no revisions yet, so this block has no history. WordPress saves one each time it is updated.', 'axle-block-restore' ), noun )
			);
		}

		return el(
			'div',
			{ className: 'axle-block-restore-history', 'aria-busy': fetching ? 'true' : 'false' },
			el(
				'p',
				{ className: 'axle-block-restore-summary', role: 'status' },
				sprintf(
					/* translators: %d: number of changes found to the block. */
					_n( '%d change to this block found.', '%d changes to this block found.', entries.length, 'axle-block-restore' ),
					entries.length
				),
				' ',
				sprintf(
					/* translators: %d: number of revisions looked through. */
					_n( 'Looked through %d revision.', 'Looked through %d revisions.', looked.length, 'axle-block-restore' ),
					looked.length
				),
				fetching && el( Fragment, null, ' ', el( Spinner ) )
			),
			1 === entries.length && ! fetching && el( Notice, { status: 'info', isDismissible: false }, __( 'This block has no earlier versions in the revisions looked through. It may be new, or older than they reach.', 'axle-block-restore' ) ),
			el(
				'ol',
				{ className: 'axle-block-restore-timeline', 'aria-label': __( 'Versions of this block, newest first', 'axle-block-restore' ) },
				entries.slice( 0, shown ).map( ( entry, index ) =>
					el(
						'li',
						{ key: entry.type + ':' + entry.revisionId + ':' + index, className: 'axle-block-restore-timeline__item' },
						el( HistoryEntry, { entry, target, format, linked: index === linkedIndex, onRestore, onInsertAfter, onCopy } )
					)
				)
			),
			entries.length > shown && el( Button, { variant: 'secondary', onClick: () => setShown( shown + MAX_HISTORY_ENTRIES ) }, __( 'Show older changes', 'axle-block-restore' ) ),
			! fetching && ( hasMore || revisions.length > cap ) && el( Button, { variant: 'link', onClick: () => setCap( cap + limit ) }, __( 'Look further back', 'axle-block-restore' ) )
		);
	}

	/**
	 * Where a search query appears in old revisions.
	 *
	 * @param {Object} props Results, revision lookup, label maker, query and pick callback.
	 * @return {Element} Results list.
	 */
	function SearchResults( { results, revisionsById, labelFor, query, onPick } ) {
		if ( ! results.length ) {
			return el( Notice, { status: 'info', isDismissible: false }, __( 'No block in the loaded revisions contains that text.', 'axle-block-restore' ) );
		}

		return el(
			'ul',
			{ className: 'axle-block-restore-results', 'aria-label': __( 'Search results', 'axle-block-restore' ) },
			results.map( ( result, index ) => {
				const newest = revisionsById[ result.revisionIds[ 0 ] ];
				const type = getBlockType( result.name );

				return el(
					'li',
					{ key: index, className: 'axle-block-restore-result' },
					el(
						Card,
						{ size: 'small' },
						el(
							CardBody,
							null,
							el( 'p', { className: 'axle-block-restore-result__text' }, el( Highlight, { text: matching.excerpt( result.text, query, 200 ), query } ) ),
							el(
								'p',
								{ className: 'axle-block-restore-result__meta' },
								sprintf(
									/* translators: 1: block type, 2: number of revisions, 3: date of the newest one. */
									_n( '%1$s in %2$d revision, newest %3$s', '%1$s in %2$d revisions, newest %3$s', result.revisionIds.length, 'axle-block-restore' ),
									type ? type.title : result.name,
									result.revisionIds.length,
									labelFor( newest )
								)
							),
							el( Button, { variant: 'secondary', onClick: () => onPick( result ) }, __( 'Show in revision', 'axle-block-restore' ) )
						)
					)
				);
			} )
		);
	}

	/**
	 * A time as "3 days ago" in a <time> element, with the exact time as its title.
	 *
	 * @param {Object} props ISO time, and the date format of the site.
	 * @return {Element|null} Element.
	 */
	function When( { value, format } ) {
		if ( ! value ) {
			return null;
		}
		return el( 'time', { dateTime: value, title: dateI18n( format, value ) }, relativeText( value ) || dateI18n( format, value ) );
	}

	/**
	 * A time as "3 days ago", or an empty string where it cannot be worked out.
	 *
	 * @param {string} value ISO time.
	 * @return {string} Relative text.
	 */
	function relativeText( value ) {
		try {
			return humanTimeDiff ? humanTimeDiff( value ) : '';
		} catch {
			return '';
		}
	}

	/**
	 * Blocks that were in recent revisions and are gone now, newest removal first.
	 *
	 * @param {Object} props Loaded revisions and their state, the blocks of what is being edited, restore callbacks.
	 * @return {Element} View.
	 */
	function RemovedBlocks( { revisions, loading, error, none, hasMore, loadMore, retry, noun, blocks, recent, canInsertBelow, onPlace, onEnd, onBelow } ) {
		const limit = useMemo( removedRevisions, [] );
		const similar = useMemo( removedSimilarity, [] );
		const looked = revisions.slice( 0, limit );
		const format = getDateSettings().formats.datetime;
		// Every block now, nested ones too. Only worked out while this view is open.
		const currentAll = useMemo( () => matching.flatten( blocks ).map( ( item ) => Object.assign( describe( item.block ), { path: item.path } ) ), [ blocks ] );

		// Loaded 50 at a time, so a higher limit may need the next page.
		useEffect( () => {
			if ( revisions.length < limit && hasMore && ! loading && ! error ) {
				loadMore();
			}
		}, [ revisions.length, hasMore, loading, error ] ); // eslint-disable-line react-hooks/exhaustive-deps

		const removed = useMemo( () => {
			const found = matching.removedBlocks(
				looked.map( ( revision ) => ( { id: revision.id, items: revision.all } ) ),
				currentAll,
				{ similarity: similar }
			);

			/**
			 * Filters the blocks listed as removed.
			 *
			 * @param {Object[]} entries Removed blocks, newest removal first. Each has name, title, text, path, block, revisionId, revisionIds and rewritten (a block of the same type now sits at its old place).
			 * @param {Object}   details Revision IDs looked through: `revisionIds`.
			 */
			const filtered = applyFilters( 'axleBlockRestore.removedBlocks', found, { revisionIds: looked.map( ( revision ) => revision.id ) } );
			return Array.isArray( filtered ) ? filtered : found;
		}, [ looked.length, revisions, currentAll, similar ] ); // eslint-disable-line react-hooks/exhaustive-deps
		const byId = useMemo( () => {
			const map = {};
			revisions.forEach( ( revision ) => {
				map[ revision.id ] = revision;
			} );
			return map;
		}, [ revisions ] );

		// Blocks removed since the last save, or by it, that are not back. They come first, from the editor's own copy of the
		// last save, so they show without revisions too, and the revision list below leaves them out.
		const recentGroups = useMemo( () => {
			const nowPrints = new Set( currentAll.map( ( item ) => item.print ) );
			const listed = new Set();
			return ( recent || [] )
				.map( ( group ) =>
					Object.assign( {}, group, {
						entries: group.entries.filter( ( entry ) => {
							const fresh = ! nowPrints.has( entry.print ) && ! listed.has( entry.print );
							listed.add( entry.print );
							return fresh;
						} ),
					} )
				)
				.filter( ( group ) => group.entries.length );
		}, [ recent, currentAll ] );
		const recentPrints = new Set( [].concat( ...recentGroups.map( ( group ) => group.entries.map( ( entry ) => entry.print ) ) ) );
		// One primary action per view, as in core: the first block listed.
		let primaryLeft = true;
		const firstVariant = () => {
			const variant = primaryLeft ? 'primary' : 'secondary';
			primaryLeft = false;
			return variant;
		};

		const recentView = recentGroups.map( ( group ) =>
			el(
				'div',
				{ key: group.key, className: 'axle-block-restore-recent', role: 'group', 'aria-labelledby': 'axle-block-restore-recent-' + group.key },
				el( 'h3', { id: 'axle-block-restore-recent-' + group.key, className: 'axle-block-restore-group-title' }, group.title ),
				group.entries.map( ( entry ) =>
					el( BlockCard, {
						key: group.key + ':' + entry.path.join( '.' ) + ':' + entry.print.length,
						item: entry,
						// The sidebar said these were removed, so the card does too, whatever sits at their old place now.
						status: { type: 'removed', label: __( 'Removed', 'axle-block-restore' ) },
						meta: entry.path.length > 1 ? el( 'p', { className: 'axle-block-restore-card__meta' }, __( 'Was inside another block', 'axle-block-restore' ) ) : null,
						actions: el(
							Fragment,
							null,
							el( Button, { variant: firstVariant(), onClick: () => onPlace( entry, { all: group.items }, currentAll ) }, __( 'Put it back where it was', 'axle-block-restore' ) ),
							canInsertBelow && el( Button, { variant: 'secondary', onClick: () => onBelow( entry ) }, __( 'Insert below the selected block', 'axle-block-restore' ) ),
							el( Button, { variant: 'secondary', onClick: () => onEnd( entry ) }, __( 'Insert at the end', 'axle-block-restore' ) )
						),
					} )
				)
			)
		);
		const withRecent = ( rest ) => ( recentView.length ? el( Fragment, null, recentView, rest ) : rest );

		if ( error ) {
			return withRecent( el( Notice, { status: 'error', isDismissible: false, actions: [ { label: __( 'Try again', 'axle-block-restore' ), onClick: retry } ] }, error ) );
		}
		if ( none ) {
			return withRecent(
				el(
					Notice,
					{ status: 'info', isDismissible: false },
					/* translators: %s: what is being edited, e.g. "template". */
					sprintf( __( 'This %s still comes from the theme, so it has no revisions and nothing has been removed from it yet.', 'axle-block-restore' ), noun )
				)
			);
		}
		if ( loading && ! looked.length ) {
			return withRecent( el( 'p', { className: 'axle-block-restore-loading', role: 'status', 'aria-busy': 'true' }, el( Spinner ), ' ', __( 'Looking through revisions…', 'axle-block-restore' ) ) );
		}
		if ( ! looked.length ) {
			return withRecent(
				el(
					Notice,
					{ status: 'info', isDismissible: false },
					recentView.length
						? __( 'There are no revisions yet to look further back in.', 'axle-block-restore' )
						: /* translators: %s: what is being edited, e.g. "post". */
						  sprintf( __( 'This %s has no revisions yet, so nothing can have been removed from it.', 'axle-block-restore' ), noun )
				)
			);
		}

		const older = removed.filter( ( entry ) => ! recentPrints.has( entry.print ) );
		const summary =
			sprintf(
				/* translators: %d: number of removed blocks. */
				_n( '%d removed block found.', '%d removed blocks found.', older.length, 'axle-block-restore' ),
				older.length
			) +
			' ' +
			sprintf(
				/* translators: %d: number of revisions looked through. */
				_n( 'Looked through %d recent revision.', 'Looked through %d recent revisions.', looked.length, 'axle-block-restore' ),
				looked.length
			);

		return el(
			Fragment,
			null,
			recentView,
			recentView.length > 0 && el( 'h3', { className: 'axle-block-restore-group-title' }, __( 'In revisions', 'axle-block-restore' ) ),
			el( 'p', { className: 'axle-block-restore-summary', role: 'status' }, summary, loading && el( Fragment, null, ' ', el( Spinner ) ) ),
			! older.length &&
				el(
					Notice,
					{ status: 'info', isDismissible: false },
					recentView.length
						? __( 'Nothing else from these revisions is missing from the post.', 'axle-block-restore' )
						: __( 'No block from these revisions is missing from the post. Blocks that were only edited are not listed.', 'axle-block-restore' )
				),
			older.map( ( entry ) => {
				const revision = byId[ entry.revisionId ];
				const author = revision && revision.axle_block_restore_author;
				const olderRevisions = entry.revisionIds.length - 1;
				const inside = entry.path.length > 1;

				return el( BlockCard, {
					key: entry.revisionId + ':' + entry.path.join( '.' ) + ':' + entry.print.length,
					item: entry,
					status: entry.rewritten ? { type: 'changed', label: __( 'Rewritten since', 'axle-block-restore' ) } : { type: 'removed', label: __( 'Removed', 'axle-block-restore' ) },
					meta: el(
						'p',
						{ className: 'axle-block-restore-card__meta' },
						author
							? /* translators: %s: name of the person who saved the revision. */
							  sprintf( __( 'Last in a revision saved by %s', 'axle-block-restore' ), author )
							: __( 'Last in an earlier revision', 'axle-block-restore' ),
						' · ',
						el( When, { value: revision && revision.when, format } ),
						inside && ' · ' + __( 'Was inside another block', 'axle-block-restore' ),
						olderRevisions > 0 &&
							' · ' +
								sprintf(
									/* translators: %d: number of older revisions that also have the block. */
									_n( 'Also in %d older revision', 'Also in %d older revisions', olderRevisions, 'axle-block-restore' ),
									olderRevisions
								)
					),
					actions: el(
						Fragment,
						null,
						el( Button, { variant: firstVariant(), onClick: () => onPlace( entry, revision, currentAll ) }, __( 'Put it back where it was', 'axle-block-restore' ) ),
						canInsertBelow && el( Button, { variant: 'secondary', onClick: () => onBelow( entry ) }, __( 'Insert below the selected block', 'axle-block-restore' ) ),
						el( Button, { variant: 'secondary', onClick: () => onEnd( entry ) }, __( 'Insert at the end', 'axle-block-restore' ) )
					),
				} );
			} )
		);
	}

	/**
	 * The current content of a post, as a version shaped like a revision.
	 *
	 * @param {Object} post Post: REST base, namespace and ID.
	 * @return {Object} The version, loading flag, error and retry().
	 */
	function useCurrentVersion( post ) {
		const [ state, setState ] = useState( { version: null, loading: true, error: null } );
		const [ attempt, setAttempt ] = useState( 0 );

		useEffect( () => {
			setState( { version: null, loading: true, error: null } );
			wp.apiFetch( {
				path: addQueryArgs( `/${ post.restNamespace }/${ post.restBase }/${ post.id }`, { context: 'edit', _fields: 'id,modified_gmt,content.raw' } ),
			} )
				.then( ( item ) => setState( { version: prepare( Object.assign( {}, item, { id: 'current', date_gmt: item.modified_gmt } ) ), loading: false, error: null } ) )
				.catch( ( fetchError ) => setState( { version: null, loading: false, error: ( fetchError && fetchError.message ) || __( 'Could not load this post. Check your connection, then try again.', 'axle-block-restore' ) } ) );
		}, [ post.id, post.restBase, post.restNamespace, attempt ] );

		return Object.assign( {}, state, { retry: () => setAttempt( attempt + 1 ) } );
	}

	/**
	 * Posts the user can edit that match a search, from the plugin's own route, which checks `edit_post` on each.
	 *
	 * @param {string} search    Text to search for.
	 * @param {number} excludeId Post being edited, left out.
	 * @return {Object} Posts, loading flag, error and retry().
	 */
	function useSourcePosts( search, excludeId ) {
		const [ state, setState ] = useState( { posts: [], loading: true, error: null } );
		const [ attempt, setAttempt ] = useState( 0 );

		useEffect( () => {
			let current = true;
			const timer = setTimeout( () => {
				setState( ( previous ) => Object.assign( {}, previous, { loading: true, error: null } ) );
				wp.apiFetch( { path: addQueryArgs( '/axle-block-restore/v1/posts', { search, exclude_id: excludeId || undefined } ) } )
					.then( ( posts ) => current && setState( { posts, loading: false, error: null } ) )
					.catch( ( fetchError ) => current && setState( { posts: [], loading: false, error: ( fetchError && fetchError.message ) || __( 'Could not search posts. Check your connection, then try again.', 'axle-block-restore' ) } ) );
			}, 250 );
			return () => {
				current = false;
				clearTimeout( timer );
			};
		}, [ search, excludeId, attempt ] );

		return Object.assign( {}, state, { retry: () => setAttempt( attempt + 1 ) } );
	}

	/**
	 * Blocks of one version of another post, with buttons to copy each into the post being edited.
	 *
	 * @param {Object} props Source post, whether a block is selected to insert below, and the copy callback.
	 * @return {Element} View.
	 */
	function SourceBlocks( { post, canInsertBelow, onInsert } ) {
		const currentVersion = useCurrentVersion( post );
		const history = useRevisions( post );
		const [ versionId, setVersionId ] = useState( 'current' );
		const [ filter, setFilter ] = useState( '' );
		const [ shown, setShown ] = useState( MAX_SOURCE_BLOCKS );
		const format = getDateSettings().formats.datetime;
		const versions = ( currentVersion.version ? [ currentVersion.version ] : [] ).concat( history.revisions );
		const version = versions.find( ( item ) => item.id === versionId ) || null;
		const needle = filter.trim().toLowerCase();
		const blocks = useMemo(
			() => ( version ? version.all.filter( ( item ) => ! needle || item.text.toLowerCase().indexOf( needle ) !== -1 || item.title.toLowerCase().indexOf( needle ) !== -1 ) : [] ),
			[ version, needle ]
		);

		if ( currentVersion.error ) {
			return el( Notice, { status: 'error', isDismissible: false, actions: [ { label: __( 'Try again', 'axle-block-restore' ), onClick: currentVersion.retry } ] }, currentVersion.error );
		}
		if ( history.error ) {
			return el( Notice, { status: 'error', isDismissible: false, actions: [ { label: __( 'Try again', 'axle-block-restore' ), onClick: history.retry } ] }, history.error );
		}
		if ( currentVersion.loading || ! version ) {
			return el( 'p', { className: 'axle-block-restore-loading', role: 'status', 'aria-busy': 'true' }, el( Spinner ), ' ', __( 'Loading this post…', 'axle-block-restore' ) );
		}

		// An option holds plain text, so it carries both the relative and the exact time.
		const stamp = ( item ) => ( relativeText( item.when ) ? relativeText( item.when ) + ' (' + dateI18n( format, item.when ) + ')' : dateI18n( format, item.when ) );
		const label = ( item ) =>
			'current' === item.id
				? sprintf(
						/* translators: %s: when the post was last saved, such as "3 days ago". */
						__( 'Current version, saved %s', 'axle-block-restore' ),
						stamp( item )
				  )
				: [ stamp( item ), item.axle_block_restore_author ].filter( Boolean ).join( ' · ' );

		return el(
			Fragment,
			null,
			el( SelectControl, {
				label: __( 'Version to copy from', 'axle-block-restore' ),
				value: versionId,
				options: versions.map( ( item ) => ( { value: item.id, label: label( item ) } ) ),
				onChange: ( value ) => {
					setVersionId( 'current' === value ? value : parseInt( value, 10 ) || value );
					setShown( MAX_SOURCE_BLOCKS );
				},
				help: history.hasMore || history.loading ? __( 'Showing the newest revisions.', 'axle-block-restore' ) : undefined,
				__nextHasNoMarginBottom: true,
				__next40pxDefaultSize: true,
			} ),
			el( SearchControl, {
				label: __( 'Filter blocks by text', 'axle-block-restore' ),
				value: filter,
				onChange: ( value ) => {
					setFilter( value );
					setShown( MAX_SOURCE_BLOCKS );
				},
				__nextHasNoMarginBottom: true,
				__next40pxDefaultSize: true,
			} ),
			! version.all.length && el( Notice, { status: 'info', isDismissible: false }, __( 'This version has no blocks.', 'axle-block-restore' ) ),
			version.all.length > 0 && ! blocks.length && el( Notice, { status: 'info', isDismissible: false }, __( 'No block in this version matches that text.', 'axle-block-restore' ) ),
			blocks.slice( 0, shown ).map( ( item ) =>
				el( BlockCard, {
					key: version.id + ':' + item.path.join( '.' ),
					item,
					status: null,
					meta: item.path.length > 1 ? el( 'p', { className: 'axle-block-restore-card__meta' }, __( 'Inside another block', 'axle-block-restore' ) ) : null,
					actions: el(
						Fragment,
						null,
						canInsertBelow && el( Button, { variant: 'primary', onClick: () => onInsert( item.block, 'below', version ) }, __( 'Insert below the selected block', 'axle-block-restore' ) ),
						el( Button, { variant: canInsertBelow ? 'secondary' : 'primary', onClick: () => onInsert( item.block, 'end', version ) }, __( 'Insert at the end', 'axle-block-restore' ) )
					),
				} )
			),
			blocks.length > shown && el( Button, { variant: 'secondary', onClick: () => setShown( shown + MAX_SOURCE_BLOCKS ) }, __( 'Show more blocks', 'axle-block-restore' ) )
		);
	}

	/**
	 * Copy a block from another post: search the posts the user can edit, pick a version, pick a block.
	 *
	 * @param {Object} props ID of the post being edited, whether a block is selected, and the copy callback.
	 * @return {Element} View.
	 */
	function OtherPost( { excludeId, canInsertBelow, onInsert } ) {
		const [ input, setInput ] = useState( '' );
		const [ chosen, setChosen ] = useState( null );
		const { posts, loading, error, retry } = useSourcePosts( input.trim(), 'number' === typeof excludeId ? excludeId : parseInt( excludeId, 10 ) || 0 );
		const format = getDateSettings().formats.datetime;

		if ( chosen ) {
			return el(
				Fragment,
				null,
				el(
					'div',
					{ className: 'axle-block-restore-source' },
					el( 'strong', null, chosen.title || __( '(no title)', 'axle-block-restore' ) ),
					el( 'span', { className: 'axle-block-restore-card__meta' }, chosen.type_label ),
					el( Button, { variant: 'tertiary', onClick: () => setChosen( null ) }, __( 'Choose another post', 'axle-block-restore' ) )
				),
				el( SourceBlocks, {
					key: chosen.id,
					post: { id: chosen.id, restBase: chosen.rest_base, restNamespace: chosen.rest_namespace },
					canInsertBelow,
					onInsert: ( block, how, version ) => onInsert( block, how, version, chosen ),
				} )
			);
		}

		return el(
			Fragment,
			null,
			el( 'p', { className: 'axle-block-restore-summary' }, __( 'Search the posts and pages you can edit, pick one of its versions, then copy a block from it.', 'axle-block-restore' ) ),
			el( SearchControl, {
				label: __( 'Search posts and pages', 'axle-block-restore' ),
				placeholder: __( 'Search by title or text…', 'axle-block-restore' ),
				value: input,
				onChange: setInput,
				__nextHasNoMarginBottom: true,
				__next40pxDefaultSize: true,
			} ),
			error && el( Notice, { status: 'error', isDismissible: false, actions: [ { label: __( 'Try again', 'axle-block-restore' ), onClick: retry } ] }, error ),
			loading && el( 'p', { className: 'axle-block-restore-loading', role: 'status', 'aria-busy': 'true' }, el( Spinner ), ' ', __( 'Searching…', 'axle-block-restore' ) ),
			! loading &&
				! error &&
				! posts.length &&
				el(
					Notice,
					{ status: 'info', isDismissible: false },
					input.trim() ? __( 'None of the posts you can edit match that search.', 'axle-block-restore' ) : __( 'There are no other posts you can edit to copy from.', 'axle-block-restore' )
				),
			! error &&
				posts.length > 0 &&
				el(
					'ul',
					{ className: 'axle-block-restore-results', 'aria-label': __( 'Posts you can edit', 'axle-block-restore' ) },
					posts.map( ( post ) =>
						el(
							'li',
							{ key: post.id, className: 'axle-block-restore-result' },
							el(
								Card,
								{ size: 'small' },
								el(
									CardBody,
									null,
									el( 'p', { className: 'axle-block-restore-result__text' }, el( 'strong', null, post.title || __( '(no title)', 'axle-block-restore' ) ) ),
									el(
										'p',
										{ className: 'axle-block-restore-result__meta' },
										post.type_label,
										' · ',
										post.status_label || post.status,
										' · ',
										el( When, { value: post.modified, format } )
									),
									el( Button, { variant: 'secondary', onClick: () => setChosen( post ) }, __( 'Choose this post', 'axle-block-restore' ) )
								)
							)
						)
					)
				)
		);
	}

	/**
	 * The restore window: search, revision list, and the selected revision's blocks.
	 *
	 * @param {Object} props Selected block's client ID (or null for the whole entity), focusSearch, the view to open on ("revisions", "removed" or "other") and onClose.
	 * @return {Element} Modal.
	 */
	function RestoreModal( { clientId, focusSearch, view: initialView, link, onClose } ) {
		const data = useSelect(
			( select ) => {
				const blockEditor = select( 'core/block-editor' );
				const entity = resolveEntity( select, clientId );
				const postType = select( 'core' ).getPostType( entity.postType );
				let target = null;

				const editor = select( 'core/editor' );
				// The post itself, not a template or part: when the editor shows the template around it, its blocks are inside Post Content.
				const isPost = entity.postType === editor.getCurrentPostType() && String( entity.id ) === String( editor.getCurrentPostId() ) && -1 === [ 'wp_template', 'wp_template_part' ].indexOf( entity.postType );
				const contentRoot = isPost ? postContentRoot( select ) : undefined;

				if ( clientId && blockEditor.getBlock( clientId ) ) {
					const parents = blockEditor.getBlockParents( clientId );
					const names = parents.map( ( id ) => blockEditor.getBlockName( id ) );
					// Paths count from the root of the entity the block belongs to: below its template part, or below Post Content.
					const partAt = names.lastIndexOf( 'core/template-part' );
					const contentAt = contentRoot ? parents.indexOf( contentRoot ) : -1;
					let base = parents;
					if ( 'wp_template_part' === entity.postType && partAt !== -1 ) {
						base = parents.slice( partAt + 1 );
					} else if ( contentAt !== -1 ) {
						base = parents.slice( contentAt + 1 );
					}
					target = Object.assign( describe( blockEditor.getBlock( clientId ) ), {
						path: base.concat( clientId ).map( ( id ) => blockEditor.getBlockIndex( id ) ),
						rootClientId: blockEditor.getBlockRootClientId( clientId ),
						index: blockEditor.getBlockIndex( clientId ),
					} );
				}

				// Blocks of the entity: inside the template part for a block that lives in one, inside Post Content when the editor shows the template around the post, else the whole editor.
				let blocks = blockEditor.getBlocks( contentRoot );
				let rootId = contentRoot;
				if ( clientId && 'wp_template_part' === entity.postType && entity.postType !== editor.getCurrentPostType() ) {
					const holderId = blockEditor
						.getBlockParents( clientId, true )
						.find( ( id ) => 'core/template-part' === blockEditor.getBlockName( id ) );
					blocks = holderId ? blockEditor.getBlocks( holderId ) : blocks;
					rootId = holderId || undefined;
				}

				// Templates and parts have no post until they are saved once. Their record then has no `wp_id`.
				const isTemplate = 'wp_template' === entity.postType || 'wp_template_part' === entity.postType;
				const record = isTemplate ? select( 'core' ).getEntityRecord( 'postType', entity.postType, entity.id ) : null;

				return {
					isPost,
					post: {
						fromTheme: !! record && ! record.wp_id,
						postType: entity.postType,
						id: entity.id,
						restBase: postType ? postType.rest_base : null,
						restNamespace: postType && postType.rest_namespace ? postType.rest_namespace : 'wp/v2',
						noun: postType && postType.labels ? String( postType.labels.singular_name ).toLowerCase() : __( 'post', 'axle-block-restore' ),
					},
					target,
					blocks,
					rootId,
					selectedId: blockEditor.getSelectedBlockClientId(),
				};
			},
			[ clientId ]
		);

		const registry = wp.data.useRegistry();
		const { replaceBlock, insertBlocks, removeBlock, updateBlockAttributes, replaceInnerBlocks } = useDispatch( 'core/block-editor' );
		const { createSuccessNotice, createErrorNotice, removeNotice } = useDispatch( 'core/notices' );
		const [ refused, setRefused ] = useState( null );
		const refusedRef = useRef();
		const matchSettings = useMemo( historySettings, [] );
		const { revisions, loading, error, none, hasMore, loadMore, retry } = useRevisions( data.post );
		const autosaves = useAutosaves( data.post );
		// Unsaved work of other people comes first, then every saved revision. Only the "By revision" view lists the autosaves.
		const listed = useMemo( () => autosaves.concat( revisions ), [ autosaves, revisions ] );
		const linkedRevision = link && link.revision ? link.revision : 0;
		const [ linkMissing, setLinkMissing ] = useState( !! ( link && link.missing ) );
		const [ selectedId, setSelectedId ] = useState( linkedRevision || null );
		const [ view, setView ] = useState( [ 'removed', 'other' ].indexOf( initialView ) !== -1 || ( 'history' === initialView && clientId ) ? initialView : 'revisions' );
		const [ input, setInput ] = useState( '' );
		const [ query, setQuery ] = useState( '' );
		const rootRef = useRef();
		// Searching every revision on each keystroke lags on long posts, so wait for a pause in typing.
		useEffect( () => {
			const timer = setTimeout( () => setQuery( input ), 200 );
			return () => clearTimeout( timer );
		}, [ input ] );
		const [ focusText, setFocusText ] = useState( '' );

		useEffect( () => {
			/**
			 * Fires when the restore window opens.
			 *
			 * @param {Object}        details             What opened it.
			 * @param {string|null}   details.clientId    Selected block, or null for the whole post, template or pattern.
			 * @param {string}        details.postType    Post type of what is being restored in.
			 * @param {number|string} details.postId      Its ID. Templates and template parts have IDs like "theme//slug".
			 * @param {boolean}       details.focusSearch True when it opened on the search box.
			 * @param {string}        details.view        The view it opened on: revisions, history, removed or other.
			 */
			doAction( 'axleBlockRestore.opened', { clientId: clientId || null, postType: data.post.postType, postId: data.post.id, focusSearch: !! focusSearch, view } );
		}, [] ); // eslint-disable-line react-hooks/exhaustive-deps

		useEffect( () => {
			// The window moves focus to itself when it opens, so ask for the search box a moment later.
			const timer = setTimeout( () => {
				const field = focusSearch && rootRef.current ? rootRef.current.querySelector( 'input[type="search"]' ) : null;
				if ( field ) {
					field.focus();
				}
			}, 100 );
			return () => clearTimeout( timer );
		}, [] ); // eslint-disable-line react-hooks/exhaustive-deps

		const current = useMemo( () => data.blocks.map( describe ), [ data.blocks ] );
		const since = useSinceSave();
		// Blocks removed since the last save, and by it, from the editor's own copy of the post.
		const recent = useMemo( () => {
			const groups = [];
			if ( ! data.isPost ) {
				return groups;
			}
			if ( since.removed.length ) {
				groups.push( { key: 'since', title: __( 'Removed since the last save', 'axle-block-restore' ), entries: since.removed, items: since.items } );
			}
			if ( since.lastSave ) {
				groups.push( { key: 'last', title: __( 'Removed by your last save', 'axle-block-restore' ), entries: since.lastSave.removed, items: since.lastSave.items } );
			}
			return groups;
		}, [ since, data.isPost ] );
		// The selected block counts as a place to insert below only when it belongs to what is being edited.
		const below = useMemo( () => {
			const found = data.selectedId ? matching.flatten( data.blocks ).find( ( item ) => item.block.clientId === data.selectedId ) : null;
			return found ? { clientId: data.selectedId, path: found.path } : null;
		}, [ data.blocks, data.selectedId ] );
		const target = data.target;

		// Differences per revision, against the editor as it is now: its blocks that differ or are gone, and blocks added since.
		const differences = useMemo( () => {
			const result = {};
			listed.forEach( ( revision ) => {
				const paired = matching.pairBlocks( revision.top, current, matchSettings );
				result[ revision.id ] = paired.pairs.filter( ( pair ) => 'same' !== pair.status ).length + paired.unmatched.length;
			} );
			return result;
		}, [ listed, current, matchSettings ] );

		// A refused restore is said at the top of the window, so bring it into view.
		useEffect( () => {
			if ( refused && refusedRef.current && refusedRef.current.scrollIntoView ) {
				refusedRef.current.scrollIntoView( { block: 'nearest' } );
			}
		}, [ refused ] );

		useEffect( () => {
			if ( null === selectedId && revisions.length ) {
				// Saved revisions first: an autosave is only selected when you pick it.
				const firstDifferent = revisions.find( ( revision ) => differences[ revision.id ] > 0 );
				setSelectedId( ( firstDifferent || revisions[ 0 ] ).id );
			}
		}, [ revisions, differences, selectedId ] );

		const revisionsById = useMemo( () => {
			const map = {};
			listed.forEach( ( revision ) => {
				map[ revision.id ] = revision;
			} );
			return map;
		}, [ listed ] );

		// A link names a revision that may be older than the first page: keep loading until it turns up or there is no more.
		useEffect( () => {
			if ( ! linkedRevision || revisionsById[ linkedRevision ] || loading ) {
				return;
			}
			if ( hasMore ) {
				loadMore();
			} else if ( revisions.length || error || none ) {
				setLinkMissing( true );
				setSelectedId( null );
			}
		}, [ linkedRevision, revisionsById, loading, hasMore ] ); // eslint-disable-line react-hooks/exhaustive-deps

		const results = useMemo( () => {
			const found = matching.search(
				listed.map( ( revision ) => ( { id: revision.id, items: revision.all } ) ),
				query
			);
			return target ? found.filter( ( result ) => result.name === target.name ) : found;
		}, [ listed, query, target ] );

		const dateFormat = getDateSettings().formats.datetime;
		const labelFor = ( revision ) => {
			if ( ! revision ) {
				return '';
			}
			return relativeText( revision.when ) || dateI18n( dateFormat, revision.when );
		};

		const selected = revisionsById[ selectedId ];
		const reader = () => wp.data.select( 'core/block-editor' );

		// Says the editor refused a restore, and keeps the window open. Nothing was changed.
		const refuse = ( mode, offerPartial ) => {
			const partial = offerPartial && restoreModes().length > 1;

			/**
			 * Filters the message shown when the editor refuses a restore: the place is locked by a template, or it only takes some kinds of blocks.
			 *
			 * @param {string} message Default says nothing changed and why, and for one block that restoring only its content or styling still works.
			 * @param {string} mode    What was tried, as in the `axleBlockRestore.restored` action.
			 */
			const message = applyFilters(
				'axleBlockRestore.refusedMessage',
				partial
					? __( 'Nothing changed. WordPress did not allow this block here: this part is locked, or it only takes some kinds of blocks. Restoring only the content or only the styling still works here.', 'axle-block-restore' )
					: __( 'Nothing changed. WordPress did not allow this block here: this part is locked, or it only takes some kinds of blocks.', 'axle-block-restore' ),
				mode
			);
			setRefused( message );
			speak( message, 'assertive' );
		};

		// Puts a block in as a new one. False when the editor refused it.
		const insertCopy = ( copy, index, rootClientId ) => {
			insertBlocks( [ copy ], index, rootClientId );
			return inEditor( copy.clientId );
		};

		// Puts a block in the place of another one. False when the editor refused it.
		const replaceWith = ( id, copy ) => {
			replaceBlock( id, copy );
			return inEditor( copy.clientId );
		};

		// Changes a block where it is: its attributes, and its inner blocks when asked. A lock allows this, and it is one undo step.
		const changeInPlace = ( id, next, withInner ) => {
			const now = reader().getBlock( id );
			const run = registry.batch ? ( fn ) => registry.batch( fn ) : ( fn ) => fn();
			run( () => {
				updateBlockAttributes( id, attributesFor( now.attributes, next.attributes ) );
				if ( withInner ) {
					replaceInnerBlocks( id, next.innerBlocks || [] );
				}
			} );
		};

		// What the Undo of each kind of restore does. Each one only touches the block the restore put in.
		const takeOut = ( copy ) => () => {
			if ( inEditor( copy.clientId ) ) {
				removeBlock( copy.clientId, false );
			}
		};
		const putBackOriginal = ( copy, original ) => () => {
			if ( inEditor( copy.clientId ) ) {
				replaceBlock( copy.clientId, original );
			}
		};
		const changeBack = ( id, original ) => () => {
			if ( inEditor( id ) ) {
				changeInPlace( id, original, true );
			}
		};

		const done = ( mode, block, revisionId, extra, revert ) => {
			const copied = [ 'insert-after', 'insert-below', 'inner-insert-below' ].indexOf( mode ) !== -1;
			const noticeId = copied ? RESTORE_NOTICES[ 0 ] : RESTORE_NOTICES[ 1 ];
			const undo = {
				label: __( 'Undo', 'axle-block-restore' ),
				onClick: () => {
					stopWatching();
					removeNotice( noticeId );
					revert();
				},
			};

			/**
			 * Filters the message shown after a block is restored or inserted.
			 *
			 * @param {string} message Default "Block restored." or, for a copy put next to the current block, "Block inserted below as a copy."
			 * @param {string} mode    What happened, as in the `axleBlockRestore.restored` action.
			 */
			const message = applyFilters( 'axleBlockRestore.restoredMessage', copied ? __( 'Block inserted below as a copy.', 'axle-block-restore' ) : __( 'Block restored.', 'axle-block-restore' ), mode );
			// One restore notice at a time: the Undo of an older one would be about another restore.
			stopWatching();
			RESTORE_NOTICES.forEach( ( id ) => removeNotice( id ) );
			if ( copied ) {
				// A copy sits next to the block it could replace, so the notice offers Compare as well as Undo.
				// A snackbar holds one action only, so this one is the editor's own notice.
				createSuccessNotice( message, {
					id: noticeId,
					isDismissible: true,
					actions: [ undo, { label: __( 'Compare', 'axle-block-restore' ), onClick: () => scrollToBlock( block.clientId ) } ],
				} );
			} else {
				createSuccessNotice( message, { id: noticeId, type: 'snackbar', actions: [ undo ] } );
			}
			// Once the restored block is edited or gone, Undo would take back more than the restore, so the notice goes.
			watchRestored( noticeId, block.clientId );

			/**
			 * Fires after a block is restored from a revision.
			 *
			 * @param {Object}        details                  What happened.
			 * @param {string}        details.mode             replace, content, style, insert-after, replace-at, insert-at, insert-below, inner-replace, inner-insert, inner-insert-below, removed-place, removed-end, removed-below, other-post-below or other-post-end.
			 * @param {Object}        details.block            The restored block, as inserted.
			 * @param {number|string} details.revisionId       Revision it came from.
			 * @param {number|string} details.postId           Post, template, template part or pattern being edited.
			 * @param {string}        details.postType         Its post type.
			 * @param {number}        [details.sourcePostId]   For other-post-below and other-post-end: the post the block was copied from. `revisionId` is then a revision of that post, or "current".
			 * @param {string}        [details.sourcePostType] Its post type.
			 */
			doAction( 'axleBlockRestore.restored', Object.assign( { mode, block, revisionId: undefined === revisionId ? selectedId : revisionId, postId: data.post.id, postType: data.post.postType }, extra || {} ) );
			// Not for a styling-only restore: no content came back, so no note did.
			if ( 'style' !== mode ) {
				bringBackFootnotes( block, undefined === revisionId ? selectedId : revisionId, extra && extra.sourcePostId ? extra.sourcePostId : data.post.id );
			}
			onClose();
		};

		// Restores a block from inside another one: replaces its counterpart, or inserts it into the block that holds it.
		const restoreInner = ( entry, root, how ) => {
			if ( 'changed' === entry.type ) {
				const counterpart = matching.blockAt( root, entry.curPath );
				if ( counterpart && 'below' === how ) {
					// Next to the block it would replace, so the two can be compared.
					const copy = freshCopy( entry.oldBlock );
					if ( ! insertCopy( copy, reader().getBlockIndex( counterpart.clientId ) + 1, reader().getBlockRootClientId( counterpart.clientId ) || undefined ) ) {
						refuse( 'inner-insert-below' );
						return;
					}
					done( 'inner-insert-below', copy, undefined, undefined, takeOut( copy ) );
				} else if ( counterpart ) {
					const original = reader().getBlock( counterpart.clientId );
					const copy = freshCopy( entry.oldBlock, counterpart.clientId );
					if ( ! replaceWith( counterpart.clientId, copy ) ) {
						refuse( 'inner-replace' );
						return;
					}
					done( 'inner-replace', copy, undefined, undefined, putBackOriginal( copy, original ) );
				}
				return;
			}
			const parent = matching.blockAt( root, entry.parentPath );
			if ( parent ) {
				const copy = freshCopy( entry.oldBlock );
				if ( ! insertCopy( copy, Math.min( entry.index, parent.innerBlocks.length ), parent.clientId ) ) {
					refuse( 'inner-insert' );
					return;
				}
				done( 'inner-insert', copy, undefined, undefined, takeOut( copy ) );
			}
		};

		// Puts a removed block back: where it was, at the end, or below the selected block. One insert, so one undo step.
		const putBack = ( how, entry, revision, currentAll ) => {
			const copy = freshCopy( entry.block );
			let rootClientId = data.rootId;
			let index = data.blocks.length;

			if ( 'place' === how ) {
				const where = matching.placement( revision.all, entry, currentAll );
				const parent = where.parentPath.length ? matching.blockAt( { innerBlocks: data.blocks }, where.parentPath ) : null;
				rootClientId = parent ? parent.clientId : data.rootId;
				index = Math.min( where.index, parent ? parent.innerBlocks.length : data.blocks.length );
			} else if ( 'below' === how && below ) {
				rootClientId = reader().getBlockRootClientId( below.clientId ) || data.rootId;
				index = reader().getBlockIndex( below.clientId ) + 1;
			}
			if ( ! insertCopy( copy, index, rootClientId ) ) {
				refuse( 'removed-' + how );
				return;
			}
			done( 'removed-' + how, copy, entry.revisionId, undefined, takeOut( copy ) );
		};

		// Copies a block from another post: below the selected block, or at the end. One insert, so one undo step.
		const copyIn = ( block, how, version, source ) => {
			const copy = freshCopy( block );
			let rootClientId = data.rootId;
			let index = data.blocks.length;

			if ( 'below' === how && below ) {
				rootClientId = reader().getBlockRootClientId( below.clientId ) || data.rootId;
				index = reader().getBlockIndex( below.clientId ) + 1;
			}
			if ( ! insertCopy( copy, index, rootClientId ) ) {
				refuse( 'other-post-' + how );
				return;
			}
			done( 'other-post-' + how, copy, version.id, { sourcePostId: source.id, sourcePostType: source.type }, takeOut( copy ) );
		};

		// Arrow keys, Home and End move both the selection and the focus (roving tabindex).
		const moveSelection = ( event ) => {
			const index = listed.findIndex( ( revision ) => revision.id === selectedId );
			const targets = {
				ArrowDown: index + 1,
				ArrowUp: index - 1,
				Home: 0,
				End: listed.length - 1,
			};
			if ( ! ( event.key in targets ) ) {
				return;
			}
			event.preventDefault();
			const next = listed[ targets[ event.key ] ];
			if ( next ) {
				setSelectedId( next.id );
				setFocusText( '' );
				window.requestAnimationFrame( () => {
					const option = document.getElementById( 'axle-block-restore-revision-' + next.id );
					if ( option ) {
						option.focus();
					}
				} );
			}
		};

		// Replaces the selected block, all of it or only its content or styling.
		// Content only and styling only change the block where it is, so they also work where a template is locked.
		const restoreBlock = ( mode, block ) => {
			const original = reader().getBlock( clientId );
			const copy = freshCopy( block, clientId );
			if ( 'replace' !== mode ) {
				const innerNow = JSON.stringify( ( original.innerBlocks || [] ).map( matching.signature ) );
				changeInPlace( clientId, copy, 'content' === mode && innerNow !== JSON.stringify( ( copy.innerBlocks || [] ).map( matching.signature ) ) );
				done( mode, reader().getBlock( clientId ), undefined, undefined, changeBack( clientId, original ) );
				return;
			}
			if ( ! replaceWith( clientId, copy ) ) {
				refuse( mode, true );
				return;
			}
			done( mode, copy, undefined, undefined, putBackOriginal( copy, original ) );
		};

		// Puts a version next to the selected block instead of over it.
		const insertBelowBlock = ( block ) => {
			const copy = freshCopy( block );
			if ( ! insertCopy( copy, target.index + 1, target.rootClientId ) ) {
				refuse( 'insert-after', true );
				return;
			}
			done( 'insert-after', copy, undefined, undefined, takeOut( copy ) );
		};

		// Copies a version's markup, to paste into this post or another one.
		const copyBlock = ( block ) => {
			const failed = () => createErrorNotice( __( 'Could not copy the block. Your browser did not allow it. Use "Insert below as a copy" instead.', 'axle-block-restore' ), { type: 'snackbar' } );

			if ( ! window.navigator.clipboard || ! window.navigator.clipboard.writeText ) {
				failed();
				return;
			}
			const markup = serialize( [ block ] );
			window.navigator.clipboard.writeText( markup ).then(
				() => createSuccessNotice( __( 'Block copied. Paste it into any post.', 'axle-block-restore' ), { type: 'snackbar' } ),
				failed
			);
		};

		let body;
		if ( error ) {
			body = el( Notice, { status: 'error', isDismissible: false, actions: [ { label: __( 'Try again', 'axle-block-restore' ), onClick: retry } ] }, error );
		} else if ( none ) {
			body = el(
				Notice,
				{ status: 'info', isDismissible: false },
				/* translators: %s: what is being edited, e.g. "template". */
				sprintf( __( 'This %s still comes from the theme, so it has no revisions. Change it and save, and come back to restore from that save.', 'axle-block-restore' ), data.post.noun )
			);
		} else if ( ! loading && ! revisions.length ) {
			body = el(
				Notice,
				{ status: 'info', isDismissible: false },
				/* translators: %s: what is being edited, e.g. "post". */
				sprintf( __( 'This %s has no revisions yet. WordPress saves one each time it is updated.', 'axle-block-restore' ), data.post.noun )
			);
		} else if ( ! selected ) {
			body = el( 'p', { className: 'axle-block-restore-loading', role: 'status', 'aria-busy': 'true' }, el( Spinner ), ' ', __( 'Loading revisions…', 'axle-block-restore' ) );
		} else if ( target ) {
			body = el( BlockVersions, {
				key: selected.id,
				revision: selected,
				target,
				query: focusText,
				focusText,
				onRestore: restoreBlock,
				onInsertAfter: insertBelowBlock,
				onRestoreInner: restoreInner,
			} );
		} else {
			body = el( RevisionBlocks, {
				key: selected.id + ':' + focusText,
				revision: selected,
				current,
				settings: matchSettings,
				query: focusText,
				focusText,
				onReplaceAt: ( block, index ) => {
					const id = data.blocks[ index ].clientId;
					const original = reader().getBlock( id ); // eslint-disable-line @wordpress/no-unused-vars-before-return -- read before replaceWith() swaps the block out, so the undo can put it back.
					const copy = freshCopy( block, id );
					if ( ! replaceWith( id, copy ) ) {
						refuse( 'replace-at' );
						return;
					}
					done( 'replace-at', copy, undefined, undefined, putBackOriginal( copy, original ) );
				},
				onInsertAt: ( block, index ) => {
					const copy = freshCopy( block );
					if ( ! insertCopy( copy, Math.min( index, data.blocks.length ), data.rootId ) ) {
						refuse( 'insert-at' );
						return;
					}
					done( 'insert-at', copy, undefined, undefined, takeOut( copy ) );
				},
				onInsertBelow: ( block, index ) => {
					const copy = freshCopy( block );
					if ( ! insertCopy( copy, Math.min( index + 1, data.blocks.length ), data.rootId ) ) {
						refuse( 'insert-below' );
						return;
					}
					done( 'insert-below', copy, undefined, undefined, takeOut( copy ) );
				},
				onRestoreInner: restoreInner,
			} );
		}

		// One row of the revision list: a saved revision, your own autosave, or somebody else's unsaved work.
		const renderOption = ( revision ) => {
			const own = isAutosave( revision ) && ! revision.foreignAutosave;
			const count = differences[ revision.id ];
			const who = revision.foreignAutosave ? revision.axle_block_restore_author || __( 'Someone', 'axle-block-restore' ) : revision.axle_block_restore_author;

			return el(
				Button,
				{
					key: revision.id,
					id: 'axle-block-restore-revision-' + revision.id,
					role: 'option',
					'aria-selected': revision.id === selectedId,
					// Only the selected option is in the tab order; the arrow keys reach the rest.
					tabIndex: revision.id === selectedId ? 0 : -1,
					// Core's pressed look, as a class: aria-pressed is not allowed on an option.
					className: 'axle-block-restore-revision' + ( revision.id === selectedId ? ' is-selected is-pressed' : '' ),
					onClick: () => {
						setSelectedId( revision.id );
						setFocusText( '' );
					},
				},
				el( 'span', { className: 'axle-block-restore-revision__date' }, el( When, { value: revision.when, format: dateFormat } ), who && ' · ' + who ),
				el(
					'span',
					{ className: 'axle-block-restore-revision__meta' },
					revision.foreignAutosave && el( 'span', { className: 'axle-block-restore-tag' }, __( 'Unsaved', 'axle-block-restore' ) ),
					own && el( 'span', { className: 'axle-block-restore-tag' }, __( 'Autosave', 'axle-block-restore' ) ),
					count
						? /* translators: %d: number of differences. */
						  sprintf( _n( '%d difference', '%d differences', count, 'axle-block-restore' ), count )
						: __( 'Same as now', 'axle-block-restore' )
				)
			);
		};

		const searching = query.trim().length >= 2;
		const copyTypes = useMemo( copyPostTypes, [] );
		const tabs = [
			{ name: 'revisions', title: __( 'By revision', 'axle-block-restore' ) },
			{ name: 'removed', title: __( 'Removed blocks', 'axle-block-restore' ) },
		];
		if ( target ) {
			tabs.splice( 1, 0, { name: 'history', title: __( 'Block history', 'axle-block-restore' ) } );
		}
		if ( copyTypes.length ) {
			tabs.push( { name: 'other', title: __( 'Another post', 'axle-block-restore' ) } );
		}
		const historyPane = target
			? el( BlockHistory, {
					target,
					blocks: data.blocks,
					revisions,
					loading,
					error,
					none,
					hasMore,
					loadMore,
					retry,
					noun: data.post.noun,
					linkedRevision,
					onRestore: restoreBlock,
					onInsertAfter: insertBelowBlock,
					onCopy: copyBlock,
			  } )
			: null;
		const removedPane = el( RemovedBlocks, {
			revisions,
			loading,
			error,
			none,
			hasMore,
			loadMore,
			retry,
			noun: data.post.noun,
			blocks: data.blocks,
			recent,
			canInsertBelow: !! below,
			onPlace: ( entry, revision, all ) => putBack( 'place', entry, revision, all ),
			onEnd: ( entry ) => putBack( 'end', entry ),
			onBelow: ( entry ) => putBack( 'below', entry ),
		} );

		return el(
			Modal,
			{
				title: modalTitle( view, target ),
				onRequestClose: onClose,
				size: 'large',
				className: 'axle-block-restore-modal',
			},
			refused &&
				el(
					'div',
					{ ref: refusedRef },
					el( Notice, { status: 'error', onRemove: () => setRefused( null ), className: 'axle-block-restore-refused' }, refused )
				),
			linkMissing &&
				el(
					Notice,
					{ status: 'info', onRemove: () => setLinkMissing( false ) },
					link && link.missingBlock
						? __( 'The block that link points to is not in this post any more. Here is the revision it names.', 'axle-block-restore' )
						: __( 'That revision is not in this post. Here are its revisions.', 'axle-block-restore' )
				),
			el(
				TabPanel,
				{
					className: 'axle-block-restore-tabs',
					tabs,
					initialTabName: view,
					onSelect: setView,
				},
				( tab ) => {
					if ( 'history' === tab.name ) {
						return historyPane;
					}
					if ( 'removed' === tab.name ) {
						return removedPane;
					}
					if ( 'other' === tab.name ) {
						return el( OtherPost, { excludeId: data.post.id, canInsertBelow: !! below, onInsert: copyIn } );
					}
					return el(
						Fragment,
						null,
						el(
							'div',
							{ className: 'axle-block-restore-search', ref: rootRef },
							el( SearchControl, {
								label: __( 'Find text in old revisions', 'axle-block-restore' ),
								placeholder: target
									? __( 'Find an old version of this block by its text…', 'axle-block-restore' )
									: __( 'Find deleted or changed text…', 'axle-block-restore' ),
								value: input,
								onChange: setInput,
								__nextHasNoMarginBottom: true,
								__next40pxDefaultSize: true,
							} )
						),
						searching
							? el( SearchResults, {
									results,
									revisionsById,
									labelFor,
									query,
									onPick: ( result ) => {
										setSelectedId( result.revisionIds[ 0 ] );
										setFocusText( result.text );
										setInput( '' );
										setQuery( '' );
									},
							  } )
							: el(
									'div',
									{ className: 'axle-block-restore-layout' },
									el(
										'div',
										{
											className: 'axle-block-restore-revisions',
											role: 'listbox',
											'aria-label': __( 'Revisions', 'axle-block-restore' ),
											onKeyDown: moveSelection,
										},
										autosaves.length > 0 &&
											el(
												'div',
												{ role: 'group', 'aria-label': __( 'Unsaved work from other people', 'axle-block-restore' ), className: 'axle-block-restore-revisions__group' },
												el( 'p', { className: 'axle-block-restore-revisions__heading', 'aria-hidden': 'true' }, __( 'Unsaved work from other people', 'axle-block-restore' ) ),
												autosaves.map( renderOption )
											),
										autosaves.length > 0
											? el(
													'div',
													{ role: 'group', 'aria-label': __( 'Saved revisions', 'axle-block-restore' ), className: 'axle-block-restore-revisions__group' },
													el( 'p', { className: 'axle-block-restore-revisions__heading', 'aria-hidden': 'true' }, __( 'Saved revisions', 'axle-block-restore' ) ),
													revisions.map( renderOption )
											  )
											: revisions.map( renderOption ),
										loading && el( 'p', { className: 'axle-block-restore-loading', role: 'status', 'aria-busy': 'true' }, el( Spinner ), ' ', __( 'Loading revisions…', 'axle-block-restore' ) ),
										hasMore && ! loading && el( Button, { variant: 'link', onClick: loadMore }, __( 'Load older revisions', 'axle-block-restore' ) )
									),
									el(
										'div',
										{ className: 'axle-block-restore-blocks' },
										selected &&
											selected.foreignAutosave &&
											el(
												Notice,
												{ status: 'info', isDismissible: false, className: 'axle-block-restore-autosave-note' },
												sprintf(
													/* translators: 1: name of the person, 2: how long ago, e.g. "5 minutes ago". */
													__( 'This is unsaved work by %1$s, from %2$s. WordPress replaces it the next time that person edits, so take what you need now.', 'axle-block-restore' ),
													selected.axle_block_restore_author || __( 'someone', 'axle-block-restore' ),
													labelFor( selected )
												)
											),
										body
									)
							  )
					);
				}
			),
			! refused && ! error && worksWithLine( config().worksWith )
		);
	}

	/**
	 * The line about the plugin this one works with.
	 *
	 * @param {{name: string, url: string, text: string}} pair From the server. In `text`, %s is where the linked name goes.
	 * @return {(Element|null)} Paragraph, or null when there is nothing to say.
	 */
	function worksWithLine( pair ) {
		if ( ! pair || ! pair.text ) {
			return null;
		}

		const parts = pair.text.split( '%s' );
		return el( 'p', { className: 'axle-block-restore-works-with' }, parts[ 0 ], el( ExternalLink, { href: pair.url }, pair.name ), parts.slice( 1 ).join( '%s' ) );
	}

	/**
	 * Works out what a history link points at, in the post as it is now.
	 *
	 * With a revision, `path` is the block's position in that revision, and the matcher finds
	 * the same block in the post now. Without one, `path` is the position in the post now.
	 * An anchor or client ID names the block directly.
	 *
	 * @param {{revision: number, path: number[], anchor: string, clientId: string}} link From parseDeepLink().
	 * @return {Promise<{clientId: (string|null), revision: number, missing: boolean, missingBlock: boolean}>} What to open.
	 */
	function resolveDeepLink( link ) {
		const reader = wp.data.select( 'core/block-editor' );
		const blocks = reader.getBlocks();
		const flat = matching.flatten( blocks );
		const here = ( path ) => flat.find( ( item ) => item.path.join( '.' ) === path.join( '.' ) );
		const wanted = !! ( link.clientId || link.anchor || link.path.length );
		const result = ( found ) => ( {
			clientId: found ? found.block.clientId : null,
			revision: link.revision,
			missing: wanted && ! found,
			missingBlock: wanted && ! found,
		} );
		let found = null;

		if ( link.clientId ) {
			found = flat.find( ( item ) => item.block.clientId === link.clientId ) || null;
		}
		if ( ! found && link.anchor ) {
			found = flat.find( ( item ) => item.block.attributes && item.block.attributes.anchor === link.anchor ) || null;
		}
		if ( found || ! link.path.length ) {
			return Promise.resolve( result( found ) );
		}
		if ( ! link.revision ) {
			return Promise.resolve( result( here( link.path ) || null ) );
		}

		const entity = resolveEntity( wp.data.select, null );
		return wp.data
			.resolveSelect( 'core' )
			.getPostType( entity.postType )
			.then( ( postType ) =>
				wp.apiFetch( {
					path: addQueryArgs( `/${ ( postType && postType.rest_namespace ) || 'wp/v2' }/${ postType.rest_base }/${ entity.id }/revisions/${ link.revision }`, { context: 'edit', _fields: 'id,author,slug,content.raw' } ),
				} )
			)
			.then( ( revision ) => {
				const node = matching.blockAt( { innerBlocks: parse( ( revision.content && revision.content.raw ) || '' ) }, link.path );
				if ( ! node ) {
					return result( null );
				}
				const tracked = Object.assign( describe( node ), { path: link.path } );
				const items = flat.map( ( item ) => Object.assign( describe( item.block ), { path: item.path } ) );
				const counterpart = matching.findCounterpart( items, tracked, matching.historySettings( historySettings() ), [] );

				return result( counterpart ? here( counterpart.path ) : null );
			} )
			.catch( () => result( null ) );
	}

	/**
	 * The block that holds the post's own blocks when the editor shows the template around them, or undefined.
	 *
	 * @param {Function} [select] A registry's select(), such as the one useSelect passes. Default wp.data.select.
	 * @return {string|undefined} Client ID of the Post Content block.
	 */
	function postContentRoot( select ) {
		const reader = ( select || wp.data.select )( 'core/block-editor' );
		const found = reader.getBlocksByName ? reader.getBlocksByName( 'core/post-content' ) : [];
		return found && found.length ? found[ 0 ] : undefined;
	}

	/**
	 * Blocks with text that are gone since the last save, worked out in the background while someone edits the post.
	 *
	 * The last save is the post as it was when the editor opened, or after the last save someone asked for, read from
	 * the editor's copy of the saved post, so it works with no revisions too. An autosave does not move it: a draft's
	 * autosave writes the post itself, and a removal must not slip through that way. A block counts when nothing like
	 * it is left in the post (the same matching as the Removed blocks view) and it has at least a few words or an
	 * anchor. Only the post editor uses this.
	 */
	const sinceSave = ( function () {
		const listeners = new Set();
		const described = new WeakMap();
		let started = false;
		let state = { removed: [], items: [], lastSave: null, saveCount: 0 };
		let baseline = null;
		let saved = { raw: null, items: [] };
		let seen = {};
		let saving = false;
		let beforeSave = null;
		let timer = 0;

		// A block's description is kept as long as the block object lives, so unchanged blocks are not printed again.
		const describeOnce = ( block ) => {
			let found = described.get( block );
			if ( ! found ) {
				found = describe( block );
				described.set( block, found );
			}
			return found;
		};

		const emit = ( next ) => {
			state = Object.assign( {}, state, next );
			listeners.forEach( ( listener ) => listener( state ) );
		};

		// The saved content of the post, as the editor has it.
		const savedRaw = () => {
			const post = wp.data.select( 'core/editor' ).getCurrentPost() || {};
			return 'string' === typeof post.content ? post.content : ( post.content && post.content.raw ) || '';
		};

		// The post as it was last saved, parsed once per save.
		const savedItems = () => {
			const raw = null === baseline ? savedRaw() : baseline;
			if ( raw !== saved.raw ) {
				saved = { raw, items: matching.flatten( parse( raw ) ).map( ( item ) => Object.assign( describe( item.block ), { path: item.path } ) ) };
			}
			return saved.items;
		};

		const minWords = () => {
			/**
			 * Filters how many words a removed block needs before it counts as removed since the last save. A block with an anchor always counts.
			 *
			 * @param {number} words Default 5.
			 */
			return Math.max( 1, parseInt( applyFilters( 'axleBlockRestore.sinceSaveMinWords', 5 ), 10 ) || 5 );
		};

		const hasAnchor = ( block ) => anchorKeysFor( block.name ).some( ( key ) => 'string' === typeof block.attributes[ key ] && '' !== block.attributes[ key ] );

		// Blocks of the last save with text that have nothing like them in the editor now.
		const compute = () => {
			const editor = wp.data.select( 'core/editor' );
			// Nothing changed since the last save: nothing can be gone. (A draft's autosave saves the post, so check that too.)
			if ( ! editor.isEditedPostDirty() && ( null === baseline || savedRaw() === baseline ) ) {
				return [];
			}
			const now = matching.flatten( wp.data.select( 'core/block-editor' ).getBlocks( postContentRoot() ) ).map( ( item ) => Object.assign( {}, describeOnce( item.block ), { path: item.path } ) );
			const least = minWords();
			const found = matching
				.removedBlocks( [ { id: 'last-save', items: savedItems() } ], now, { similarity: removedSimilarity() } )
				.filter( ( entry ) => matching.wordCount( entry.text ) >= least || hasAnchor( entry.block ) );

			/**
			 * Filters the blocks counted as removed since the last save.
			 *
			 * @param {Object[]} entries Each has name, title, text, path (in the last save), block and rewritten.
			 * @param {Object}   details `postId` of the post.
			 */
			const filtered = applyFilters( 'axleBlockRestore.sinceSaveBlocks', found, { postId: editor.getCurrentPostId() } );
			return Array.isArray( filtered ) ? filtered : found;
		};

		// A save that drops a few lines is normal editing. One that drops a whole section, or a block other pages link to, gets a notice.
		const worthNotice = ( entries ) => {
			const words = entries.reduce( ( total, entry ) => total + matching.wordCount( entry.text ), 0 );

			/**
			 * Filters whether a save that removed blocks with text shows a notice offering to put them back.
			 *
			 * @param {boolean}  show    Default true when the save removed 3 or more such blocks, 100 or more words, or a block with an anchor.
			 * @param {Object[]} entries The removed blocks: name, title, text, path and block.
			 */
			return !! applyFilters( 'axleBlockRestore.removedOnSaveNotice', entries.length >= 3 || words >= 100 || entries.some( ( entry ) => hasAnchor( entry.block ) ), entries );
		};

		const sameList = ( a, b ) => a.length === b.length && a.every( ( entry, index ) => entry.print === b[ index ].print );

		const update = () => {
			timer = 0;
			const removed = compute();
			if ( ! sameList( removed, state.removed ) ) {
				emit( { removed, items: saved.items } );
			}
		};

		const tick = () => {
			const editor = wp.data.select( 'core/editor' );
			const nowSaving = editor.isSavingPost() && ! editor.isAutosavingPost();
			if ( null === baseline && editor.getCurrentPostId() ) {
				baseline = savedRaw();
			}

			// The save sends what the editor holds now, so note what it leaves out, against the save before it.
			if ( nowSaving && ! saving ) {
				window.clearTimeout( timer );
				timer = 0;
				beforeSave = { removed: compute(), items: savedItems() };
			}
			if ( ! nowSaving && saving ) {
				const succeeded = editor.didPostSaveRequestSucceed();
				const before = beforeSave;
				beforeSave = null;
				if ( succeeded ) {
					baseline = savedRaw();
				}
				if ( succeeded && before ) {
					emit( { removed: [], items: [], lastSave: before.removed.length ? Object.assign( before, { notice: worthNotice( before.removed ) } ) : null, saveCount: state.saveCount + 1 } );
				}
			}
			saving = nowSaving;

			// Work it out again a moment after the blocks, the saved post or the unsaved state change.
			const next = { blocks: wp.data.select( 'core/block-editor' ).getBlocks( postContentRoot() ), post: editor.getCurrentPost(), dirty: editor.isEditedPostDirty() };
			if ( next.blocks !== seen.blocks || next.post !== seen.post || next.dirty !== seen.dirty ) {
				seen = next;
				if ( ! saving ) {
					window.clearTimeout( timer );
					timer = window.setTimeout( update, 800 );
				}
			}
		};

		return {
			/**
			 * Starts watching the editor. Only the first call does anything.
			 */
			start() {
				if ( started ) {
					return;
				}
				started = true;
				wp.data.subscribe( tick );
				tick();
			},
			get: () => state,
			subscribe( listener ) {
				listeners.add( listener );
				return () => listeners.delete( listener );
			},
		};
	} )();

	/**
	 * What was removed since the last save, kept current.
	 *
	 * @return {{removed: Object[], items: Object[], lastSave: (Object|null), saveCount: number}} Removed blocks now, the last save they are measured against, and what the last save itself removed.
	 */
	function useSinceSave() {
		const [ value, setValue ] = useState( sinceSave.get );
		useEffect( () => {
			setValue( sinceSave.get() );
			return sinceSave.subscribe( setValue );
		}, [] );
		return value;
	}

	window.axleBlockRestore = window.axleBlockRestore || {};
	window.axleBlockRestore.sinceSave = sinceSave;
	window.axleBlockRestore.useSinceSave = useSinceSave;
	window.axleBlockRestore.RestoreModal = RestoreModal;
	window.axleBlockRestore.resolveDeepLink = resolveDeepLink;
	window.axleBlockRestore.resolveEntity = resolveEntity;
	window.axleBlockRestore.isSupported = isSupported;
} )( window.wp, window.axleBlockRestore.matching );
