<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Spectator
 *
 * Renders a public read-only live view of the active game via [a11ytrivia_spectator].
 * No login required. No registration. Auto-follows game state.
 * Uses the same player CSS with a spectator overlay for stats.
 */
class A11yTrivia_Spectator {

    public static function init() {
        add_shortcode( 'a11ytrivia_spectator', array( __CLASS__, 'shortcode' ) );
        add_action( 'wp_enqueue_scripts', array( __CLASS__, 'maybe_enqueue' ) );
    }

    public static function maybe_enqueue() {
        global $post;
        if ( is_a( $post, 'WP_Post' ) && has_shortcode( $post->post_content, 'a11ytrivia_spectator' ) ) {
            self::enqueue();
        }
    }

    public static function enqueue() {
        wp_enqueue_style(
            'trivia-player',
            A11YTRIVIA_URL . 'assets/css/player.css',
            array(),
            A11YTRIVIA_VERSION
        );
        wp_enqueue_style(
            'trivia-spectator',
            A11YTRIVIA_URL . 'assets/css/spectator.css',
            array( 'trivia-player' ),
            A11YTRIVIA_VERSION
        );
        wp_enqueue_script(
            'trivia-spectator',
            A11YTRIVIA_URL . 'assets/js/spectator.js',
            array(),
            A11YTRIVIA_VERSION,
            true
        );
        wp_localize_script( 'trivia-spectator', 'TriviaSpectator', array(
            'api'   => rest_url( 'a11ytrivia/v1' ),
            'nonce' => wp_create_nonce( 'wp_rest' ),
        ) );
    }

    public static function shortcode( $atts ) {
        $atts    = shortcode_atts( array( 'id' => 0 ), $atts, 'a11ytrivia_spectator' );
        $game_id = absint( $atts['id'] );
        self::enqueue();
        return
            '<div class="trivia-spectator-wrap" data-game-id="' . $game_id . '" role="region" aria-label="Live trivia spectator view">' .
                '<div class="trivia-spectator-stats" id="trivia-spec-stats" aria-live="polite">' .
                    '<div class="trivia-spec-stat" id="trivia-spec-registered">' .
                        '<span class="trivia-spec-stat__num" id="trivia-spec-reg-num">—</span>' .
                        '<span class="trivia-spec-stat__label">Players</span>' .
                    '</div>' .
                    '<div class="trivia-spec-stat trivia-spec-stat--progress" id="trivia-spec-answered-wrap" style="display:none;">' .
                        '<span class="trivia-spec-stat__num" id="trivia-spec-ans-num">—</span>' .
                        '<span class="trivia-spec-stat__label">Answered</span>' .
                        '<div class="trivia-spec-progress-bar-wrap" role="progressbar" aria-valuemin="0" aria-valuemax="100" id="trivia-spec-progress-bar-wrap">' .
                            '<div class="trivia-spec-progress-bar" id="trivia-spec-progress-bar"></div>' .
                        '</div>' .
                    '</div>' .
                    '<div class="trivia-spec-stat" id="trivia-spec-phase-wrap">' .
                        '<span class="trivia-spec-phase-badge" id="trivia-spec-phase-badge"></span>' .
                    '</div>' .
                '</div>' .
                '<div id="trivia-app" class="trivia-spectator-app" role="main" aria-label="Live game view">' .
                    '<noscript><p>JavaScript is required to view the live game.</p></noscript>' .
                '</div>' .
            '</div>';
    }
}
