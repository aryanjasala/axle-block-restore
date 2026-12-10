/**
 * ESLint for the scripts in assets/: `npm run lint:js`. Starts from the wp-scripts
 * defaults; every change below says why.
 */
const defaults = require( '@wordpress/scripts/config/eslint.config.cjs' );

module.exports = [
	...defaults,
	{
		ignores: [
			'dist/**',
			'**/*.min.js',
			// Shared Axle files, the same in every Axle plugin: they change in the template, not here.
			'assets/axle-front.js',
			'assets/axle-ui.js',
			'assets/axle-wall.js',
		],
	},
	{
		rules: {
			// The code is formatted by hand in the WordPress style, not by Prettier.
			'prettier/prettier': 'off',
			// A component documents its props object once; a @param line per prop would repeat the code.
			'jsdoc/require-param': [ 'error', { checkDestructured: false } ],
			'jsdoc/check-param-names': [ 'error', { checkDestructured: false } ],
			// The generic helpers take any value or any callback, and `*` and `Function` say exactly that.
			'jsdoc/reject-any-type': 'off',
			'jsdoc/reject-function-type': 'off',
		},
	},
	{
		// One file for the editor and the Node unit tests, written in ES5 syntax throughout:
		// moving 1,400 lines of matching code to let/const would be a rewrite, not a lint fix.
		files: [ 'assets/js/matching.js' ],
		languageOptions: {
			globals: { self: 'readonly' },
		},
		rules: {
			'no-var': 'off',
			'object-shorthand': 'off',
		},
	},
];
