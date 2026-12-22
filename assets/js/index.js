/**
 * Axle Block Restore: adds "Restore from a revision…" to each block's menu,
 * "Block history" to the same menu, "Restore blocks from a revision" to the
 * editor's main menu and the document sidebar, and five commands to the command palette.
 * Works in the post editor and the Site Editor. In the post editor it also says when blocks
 * with text were removed since the last save, and offers them back after a save that removed some.
 *
 * @param {Object} wp      The WordPress script globals.
 * @param {Object} restore window.axleBlockRestore: the restore window from components.js and its settings.
 */
( function ( wp, restore ) {
	'use strict';

	// Read now: the editor rewrites the address once it starts, and drops any parameter it does not know.
	const addressAtLoad = window.location.search;
	const el = wp.element.createElement;
	const { Fragment, useState, useCallback, useMemo, useEffect } = wp.element;
	const { __, _n, sprintf } = wp.i18n;
	const { registerPlugin } = wp.plugins;
	const { BlockSettingsMenuControls } = wp.blockEditor;
	const { MenuItem, Dashicon, Button } = wp.components;
	const { select, useSelect, useDispatch } = wp.data;
	const { applyFilters, doAction } = wp.hooks;
	const PluginMoreMenuItem = ( wp.editor && wp.editor.PluginMoreMenuItem ) || ( wp.editPost && wp.editPost.PluginMoreMenuItem );
	// The Summary panel of the document sidebar. In wp.editor from WordPress 6.6, in wp.editPost before.
	const PluginPostStatusInfo = ( wp.editor && wp.editor.PluginPostStatusInfo ) || ( wp.editPost && wp.editPost.PluginPostStatusInfo );
	const REMOVED_NOTICE = 'axle-block-restore-removed-on-save';
	const ANCHOR_NOTICE = 'axle-block-restore-anchor-';
	// The save the notice was last worked out for. The component can mount again while the editor settles, and must not show it twice.
	let noticedSave = 0;
	// The command palette arrived in WordPress 6.3. Without it only the menu entries exist.
	const commands = wp.commands && wp.commands.useCommandLoader ? wp.commands : null;

	/**
	 * A Dashicon as an element, which is what the command palette draws.
	 *
	 * @param {string} name Dashicon name.
	 * @return {Element|undefined} Icon, or nothing where Dashicon is gone.
	 */
	function icon( name ) {
		return Dashicon ? el( Dashicon, { icon: name } ) : undefined;
	}

	/**
	 * Whether a block's menu and the command palette offer a restore for a block.
	 *
	 * @param {Function} reader Data registry select.
	 * @param {string}   id     Block client ID.
	 * @return {boolean} True when the block's template, part, pattern or post has revisions to restore from.
	 */
	function canRestoreBlock( reader, id ) {
		if ( ! restore.isSupported( restore.resolveEntity( reader, id ) ) ) {
			return false;
		}

		/**
		 * Filters whether a block offers "Restore from a revision…" in its menu.
		 *
		 * @param {boolean} canRestore Default true.
		 * @param {Object}  block      The selected block.
		 */
		return !! applyFilters( 'axleBlockRestore.canRestore', true, reader( 'core/block-editor' ).getBlock( id ) );
	}

	/**
	 * The command palette entries, for the loader. Reads the selection each time the palette opens.
	 *
	 * @param {Function} open Opens the restore window with { clientId, focusSearch }.
	 * @return {Function} A hook returning { commands, isLoading }.
	 */
	function commandsHook( open ) {
		return function useRestoreCommands() {
			const state = useSelect( ( reader ) => {
				const ids = reader( 'core/block-editor' ).getSelectedBlockClientIds();
				return {
					here: restore.isSupported( restore.resolveEntity( reader, null ) ),
					blockId: 1 === ids.length && canRestoreBlock( reader, ids[ 0 ] ) ? ids[ 0 ] : null,
				};
			}, [] );

			// The palette reads the list on every render, so it only changes when the selection does.
			const entries = useMemo( () => {
				const list = [];
				if ( state.here ) {
					list.push(
						{
							name: 'axle-block-restore/open',
							label: __( 'Restore blocks from a revision', 'axle-block-restore' ),
							icon: icon( 'backup' ),
							callback: ( { close } ) => {
								close();
								open( { clientId: null } );
							},
						},
						{
							name: 'axle-block-restore/search',
							label: __( 'Find text in old revisions', 'axle-block-restore' ),
							icon: icon( 'search' ),
							callback: ( { close } ) => {
								close();
								open( { clientId: null, focusSearch: true } );
							},
						},
						{
							name: 'axle-block-restore/removed',
							label: __( 'Show removed blocks', 'axle-block-restore' ),
							icon: icon( 'trash' ),
							callback: ( { close } ) => {
								close();
								open( { clientId: null, view: 'removed' } );
							},
						}
					);
				}
				// Only while a block is selected.
				if ( state.blockId ) {
					list.push( {
						name: 'axle-block-restore/open-selected',
						label: __( 'Restore selected block from a revision', 'axle-block-restore' ),
						icon: icon( 'backup' ),
						callback: ( { close } ) => {
							close();
							open( { clientId: state.blockId } );
						},
					},
					{
						name: 'axle-block-restore/history-selected',
						label: __( 'Show history of selected block', 'axle-block-restore' ),
						icon: icon( 'clock' ),
						callback: ( { close } ) => {
							close();
							open( { clientId: state.blockId, view: 'history' } );
						},
					} );
				}

				/**
				 * Filters the command palette entries Axle Block Restore adds.
				 *
				 * Each entry is a command for `wp.commands`: name, label, icon and callback.
				 *
				 * @param {Object[]}    entries Default: restore blocks, find text, show removed blocks, and (with a block selected) restore the selected block and show its history.
				 * @param {string|null} blockId Client ID of the selected block, or null.
				 */
				return applyFilters( 'axleBlockRestore.commands', list, state.blockId );
			}, [ state.here, state.blockId ] );

			return { commands: entries, isLoading: false };
		};
	}

	/**
	 * Opens the window from a history link once the editor has its blocks.
	 *
	 * The link is `post.php?post=12&action=edit&axle-block-restore=history&revision=345&path=2`. See
	 * matching.parseDeepLink() for every parameter. The editor drops the parameters from the address
	 * bar itself when it starts, so reloading does not open the window again.
	 *
	 * @param {Function} setOpen Opens the window with { clientId, view, link }.
	 */
	function useDeepLink( setOpen ) {
		useEffect( () => {
			const link = restore.matching.parseDeepLink( addressAtLoad );
			if ( ! link ) {
				return undefined;
			}

			/**
			 * Filters whether a history link opens the restore window.
			 *
			 * @param {boolean} enabled Default true.
			 * @param {Object}  link    What the link names: revision, path, anchor and clientId.
			 */
			if ( ! applyFilters( 'axleBlockRestore.deepLinkEnabled', true, link ) ) {
				return undefined;
			}

			let finished = false;
			let unsubscribe = () => undefined;
			const timeout = window.setTimeout( () => {
				finished = true;
				unsubscribe();
			}, 30000 );

			const ready = () => {
				const editor = select( 'core/editor' );
				const entity = restore.resolveEntity( select, null );
				return !! editor.getCurrentPostId() && restore.isSupported( entity ) && ( select( 'core/block-editor' ).getBlockCount() > 0 || '' === editor.getEditedPostContent() );
			};

			const go = () => {
				if ( finished || ! ready() ) {
					return;
				}
				finished = true;
				unsubscribe();
				window.clearTimeout( timeout );

				restore.resolveDeepLink( link ).then( ( target ) => {
					// Older editors keep the address as it is, so take the link out of it here: a reload must not open the window again.
					const params = new URLSearchParams( window.location.search );
					[ 'axle-block-restore', 'axle-revision', 'revision', 'path', 'anchor', 'clientId' ].forEach( ( key ) => params.delete( key ) );
					window.history.replaceState( null, '', window.location.pathname + ( params.toString() ? '?' + params.toString() : '' ) + window.location.hash );
					if ( target.clientId ) {
						wp.data.dispatch( 'core/block-editor' ).selectBlock( target.clientId );
					}

					/**
					 * Fires when a history link opens the restore window.
					 *
					 * @param {Object}      details          What was opened.
					 * @param {string|null} details.clientId Block the link was matched to in the post now, or null.
					 * @param {number}      details.revision Revision the link names, or 0.
					 * @param {boolean}     details.missing  True when the link named a block that is not in the post any more.
					 */
					wp.hooks.doAction( 'axleBlockRestore.deepLinkOpened', { clientId: target.clientId, revision: target.revision, missing: target.missing } );
					// The plugin's component can be mounted again while the editor settles, so the request is kept outside it too.
					restore.pendingOpen = { clientId: target.clientId, view: target.clientId ? 'history' : 'revisions', link: target };
					setOpen( restore.pendingOpen );
				} );
			};

			unsubscribe = wp.data.subscribe( go );
			go();

			return () => {
				finished = true;
				unsubscribe();
				window.clearTimeout( timeout );
			};
		}, [ setOpen ] );
	}

	/**
	 * Whether the editor watches for blocks with text removed since the last save. Read once per editor.
	 *
	 * @return {boolean} True in the post editor, unless a filter says no.
	 */
	function sinceSaveEnabled() {
		const config = restore.config || {};

		/**
		 * Filters whether the post editor watches for blocks with text removed since the last save: the line in the
		 * document sidebar, the notice after a save that removed some, and the list at the top of Removed blocks.
		 *
		 * @param {boolean} enabled Default true.
		 */
		return !! config.sinceSave && !! applyFilters( 'axleBlockRestore.sinceSaveEnabled', true );
	}

	/**
	 * After a save that removed a section's worth of blocks with text, a notice offers to show them.
	 *
	 * @param {Object}   since   Result of useSinceSave().
	 * @param {Function} setOpen Opens the restore window.
	 */
	function useRemovedOnSave( since, setOpen ) {
		const { createWarningNotice, removeNotice } = useDispatch( 'core/notices' );

		useEffect( () => {
			if ( ! since.saveCount || since.saveCount === noticedSave ) {
				return;
			}
			noticedSave = since.saveCount;
			// A notice is about one save. The next save takes it away, and puts up its own when it removed blocks too.
			removeNotice( REMOVED_NOTICE );
			const last = since.lastSave;
			if ( ! last || ! last.notice ) {
				return;
			}
			const count = last.removed.length;

			/**
			 * Filters the notice shown after a save that removed blocks with text.
			 *
			 * @param {string}   message Default "Your last save removed 3 blocks with text. Put them back?".
			 * @param {Object[]} entries The removed blocks.
			 */
			const message = applyFilters(
				'axleBlockRestore.removedOnSaveMessage',
				sprintf(
					/* translators: %d: number of blocks with text that the save removed. */
					_n( 'Your last save removed %d block with text. Put it back?', 'Your last save removed %d blocks with text. Put them back?', count, 'axle-block-restore' ),
					count
				),
				last.removed
			);
			createWarningNotice( message, {
				id: REMOVED_NOTICE,
				isDismissible: true,
				actions: [
					{
						label: __( 'Show removed blocks', 'axle-block-restore' ),
						onClick: () => {
							removeNotice( REMOVED_NOTICE );
							setOpen( { clientId: null, view: 'removed' } );
						},
					},
				],
			} );

			/**
			 * Fires after a save removed blocks with text and the editor offered them back.
			 *
			 * @param {Object}   details         What was removed.
			 * @param {Object[]} details.entries The removed blocks: name, title, text, path in the save before, and block.
			 * @param {number}   details.postId  The post.
			 */
			doAction( 'axleBlockRestore.removedOnSave', { entries: last.removed, postId: select( 'core/editor' ).getCurrentPostId() } );
		}, [ since.saveCount ] ); // eslint-disable-line react-hooks/exhaustive-deps
	}

	/**
	 * Whether the editor warns when an anchor that other pages link to is removed or renamed. Read once per editor.
	 *
	 * @return {boolean} True in the post editor, unless a filter says no.
	 */
	function anchorGuardEnabled() {
		/**
		 * Filters whether the post editor warns when an anchor that other pages link to is removed or renamed.
		 *
		 * @param {boolean} enabled Default true.
		 */
		return !! ( restore.config || {} ).anchorGuard && !! applyFilters( 'axleBlockRestore.anchorGuardEnabled', true );
	}

	/**
	 * The anchors of the blocks in the editor now, and which blocks there are.
	 *
	 * @return {{map: Object<string,string>, inPost: Object<string,boolean>}} Anchor by client ID, and the client IDs in the post.
	 */
	function anchorSnapshot() {
		const blocks = select( 'core/block-editor' ).getBlocks();
		const inPost = {};
		restore.matching.flatten( blocks ).forEach( ( item ) => {
			inPost[ item.block.clientId ] = true;
		} );

		return { map: restore.matching.anchorMap( blocks ), inPost };
	}

	/**
	 * The anchor guard. Remembers the anchors the post had when it was loaded or last saved. When one is removed or
	 * renamed and other pages link to it, a notice names those pages and offers to put the anchor back. The notice goes
	 * once the anchor is back, and after a save.
	 *
	 * @param {Function} setOpen Opens the restore window.
	 */
	function useAnchorGuard( setOpen ) {
		const enabled = useMemo( anchorGuardEnabled, [] );
		const { createWarningNotice, createInfoNotice, removeNotice } = useDispatch( 'core/notices' );

		useEffect( () => {
			if ( ! enabled ) {
				return undefined;
			}

			let baseline = null;
			let timer = 0;
			let wasSaving = false;
			const asked = {};
			const shown = {};

			const clear = () => {
				Object.keys( shown ).forEach( ( anchor ) => removeNotice( ANCHOR_NOTICE + anchor ) );
				Object.keys( shown ).forEach( ( anchor ) => delete shown[ anchor ] );
				Object.keys( asked ).forEach( ( anchor ) => delete asked[ anchor ] );
			};

			// The pages that link to an anchor of this post. Asked once per anchor until the next save.
			const pagesFor = ( anchor ) => {
				if ( ! asked[ anchor ] ) {
					const postId = select( 'core/editor' ).getCurrentPostId();
					asked[ anchor ] = wp
						.apiFetch( { path: wp.url.addQueryArgs( '/axle-block-restore/v1/anchors/' + postId, { anchors: [ anchor ] } ) } )
						.then( ( response ) => ( {
							pages: ( response && response.links && response.links[ anchor ] ) || [],
							// Until the first index is done a page that links here can be missed.
							incomplete: ! response || false === response.indexed,
						} ) )
						.catch( () => ( { pages: [], incomplete: true } ) );
				}
				return asked[ anchor ];
			};

			// The check could not say for sure: the index is not finished or the request failed. Says so, instead of looking like "nobody links here".
			const unsure = ( lost ) => {
				/**
				 * Filters the notice shown when the editor cannot tell whether pages link to an anchor that was removed or renamed.
				 *
				 * @param {string} message Default "The anchor #pricing is gone. Links are still being indexed, or the check failed, so pages that link to it may be missed."
				 * @param {Object} lost    The anchor: anchor, kind (renamed or removed), clientId and newAnchor.
				 */
				const message = applyFilters(
					'axleBlockRestore.anchorGuardUnsureMessage',
					/* translators: %s: anchor. */
					sprintf( __( 'The anchor #%s is gone. Links are still being indexed, or the check failed, so pages that link to it may be missed.', 'axle-block-restore' ), lost.anchor ),
					lost
				);
				createInfoNotice( message, { id: ANCHOR_NOTICE + lost.anchor, isDismissible: true } );
				wp.a11y.speak( message, 'polite' );

				/**
				 * Fires when the editor could not tell whether pages link to an anchor that was removed or renamed.
				 *
				 * @param {Object} details        What was found.
				 * @param {Object} details.anchor The anchor: anchor, kind, clientId and newAnchor.
				 * @param {number} details.postId The post being edited.
				 */
				doAction( 'axleBlockRestore.anchorLinksUnknown', { anchor: lost, postId: select( 'core/editor' ).getCurrentPostId() } );
			};

			const warn = ( lost, pages ) => {
				const names = pages.slice( 0, 5 ).map( ( page ) => page.title || __( '(no title)', 'axle-block-restore' ) );
				const more = pages.length - names.length;
				const list = names.join( ', ' ) + ( more > 0 ? ' ' + sprintf( /* translators: %d: number of pages not named. */ _n( 'and %d more', 'and %d more', more, 'axle-block-restore' ), more ) : '' );
				const renamed = 'renamed' === lost.kind;
				const base = renamed
					? /* translators: 1: anchor, 2: number of pages, 3: page titles. */ _n( 'You renamed the anchor #%1$s. %2$d page links to it: %3$s.', 'You renamed the anchor #%1$s. %2$d pages link to it: %3$s.', pages.length, 'axle-block-restore' )
					: /* translators: 1: anchor, 2: number of pages, 3: page titles. */ _n( 'The anchor #%1$s was removed. %2$d page links to it: %3$s.', 'The anchor #%1$s was removed. %2$d pages link to it: %3$s.', pages.length, 'axle-block-restore' );

				/**
				 * Filters the notice shown when an anchor that other pages link to is removed or renamed.
				 *
				 * @param {string}   message Default "The anchor #pricing was removed. 2 pages link to it: About, Plans."
				 * @param {Object}   lost    The anchor: anchor, kind (renamed or removed), clientId and newAnchor.
				 * @param {Object[]} pages   The pages that link to it: id, title, link, edit and self.
				 */
				const message = applyFilters( 'axleBlockRestore.anchorGuardMessage', sprintf( base, lost.anchor, pages.length, list ), lost, pages );
				const action = renamed
					? {
							label: __( 'Put the anchor back', 'axle-block-restore' ),
							onClick: () => {
								wp.data.dispatch( 'core/block-editor' ).updateBlockAttributes( lost.clientId, { anchor: lost.anchor } );
							},
					  }
					: {
							label: __( 'Show removed blocks', 'axle-block-restore' ),
							onClick: () => {
								removeNotice( ANCHOR_NOTICE + lost.anchor );
								setOpen( { clientId: null, view: 'removed' } );
							},
					  };
				createWarningNotice( message, { id: ANCHOR_NOTICE + lost.anchor, isDismissible: true, actions: [ action ] } );
				wp.a11y.speak( message, 'polite' );

				/**
				 * Fires when the editor warned about an anchor that other pages link to.
				 *
				 * @param {Object}   details        What was found.
				 * @param {Object}   details.anchor The anchor: anchor, kind, clientId and newAnchor.
				 * @param {Object[]} details.pages  The pages that link to it.
				 * @param {number}   details.postId The post being edited.
				 */
				doAction( 'axleBlockRestore.anchorLinksFound', { anchor: lost, pages, postId: select( 'core/editor' ).getCurrentPostId() } );
			};

			const check = () => {
				timer = 0;
				const editor = select( 'core/editor' );
				if ( ! editor.getCurrentPostId() ) {
					return;
				}
				const now = anchorSnapshot();
				if ( ! baseline ) {
					// The first look is the post as it was loaded: nothing was removed yet.
					if ( select( 'core/block-editor' ).getBlockCount() > 0 || '' === editor.getEditedPostContent() ) {
						baseline = now;
					}
					return;
				}

				const lost = restore.matching.lostAnchors( baseline.map, now.map, now.inPost );
				const keys = lost.map( ( item ) => item.anchor );
				// An anchor that is back needs no warning.
				Object.keys( shown ).forEach( ( anchor ) => {
					if ( keys.indexOf( anchor ) === -1 ) {
						removeNotice( ANCHOR_NOTICE + anchor );
						delete shown[ anchor ];
					}
				} );
				lost.forEach( ( item ) => {
					if ( shown[ item.anchor ] ) {
						return;
					}
					shown[ item.anchor ] = true;
					pagesFor( item.anchor ).then( ( { pages, incomplete } ) => {
						// Still lost, and somebody links to it, or the check cannot say.
						const nowSnap = anchorSnapshot();
						const still = restore.matching.lostAnchors( baseline.map, nowSnap.map, nowSnap.inPost );
						const stillLost = still.some( ( other ) => other.anchor === item.anchor ) && shown[ item.anchor ];
						if ( pages.length && stillLost ) {
							warn( item, pages );
						} else if ( incomplete && stillLost ) {
							unsure( item );
						} else {
							delete shown[ item.anchor ];
						}
					} );
				} );
			};

			const unsubscribe = wp.data.subscribe( () => {
				const editor = select( 'core/editor' );
				const saving = !! editor.isSavingPost && editor.isSavingPost();
				if ( wasSaving && ! saving && editor.didPostSaveRequestSucceed && editor.didPostSaveRequestSucceed() ) {
					// Saved: what is in the post now is the new starting point, and the links may have changed.
					clear();
					baseline = anchorSnapshot();
				}
				wasSaving = saving;

				if ( ! timer ) {
					timer = window.setTimeout( check, 600 );
				}
			} );

			return () => {
				unsubscribe();
				window.clearTimeout( timer );
				clear();
			};
		}, [ enabled ] ); // eslint-disable-line react-hooks/exhaustive-deps
	}

	/**
	 * The plugin's line in the Summary panel of the document sidebar: blocks removed since the last save, and a way into the window.
	 *
	 * @param {Object} props Blocks removed since the last save, and the open callback.
	 * @return {Element} Content.
	 */
	function SidebarEntry( { removed, onOpen } ) {
		const count = removed.length;

		return el(
			'div',
			{ className: 'axle-block-restore-sidebar' },
			count > 0 &&
				el(
					'p',
					{ className: 'axle-block-restore-sidebar__removed' },
					sprintf(
						/* translators: %d: number of blocks with text removed since the post was last saved. */
						_n( 'You removed %d block with text since the last save.', 'You removed %d blocks with text since the last save.', count, 'axle-block-restore' ),
						count
					),
					' ',
					el( Button, { variant: 'link', onClick: () => onOpen( { clientId: null, view: 'removed' } ) }, 1 === count ? __( 'Show it', 'axle-block-restore' ) : __( 'Show them', 'axle-block-restore' ) )
				),
			el( Button, { variant: 'tertiary', icon: 'backup', className: 'axle-block-restore-sidebar__open', onClick: () => onOpen( { clientId: null } ) }, __( 'Restore blocks from a revision', 'axle-block-restore' ) )
		);
	}

	function BlockRestore() {
		const [ open, setOpen ] = useState( () => restore.pendingOpen || null );
		useDeepLink( setOpen );
		const here = useSelect( ( reader ) => restore.isSupported( restore.resolveEntity( reader, null ) ), [] );
		const watching = useMemo( sinceSaveEnabled, [] );
		useEffect( () => {
			if ( watching ) {
				restore.sinceSave.start();
			}
		}, [ watching ] );
		const since = restore.useSinceSave();
		useRemovedOnSave( since, setOpen );
		useAnchorGuard( setOpen );

		/**
		 * Filters whether the document sidebar's Summary panel has the plugin's line: blocks removed since the last save, and "Restore blocks from a revision".
		 *
		 * @param {boolean} show Default true.
		 */
		const sidebar = here && PluginPostStatusInfo && !! applyFilters( 'axleBlockRestore.sidebarEntry', true );

		// One hook for the palette's lifetime: a new one on every render would register again each time.
		const hook = useCallback( commandsHook( setOpen ), [] ); // eslint-disable-line react-hooks/exhaustive-deps
		if ( commands ) {
			// Called on every render, in the same order, as hooks must be.
			commands.useCommandLoader( { name: 'axle-block-restore/commands', hook } );
		}

		return el(
			Fragment,
			null,
			sidebar && el( PluginPostStatusInfo, { className: 'axle-block-restore-sidebar-row' }, el( SidebarEntry, { removed: watching ? since.removed : [], onOpen: setOpen } ) ),
			here &&
				PluginMoreMenuItem &&
				el(
					PluginMoreMenuItem,
					{ icon: 'backup', onClick: () => setOpen( { clientId: null } ) },
					__( 'Restore blocks from a revision', 'axle-block-restore' )
				),
			el( BlockSettingsMenuControls, null, ( fillProps ) => {
				const ids = fillProps.selectedClientIds || [];
				if ( 1 !== ids.length || ! canRestoreBlock( select, ids[ 0 ] ) ) {
					return null;
				}
				return el(
					MenuItem,
					{
						icon: 'backup',
						onClick: () => {
							setOpen( { clientId: ids[ 0 ] } );
							fillProps.onClose();
						},
					},
					__( 'Restore from a revision…', 'axle-block-restore' )
				);
			} ),
			el( BlockSettingsMenuControls, null, ( fillProps ) => {
				const ids = fillProps.selectedClientIds || [];
				if ( 1 !== ids.length || ! canRestoreBlock( select, ids[ 0 ] ) ) {
					return null;
				}
				return el(
					MenuItem,
					{
						icon: 'clock',
						onClick: () => {
							setOpen( { clientId: ids[ 0 ], view: 'history' } );
							fillProps.onClose();
						},
					},
					__( 'Block history', 'axle-block-restore' )
				);
			} ),
			open && el( restore.RestoreModal, { clientId: open.clientId, focusSearch: !! open.focusSearch, view: open.view || 'revisions', link: open.link, onClose: () => {
				restore.pendingOpen = null;
				setOpen( null );
			} } )
		);
	}

	registerPlugin( 'axle-block-restore', { render: BlockRestore } );
} )( window.wp, window.axleBlockRestore );
