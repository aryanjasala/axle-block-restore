// Unit tests for removing inline Note markers from a copied block.
const test = require( 'node:test' );
const assert = require( 'node:assert/strict' );
const m = require( '../../assets/js/matching.js' );

test( 'a copy keeps the marked words and drops the inline note wrapper', () => {
	const original = {
		name: 'core/paragraph',
		attributes: { content: 'See <mark class="wp-note has-x" data-id="9">this part</mark> and <strong>that</strong>.' },
		innerBlocks: [],
	};
	const copy = m.withoutNoteIds( original );

	assert.equal( copy.attributes.content, 'See this part and <strong>that</strong>.' );
	assert.match( original.attributes.content, /wp-note/ );
} );

test( 'other mark elements stay', () => {
	const original = { name: 'core/paragraph', attributes: { content: 'a <mark class="has-inline-color">b</mark>' }, innerBlocks: [] };
	assert.deepEqual( m.withoutNoteIds( original ), original );
} );

test( 'marks inside nested blocks go too', () => {
	const inner = { name: 'core/paragraph', attributes: { content: '<mark class="wp-note">x</mark>' }, innerBlocks: [] };
	const copy = m.withoutNoteIds( { name: 'core/group', attributes: {}, innerBlocks: [ inner ] } );
	assert.equal( copy.innerBlocks[ 0 ].attributes.content, 'x' );
} );
