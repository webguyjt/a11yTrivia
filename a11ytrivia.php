<?php
/**
 * Plugin Name: a11yTrivia
 * Plugin URI:  https://shiftoutstrategy.com
 * Description: Accessible, real-time, host-controlled trivia for live events. Includes SOC Hub for the shared question library.
 * Version:     3.0.0
 * Author:      Shift Out Consulting
 * Text Domain: a11ytrivia
 * License:     GPL v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 */

defined( 'ABSPATH' ) || exit;

define( 'A11YTRIVIA_VERSION', '3.0.0' );
define( 'A11YTRIVIA_DIR',     plugin_dir_path( __FILE__ ) );
define( 'A11YTRIVIA_URL',     plugin_dir_url( __FILE__ ) );

// SOC Hub ships inside this plugin. If a newer copy is already active, that one loads instead.
require_once A11YTRIVIA_DIR . 'soc-hub/bootstrap.php';

spl_autoload_register( function ( $class ) {
    $prefix = 'A11yTrivia_';
    if ( strpos( $class, $prefix ) !== 0 ) return;
    $file = A11YTRIVIA_DIR . 'includes/class-' .
            strtolower( str_replace( array( $prefix, '_' ), array( '', '-' ), $class ) ) . '.php';
    if ( file_exists( $file ) ) require $file;
} );

register_activation_hook( __FILE__, function () {
    SOC_Hub::activate_module( 'library' );
    A11yTrivia_Installer::activate();
    A11yTrivia_Host_Dashboard::flush();
} );
register_deactivation_hook( __FILE__, array( 'A11yTrivia_Installer', 'deactivate' ) );

add_action( 'plugins_loaded', function () {
    if ( ! class_exists( 'SOC_Hub' ) ) {
        // The Hub failed to load; nothing here can work without it.
        add_action( 'admin_notices', function () {
            echo '<div class="notice notice-error"><p>a11yTrivia could not load SOC Hub. Reinstall the plugin.</p></div>';
        } );
        return;
    }

    SOC_Hub::register_product( 'a11ytrivia', array( 'name' => 'a11yTrivia', 'version' => A11YTRIVIA_VERSION, 'file' => plugin_basename( __FILE__ ) ) );
    SOC_Hub::use_module( 'library' );
    A11yTrivia_Installer::maybe_install();

    // When a library question is deleted, drop this plugin's manual score overrides for it.
    add_action( 'soc_question_deleted', function ( $question_id ) {
        global $wpdb;
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_manual_scores', array( 'question_id' => absint( $question_id ) ) );
    } );

    A11yTrivia_REST_API::init();
    A11yTrivia_Admin::init();
    A11yTrivia_Frontend::init();
    A11yTrivia_Preview::init();
    A11yTrivia_Presenter::init();
    A11yTrivia_Spectator::init();
    A11yTrivia_Host_Dashboard::init();
}, 10 );
