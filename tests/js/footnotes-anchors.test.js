// Unit tests for footnotes that come back with a block, and for the anchors the anchor guard watches. Run: npm run test:unit:js
const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const m = require( '../../assets/js/matching.js' );

const NOTE = '<!-- wp:paragraph --><p>Text<sup data-fn="a1b2" class="fn"><a href="#a1b2" id="a1b2-link">1</a></sup> and<sup data-fn="c3d4" class="fn"><a href="#c3d4" id="c3d4-link">2</a></sup><sup data-fn="a1b2" class="fn">3</sup></p><!-- /wp:paragraph -->';

test( 'footnote IDs are read in order, each once', () => {
	assert.deepEqual( m.footnoteIds( NOTE ), [ 'a1b2', 'c3d4' ] );
	assert.deepEqual( m.footnoteIds( '<p>No notes</p>' ), [] );
	assert.deepEqual( m.footnoteIds( undefined ), [] );
} );

test( 'a footnote the post lacks is added and one it has is kept as it is', () => {
	const current = JSON.stringify( [ { id: 'a1b2', content: 'Edited today' } ] );
	const merged = m.mergeFootnotes( current, [ { id: 'a1b2', content: 'Old text' }, { id: 'c3d4', content: 'Second' } ] );

	assert.deepEqual( JSON.parse( merged.json ), [ { id: 'a1b2', content: 'Edited today' }, { id: 'c3d4', content: 'Second' } ] );
	assert.deepEqual( merged.added, [ { id: 'c3d4', content: 'Second' } ] );
} );

test( 'a post with no footnotes, or broken meta, still takes the notes', () => {
	assert.deepEqual( JSON.parse( m.mergeFootnotes( '', [ { id: 'x', content: 'Y' } ] ).json ), [ { id: 'x', content: 'Y' } ] );
	assert.deepEqual( JSON.parse( m.mergeFootnotes( '{not json', [ { id: 'x', content: 'Y' } ] ).json ), [ { id: 'x', content: 'Y' } ] );
	assert.equal( m.mergeFootnotes( '[]', [] ).added.length, 0 );
} );

const block = ( clientId, anchor, innerBlocks = [] ) => ( { clientId, name: 'core/heading', attributes: anchor ? { anchor } : {}, innerBlocks } );

test( 'the anchor of every block is mapped, inner blocks too', () => {
	const map = m.anchorMap( [ block( 'a', 'pricing' ), block( 'b', '', [ block( 'c', 'team' ) ] ) ] );
	assert.deepEqual( map, { a: 'pricing', c: 'team' } );
} );

test( 'an anchor that is gone is reported as removed or renamed', () => {
	const before = { a: 'pricing', b: 'team', c: 'faq' };
	const now = { a: 'plans', c: 'faq' };
	const inPost = { a: true, c: true };
	const lost = m.lostAnchors( before, now, inPost );

	assert.deepEqual( lost, [
		{ anchor: 'pricing', clientId: 'a', kind: 'renamed', newAnchor: 'plans' },
		{ anchor: 'team', clientId: 'b', kind: 'removed', newAnchor: '' },
	] );
} );

test( 'an anchor still on some block is not lost, and a block whose anchor was cleared counts as renamed', () => {
	assert.deepEqual( m.lostAnchors( { a: 'pricing' }, { z: 'pricing' }, { z: true } ), [] );
	assert.equal( m.lostAnchors( { a: 'pricing' }, {}, { a: true } )[ 0 ].kind, 'renamed' );
	assert.equal( m.lostAnchors( {}, { a: 'new' }, { a: true } ).length, 0 );
} );

test( 'an empty note the editor made for a marker takes the text, and a note with no text is not added', () => {
	const current = JSON.stringify( [ { id: 'a1b2', content: '' } ] );
	const merged = m.mergeFootnotes( current, [ { id: 'a1b2', content: 'Old text' }, { id: 'c3d4', content: '  ' } ] );

	assert.deepEqual( JSON.parse( merged.json ), [ { id: 'a1b2', content: 'Old text' } ] );
	assert.equal( merged.added.length, 1 );
} );
