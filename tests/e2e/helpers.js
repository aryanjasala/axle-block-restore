// Helpers shared by this plugin's end-to-end specs: posts with revisions and the two ways to open the restore window.
const { expect } = require( './utils' );

const p = ( text ) => `<!-- wp:paragraph --><p>${ text }</p><!-- /wp:paragraph -->`;
const heading = '<!-- wp:heading --><h2 class="wp-block-heading">Ingredients</h2><!-- /wp:heading -->';
const group = ( inner ) => `<!-- wp:group --><div class="wp-block-group">${ p( inner ) }</div><!-- /wp:group -->`;

// Oldest to newest. The last one is what the editor shows.
const VERSIONS = [
	[ p( 'Intro paragraph about cooking.' ), heading, p( 'Flour, sugar, eggs.' ), group( 'Inner note: bake at 200C.' ), p( 'Old closing line that someone deleted.' ) ],
	[ p( 'Intro about baking bread.' ), heading, p( 'Flour, sugar, eggs.' ), group( 'Inner note: bake at 200C.' ), p( 'Old closing line that someone deleted.' ) ],
	[ p( 'Intro about baking bread.' ), heading, p( 'Flour, water, salt.' ), group( 'Inner note: bake at 220C.' ) ],
].map( ( blocks ) => blocks.join( '\n\n' ) );

/**
 * A post with one revision per version, saved through the REST API as the admin.
 */
async function createPost( rest, title ) {
	const created = await rest( 'POST', '/wp/v2/posts', { title, status: 'draft', content: 'Start' } );
	for ( const content of VERSIONS ) {
		await rest( 'POST', `/wp/v2/posts/${ created.body.id }`, { content, status: 'publish' } );
	}
	return created.body.id;
}

// The editor's own notices: .components-notice up to WordPress 7.1, .notices-inline-notices__notice from 7.2.
const NOTICE = '.components-notice, .notices-inline-notices__notice';

const blocksNow = ( page ) =>
	page.evaluate( () =>
		window.wp.data
			.select( 'core/block-editor' )
			.getBlocks()
			.map( ( block ) => ( block.innerBlocks.length ? block.innerBlocks.map( ( inner ) => String( inner.attributes.content ) ).join( '|' ) : String( block.attributes.content ) ) )
	);

/**
 * Chooses "Restore blocks from a revision" in the editor's Options menu (⋮ at the top right).
 * WordPress 7.2 lists the items of plugins in a "Panels" submenu; older versions list them in the menu itself.
 */
async function chooseFromEditorMenu( page ) {
	await page.getByRole( 'region', { name: 'Editor top bar' } ).getByRole( 'button', { name: 'Options' } ).click();
	const item = page.getByRole( 'menuitem', { name: 'Restore blocks from a revision' } );
	const panels = page.getByRole( 'menuitem', { name: 'Panels', exact: true } );
	await expect( item.or( panels ).first() ).toBeVisible();
	if ( ! ( await item.isVisible() ) ) {
		await panels.click();
	}
	await item.click();
}

async function openPostModal( page ) {
	await chooseFromEditorMenu( page );
	const modal = page.getByRole( 'dialog', { name: /^(Restore this .* from a revision|Restore blocks from a revision|History of this .*|Removed blocks|Copy from another post)$/ } );
	await expect( modal.locator( '.axle-block-restore-revision' ).first() ).toBeVisible();
	return modal;
}

async function openBlockModal( page, clientId ) {
	await page.evaluate( ( id ) => window.wp.data.dispatch( 'core/block-editor' ).selectBlock( id ), clientId );
	await page.getByRole( 'toolbar', { name: 'Block tools' } ).getByRole( 'button', { name: 'Options' } ).click();
	await page.getByRole( 'menuitem', { name: 'Restore from a revision…' } ).click();
	const modal = page.getByRole( 'dialog', { name: /^(Restore this .* from a revision|Restore blocks from a revision|History of this .*|Removed blocks|Copy from another post)$/ } );
	await expect( modal.locator( '.axle-block-restore-revision' ).first() ).toBeVisible();
	return modal;
}

module.exports = { p, heading, group, VERSIONS, NOTICE, createPost, blocksNow, chooseFromEditorMenu, openPostModal, openBlockModal };
