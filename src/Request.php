<?php
/**
 * Read-only query arguments of a request.
 *
 * @package AryanX\Axle\BlockRestore
 */

namespace AryanX\Axle\BlockRestore;

defined( 'ABSPATH' ) || exit;

/**
 * Reads query arguments that only choose where a link goes: the history link's
 * post, revision and block. They never change data, so they carry no nonce.
 * Nothing in the plugin changes data from a query argument.
 */
final class Request {

	/**
	 * A query argument as plain text, unslashed and sanitized.
	 *
	 * @param string $key Argument name.
	 * @return string|null Null when it is missing or not a string.
	 */
	public static function text( string $key ): ?string {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only navigation, see the class comment.
		if ( ! isset( $_GET[ $key ] ) || ! is_string( $_GET[ $key ] ) ) {
			return null;
		}

		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only navigation, see the class comment.
		return sanitize_text_field( wp_unslash( $_GET[ $key ] ) );
	}
}
