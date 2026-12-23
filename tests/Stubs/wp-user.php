<?php
/**
 * A minimal WP_User for tests that mail people.
 *
 * @package AryanX\Axle\BlockRestore
 */

if ( ! class_exists( 'WP_User' ) ) {
	#[\AllowDynamicProperties]
	class WP_User {
		/** @var int */
		public $ID = 0;
		/** @var string */
		public $display_name = '';
		/** @var string */
		public $user_email = '';
	}
}
