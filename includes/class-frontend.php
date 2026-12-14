<?php
defined( 'ABSPATH' ) || exit;

class A11yTrivia_Frontend {

    public static function init() {
        add_shortcode( 'a11ytrivia_game',      array( __CLASS__, 'shortcode' ) );
        add_action(    'wp_enqueue_scripts', array( __CLASS__, 'maybe_enqueue' ) );
    }

    public static function maybe_enqueue() {
        global $post;
        if ( is_a( $post, 'WP_Post' ) && has_shortcode( $post->post_content, 'a11ytrivia_game' ) ) {
            self::enqueue();
        }
    }

    public static function enqueue() {
        wp_enqueue_style(  'trivia-player', A11YTRIVIA_URL . 'assets/css/player.css', array(), A11YTRIVIA_VERSION );
        wp_enqueue_script( 'trivia-player', A11YTRIVIA_URL . 'assets/js/player.js',   array(), A11YTRIVIA_VERSION, true );
        wp_localize_script( 'trivia-player', 'TriviaPlayer', array(
            'api' => rest_url( 'a11ytrivia/v1' ),
        ) );
    }

    public static function shortcode( $atts ) {
        $atts    = shortcode_atts( array( 'id' => 0 ), $atts, 'a11ytrivia_game' );
        $game_id = absint( $atts['id'] );
        self::enqueue();
        return '<div id="trivia-app" role="main" aria-label="Trivia game"' .
               ' data-api="' . esc_url( rest_url( 'a11ytrivia/v1' ) ) . '"' .
               ' data-game-id="' . $game_id . '">' .
               '<noscript><p>JavaScript is required to play. Please enable it in your browser settings.</p></noscript>' .
               '</div>';
    }

}
