// Footnotes come back with their paragraph: the note text lives in the post's meta, not in the block.
const { test, expect, openEditor, wp, wpEval } = require( './utils' );
const { p } = require( './helpers' );

const NOTE = 'Source: the 2024 bakers survey, page 12.';
const NOTE_ID = 'f1e2d3c4-0000-4000-8000-000000000001';
const PARAGRAPH = `<!-- wp:paragraph --><p>Most bakers proof overnight.<sup data-fn="${ NOTE_ID }" class="fn"><a href="#${ NOTE_ID }" id="${ NOTE_ID }-link">1</a></sup></p><!-- /wp:paragraph -->`;

// A post whose old revision has the footnote, and whose current version has neither the paragraph nor the note.
function createPostWithFootnote() {
	const json = JSON.stringify( [ { id: NOTE_ID, content: NOTE } ] );
	const start = p( 'Start.' );
	const php = ( text ) => text.replace( /\\/g, '\\\\' ).replace( /'/g, "\\'" );
	return Number(
		wpEval(
			`$id = wp_insert_post( array( 'post_title' => 'ABR footnotes', 'post_status' => 'publish', 'post_content' => '${ php( start ) }' ) );
			update_post_meta( $id, 'footnotes', '${ php( json ) }' );
			wp_update_post( array( 'ID' => $id, 'post_content' => '${ php( start + '\n\n' + PARAGRAPH ) }' ) );
			update_post_meta( $id, 'footnotes', '[]' );
			wp_update_post( array( 'ID' => $id, 'post_content' => '${ php( start ) }' ) );
			echo $id;`
		)
	);
}

test.describe( 'Axle Block Restore: footnotes', () => {
	test( 'a paragraph put back from a revision brings its footnote text', async ( { page } ) => {
		const postId = createPostWithFootnote();
		await openEditor( page, postId );
		await page.evaluate( () => {
			window.robNotes = [];
			window.wp.hooks.addAction( 'axleBlockRestore.footnotesRestored', 'axle-block-restore-e2e', ( details ) => window.robNotes.push( details.notes.map( ( note ) => note.id ) ) );
			window.wp.data.dispatch( 'core/commands' ).close();
			window.wp.data.dispatch( 'core/commands' ).open();
		} );
		await page.getByRole( 'combobox', { name: /Search commands/i } ).fill( 'Show removed blocks' );
		await page.getByRole( 'option', { name: 'Show removed blocks' } ).click();
		const modal = page.getByRole( 'dialog', { name: 'Removed blocks' } );
		const card = modal.locator( '.axle-block-restore-card', { hasText: 'Most bakers proof overnight' } );
		await expect( card ).toHaveCount( 1 );
		await card.getByRole( 'button', { name: 'Put it back where it was' } ).click();
		await expect( modal ).toHaveCount( 0 );

		// The note text is in the post's meta in the editor, and the person is told.
		await expect.poll( () => page.evaluate( () => window.wp.data.select( 'core/editor' ).getEditedPostAttribute( 'meta' ).footnotes ) ).toContain( NOTE );
		expect( await page.evaluate( () => window.robNotes ) ).toEqual( [ [ NOTE_ID ] ] );

		// After a save it is in the database too.
		await page.evaluate( () => window.wp.data.dispatch( 'core/editor' ).savePost() );
		await expect.poll( () => wp( 'post', 'meta', 'get', String( postId ), 'footnotes' ) ).toContain( NOTE );
	} );

	test( 'a note the post already has is not changed, and a person without access gets nothing', async ( { rest } ) => {
		const postId = createPostWithFootnote();
		wp( 'post', 'meta', 'update', String( postId ), 'footnotes', JSON.stringify( [ { id: NOTE_ID, content: 'Edited today' } ] ) );

		const merged = JSON.parse( wpEval( `echo wp_json_encode( AryanX\\Axle\\BlockRestore\\Footnotes::merge( get_post_meta( ${ postId }, 'footnotes', true ), array( array( 'id' => '${ NOTE_ID }', 'content' => 'Old' ) ) ) );` ) );
		expect( merged.added ).toEqual( [] );
		expect( JSON.parse( merged.json )[ 0 ].content ).toBe( 'Edited today' );

		const missing = await rest( 'GET', `/axle-block-restore/v1/footnotes/999999?ids[]=${ NOTE_ID }` );
		expect( missing.status ).toBe( 403 );
	} );

	test( 'wp axle-block-restore restore brings the footnotes back', async () => {
		const postId = createPostWithFootnote();
		const revision = wp( 'post', 'list', '--post_type=revision', `--post_parent=${ postId }`, '--orderby=ID', '--order=ASC', '--format=ids' ).split( ' ' ).map( Number );
		const withNote = revision.find( ( id ) => wp( 'post', 'get', String( id ), '--field=post_content' ).includes( NOTE_ID ) );
		expect( withNote ).toBeTruthy();

		const output = wp( 'axle-block-restore', 'restore', String( postId ), String( withNote ), '1', '--force' );
		expect( output ).toContain( '1 footnotes brought back' );
		expect( wp( 'post', 'meta', 'get', String( postId ), 'footnotes' ) ).toContain( NOTE );
	} );
} );
