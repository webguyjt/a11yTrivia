<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Preview
 *
 * Handles two modes triggered by URL query params on any page with [a11ytrivia_game]:
 *   ?a11ytrivia_preview=GAME_ID   — host-only item-by-item preview
 *   ?a11ytrivia_simulate=GAME_ID  — browser-driven simulation with fake players
 *
 * Both require the user to be logged in as admin (checked client-side via
 * a nonce passed in wp_localize_script, and server-side on the REST endpoint).
 */
class A11yTrivia_Preview {

    public static function init() {
        add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
        add_action( 'wp_enqueue_scripts', array( __CLASS__, 'maybe_enqueue' ) );
        add_action( 'wp_ajax_trivia_sim_cleanup', array( __CLASS__, 'ajax_sim_cleanup' ) );
        // Dedicated admin pages for preview and simulation (no shortcode needed)
        add_action( 'admin_menu', array( __CLASS__, 'register_admin_pages' ) );
    }

    public static function register_admin_pages() {
        // Hidden pages — not shown in menu but accessible by URL
        add_submenu_page(
            null, // no parent = hidden from menu
            'Game Preview',
            'Game Preview',
            'manage_options',
            'a11ytrivia-preview-tab',
            array( __CLASS__, 'render_preview_page' )
        );
        add_submenu_page(
            null,
            'Game Simulation',
            'Game Simulation',
            'manage_options',
            'trivia-simulate-tab',
            array( __CLASS__, 'render_simulate_page' )
        );
    }

    public static function render_preview_page() {
        $game_id = absint( $_GET['game_id'] ?? 0 );
        if ( ! $game_id || ! current_user_can( 'manage_options' ) ) wp_die( 'Access denied.' );
        self::render_tab_page( $game_id, 'preview' );
    }

    public static function render_simulate_page() {
        $game_id = absint( $_GET['game_id'] ?? 0 );
        if ( ! $game_id || ! current_user_can( 'manage_options' ) ) wp_die( 'Access denied.' );
        self::render_tab_page( $game_id, 'simulate' );
    }

    private static function render_tab_page( $game_id, $mode ) {
        $params = array(
            'players'  => absint( $_GET['players']  ?? 5 ),
            'speed'    => absint( $_GET['speed']    ?? 10 ),
            'accuracy' => absint( $_GET['accuracy'] ?? 70 ),
        );
        // Output a minimal HTML page — bypass the normal WP admin chrome
        // so we get a clean player-style view
        ?><!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo('charset'); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?php echo $mode === 'preview' ? 'Preview' : 'Simulation'; ?> — a11yTrivia</title>
<?php
        wp_enqueue_style( 'trivia-player',  A11YTRIVIA_URL . 'assets/css/player.css',  array(), A11YTRIVIA_VERSION );
        wp_enqueue_style( 'trivia-preview', A11YTRIVIA_URL . 'assets/css/preview.css', array( 'trivia-player' ), A11YTRIVIA_VERSION );
        wp_enqueue_script( 'trivia-preview', A11YTRIVIA_URL . 'assets/js/preview.js', array(), A11YTRIVIA_VERSION, false );
        wp_localize_script( 'trivia-preview', 'TriviaPreview', array(
            'api'     => rest_url( 'a11ytrivia/v1' ),
            'nonce'   => wp_create_nonce( 'wp_rest' ),
            'game_id' => $game_id,
            'mode'    => $mode,
            'ajaxurl' => admin_url( 'admin-ajax.php' ),
            'params'  => $params,
        ) );
        wp_print_styles();
        wp_print_head_scripts();
?>
<style>
    body { margin: 0; padding: 0; background: #f8fafc; }
    #trivia-app { max-width: 640px; margin: 1.5rem auto; padding: 1rem; }
</style>
</head>
<body>
<div id="trivia-app" role="main" aria-label="Trivia <?php echo esc_attr($mode); ?>">
    <noscript><p>JavaScript is required.</p></noscript>
</div>
<?php wp_print_footer_scripts(); ?>
</body>
</html><?php
        exit; // Prevent WP from appending anything
    }

    // -------------------------------------------------------------------------
    // Enqueue preview/sim assets when query param is present
    // -------------------------------------------------------------------------

    public static function maybe_enqueue() {
        $game_id = 0;
        $mode    = '';

        if ( ! empty( $_GET['a11ytrivia_preview'] ) ) {
            $game_id = absint( $_GET['a11ytrivia_preview'] );
            $mode    = 'preview';
        } elseif ( ! empty( $_GET['a11ytrivia_simulate'] ) ) {
            $game_id = absint( $_GET['a11ytrivia_simulate'] );
            $mode    = 'simulate';
        }

        if ( ! $game_id || ! $mode ) return;
        if ( ! current_user_can( 'manage_options' ) ) return;

        // Enqueue player CSS + preview JS
        A11yTrivia_Frontend::enqueue();
        wp_enqueue_style(
            'trivia-preview',
            A11YTRIVIA_URL . 'assets/css/preview.css',
            array( 'trivia-player' ),
            A11YTRIVIA_VERSION
        );
        wp_enqueue_script(
            'trivia-preview',
            A11YTRIVIA_URL . 'assets/js/preview.js',
            array(),
            A11YTRIVIA_VERSION,
            true
        );
        wp_localize_script( 'trivia-preview', 'TriviaPreview', array(
            'api'     => rest_url( 'a11ytrivia/v1' ),
            'nonce'   => wp_create_nonce( 'wp_rest' ),
            'game_id' => $game_id,
            'mode'    => $mode,
            'ajaxurl' => admin_url( 'admin-ajax.php' ),
            'params'  => array(
                'players'  => absint( $_GET['players']  ?? 5 ),
                'speed'    => absint( $_GET['speed']    ?? 10 ),
                'accuracy' => absint( $_GET['accuracy'] ?? 70 ),
            ),
        ) );
    }

    // -------------------------------------------------------------------------
    // REST routes
    // -------------------------------------------------------------------------

    public static function register_routes() {
        $ns = 'a11ytrivia/v1';

        // Get full preview sequence for a game
        register_rest_route( $ns, '/host/preview/(?P<id>\d+)', array(
            'methods'             => 'GET',
            'callback'            => array( __CLASS__, 'rest_preview_sequence' ),
            'permission_callback' => array( __CLASS__, 'preview_permission' ),
        ) );

        // Create a simulation game (clone of real game)
        register_rest_route( $ns, '/host/simulate/create', array(
            'methods'             => 'POST',
            'callback'            => array( __CLASS__, 'rest_sim_create' ),
            'permission_callback' => array( __CLASS__, 'preview_permission' ),
        ) );

        // Destroy a simulation game
        register_rest_route( $ns, '/host/simulate/(?P<id>\d+)/destroy', array(
            'methods'             => 'POST',
            'callback'            => array( __CLASS__, 'rest_sim_destroy' ),
            'permission_callback' => array( __CLASS__, 'preview_permission' ),
        ) );

        // Simulation game-specific endpoints (target any game by ID, not just active)
        register_rest_route( $ns, '/sim/(?P<id>\d+)/state',    array( 'methods' => 'GET',  'callback' => array( __CLASS__, 'sim_state' ),    'permission_callback' => array( __CLASS__, 'preview_permission' ) ) );
        register_rest_route( $ns, '/sim/(?P<id>\d+)/advance',  array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'sim_advance' ),  'permission_callback' => array( __CLASS__, 'preview_permission' ) ) );
        register_rest_route( $ns, '/sim/(?P<id>\d+)/answer',   array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'sim_answer' ),   'permission_callback' => array( __CLASS__, 'preview_permission' ) ) );
        register_rest_route( $ns, '/sim/(?P<id>\d+)/register', array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'sim_register' ), 'permission_callback' => array( __CLASS__, 'preview_permission' ) ) );
    }

    public static function preview_permission( WP_REST_Request $req ) {
        if ( ! current_user_can( 'manage_options' ) ) {
            return new WP_Error( 'forbidden', 'Admin access required.', array( 'status' => 403 ) );
        }
        $nonce = $req->get_header( 'X-WP-Nonce' ) ?: $req->get_param( '_wpnonce' );
        if ( ! $nonce || ! wp_verify_nonce( $nonce, 'wp_rest' ) ) {
            return new WP_Error( 'invalid_nonce', 'Security check failed.', array( 'status' => 403 ) );
        }
        return true;
    }

    // -------------------------------------------------------------------------
    // Preview sequence endpoint
    // Returns all items in a game, hydrated for display
    // -------------------------------------------------------------------------

    public static function rest_preview_sequence( WP_REST_Request $req ) {
        global $wpdb;
        $game_id = absint( $req->get_param( 'id' ) );

        $game = A11yTrivia_Game_Manager::get( $game_id );
        if ( ! $game ) {
            return new WP_Error( 'not_found', 'Game not found.', array( 'status' => 404 ) );
        }

        $raw_items = $wpdb->get_results( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_game_items
             WHERE game_id = %d ORDER BY position ASC",
            $game_id
        ) );

        $items = array();
        foreach ( $raw_items as $item ) {
            $built = array(
                'position'  => (int) $item->position,
                'item_type' => $item->item_type,
                'item_id'   => (int) $item->item_id,
            );

            if ( $item->item_type === 'question' ) {
                $q = $wpdb->get_row( $wpdb->prepare(
                    "SELECT q.*, c.name as category_name
                     FROM {$wpdb->prefix}soc_question_bank q
                     LEFT JOIN {$wpdb->prefix}soc_categories c ON c.id = q.category_id
                     WHERE q.id = %d",
                    $item->item_id
                ) );
                if ( $q ) {
                    $built['question'] = array(
                        'id'              => (int) $q->id,
                        'question_text'   => $q->question_text,
                        'option_a'        => $q->option_a,
                        'option_b'        => $q->option_b,
                        'option_c'        => $q->option_c,
                        'option_d'        => $q->option_d,
                        'correct_option'  => $q->correct_option,
                        'points'          => (int) $q->points,
                        'timer_seconds'   => (int) $q->timer_seconds,
                        'difficulty'      => $q->difficulty,
                        'category_name'   => $q->category_name,
                        'has_explanation' => (int) $q->has_explanation,
                        'explanation'     => $q->explanation,
                        'tags'            => $q->tags,
                    );
                }
            } elseif ( $item->item_type === 'content' ) {
                $c = $wpdb->get_row( $wpdb->prepare(
                    "SELECT id, title, body FROM {$wpdb->prefix}soc_content_pages WHERE id = %d",
                    $item->item_id
                ) );
                if ( $c ) $built['content'] = (array) $c;
            } elseif ( $item->item_type === 'leaderboard' ) {
                $built['leaderboard_placeholder'] = true;
            }

            $items[] = $built;
        }

        return rest_ensure_response( array(
            'game'  => array( 'id' => $game->id, 'title' => $game->title ),
            'items' => $items,
        ) );
    }

    // -------------------------------------------------------------------------
    // Simulation: create a shadow game clone
    // -------------------------------------------------------------------------

    public static function rest_sim_create( WP_REST_Request $req ) {
        global $wpdb;
        $source_id = absint( $req->get_param( 'game_id' ) );

        $source = A11yTrivia_Game_Manager::get( $source_id );
        if ( ! $source ) {
            return new WP_Error( 'not_found', 'Source game not found.', array( 'status' => 404 ) );
        }

        // Create shadow game
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_games', array(
            'title'  => '[SIM] ' . $source->title . ' — ' . date( 'H:i:s' ),
            'status' => 'active',
        ) );
        $sim_id = $wpdb->insert_id;
        if ( ! $sim_id ) {
            return new WP_Error( 'db_error', 'Could not create simulation game.', array( 'status' => 500 ) );
        }

        // Copy game items
        $items = $wpdb->get_results( $wpdb->prepare(
            "SELECT item_type, item_id, position
             FROM {$wpdb->prefix}a11ytrivia_game_items WHERE game_id = %d ORDER BY position ASC",
            $source_id
        ) );
        foreach ( $items as $item ) {
            $wpdb->insert( $wpdb->prefix . 'a11ytrivia_game_items', array(
                'game_id'  => $sim_id,
                'item_type'=> $item->item_type,
                'item_id'  => $item->item_id,
                'position' => $item->position,
            ) );
        }

        // Create initial game state
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_game_state', array(
            'game_id'               => $sim_id,
            'phase'                 => 'lobby',
            'current_item_position' => 0,
            'current_item_type'     => '',
            'current_item_id'       => null,
            'released_at'           => null,
        ) );

        return rest_ensure_response( array(
            'sim_game_id' => $sim_id,
            'item_count'  => count( $items ),
        ) );
    }

    // -------------------------------------------------------------------------
    // Simulation: destroy shadow game and all its data
    // -------------------------------------------------------------------------

    public static function rest_sim_destroy( WP_REST_Request $req ) {
        global $wpdb;
        $sim_id = absint( $req->get_param( 'id' ) );

        // Safety: only allow destroying [SIM] games
        $title = $wpdb->get_var( $wpdb->prepare(
            "SELECT title FROM {$wpdb->prefix}a11ytrivia_games WHERE id = %d", $sim_id
        ) );
        if ( ! $title || strpos( $title, '[SIM]' ) !== 0 ) {
            return new WP_Error( 'forbidden', 'Can only destroy simulation games.', array( 'status' => 403 ) );
        }

        A11yTrivia_Game_Manager::delete_game( $sim_id );

        A11yTrivia_Game_State::bust_cache( $sim_id );

        return rest_ensure_response( array( 'status' => 'destroyed', 'sim_game_id' => $sim_id ) );
    }

    // -------------------------------------------------------------------------
    // AJAX cleanup (called on tab close via sendBeacon)
    // -------------------------------------------------------------------------

    public static function ajax_sim_cleanup() {
        if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Forbidden', 403 );
        $sim_id = absint( $_POST['sim_game_id'] ?? 0 );
        if ( ! $sim_id ) wp_die( 'Missing sim_game_id', 400 );

        global $wpdb;
        $title = $wpdb->get_var( $wpdb->prepare(
            "SELECT title FROM {$wpdb->prefix}a11ytrivia_games WHERE id = %d", $sim_id
        ) );
        if ( $title && strpos( $title, '[SIM]' ) === 0 ) {
            A11yTrivia_Game_Manager::delete_game( $sim_id );
            A11yTrivia_Game_State::bust_cache( $sim_id );
        }
        wp_die( 'ok' );
    }
    // =========================================================================
    // Simulation game-specific handlers
    // =========================================================================

    public static function sim_state( WP_REST_Request $req ) {
        $game_id = absint( $req->get_param( 'id' ) );
        $state   = A11yTrivia_Game_State::get_for_player( null, $game_id );
        return new WP_REST_Response( $state, 200, array( 'Cache-Control' => 'no-store, no-cache' ) );
    }

    public static function sim_advance( WP_REST_Request $req ) {
        $game_id = absint( $req->get_param( 'id' ) );
        $result  = A11yTrivia_Game_State::advance( $game_id );
        return new WP_REST_Response( $result, $result['success'] ? 200 : 400 );
    }

    public static function sim_answer( WP_REST_Request $req ) {
        global $wpdb;
        $game_id   = absint( $req->get_param( 'id' ) );
        $player_id = absint( $req->get_param( 'player_id' ) );
        $choice    = strtolower( sanitize_text_field( $req->get_param( 'choice' ) ?? '' ) );

        if ( ! in_array( $choice, array( 'a', 'b', 'c', 'd' ), true ) ) {
            return new WP_Error( 'invalid_choice', 'Invalid choice.', array( 'status' => 400 ) );
        }
        $state = A11yTrivia_Game_State::get( $game_id );
        if ( ! $state || ! in_array( $state->phase, array( 'question', 'tiebreaker' ), true ) ) {
            return new WP_Error( 'wrong_phase', 'No question active.', array( 'status' => 409 ) );
        }
        $already = $wpdb->get_var( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_answers WHERE player_id = %d AND question_id = %d",
            $player_id, $state->current_item_id
        ) );
        if ( $already ) return rest_ensure_response( array( 'status' => 'already_answered' ) );

        $q          = $wpdb->get_row( $wpdb->prepare(
            "SELECT correct_option, points FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
            $state->current_item_id
        ) );
        $is_correct = ( $q && $choice === $q->correct_option ) ? 1 : 0;
        $pts        = $is_correct ? (int) $q->points : 0;

        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_answers', array(
            'player_id'      => $player_id,
            'game_id'        => $game_id,
            'question_id'    => $state->current_item_id,
            'choice'         => $choice,
            'is_correct'     => $is_correct,
            'points_awarded' => $pts,
        ) );
        if ( $pts > 0 ) {
            $wpdb->query( $wpdb->prepare(
                "UPDATE {$wpdb->prefix}a11ytrivia_players SET score = score + %d WHERE id = %d",
                $pts, $player_id
            ) );
        }
        return rest_ensure_response( array( 'status' => 'recorded', 'is_correct' => (bool) $is_correct ) );
    }

    public static function sim_register( WP_REST_Request $req ) {
        global $wpdb;
        $game_id = absint( $req->get_param( 'id' ) );
        $name    = sanitize_text_field( $req->get_param( 'name' ) ?? '' );
        $email   = sanitize_email( $req->get_param( 'email' ) ?? '' );

        $token = wp_generate_password( 32, false );
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_players', array(
            'game_id'      => $game_id,
            'name'         => $name,
            'email'        => $email,
            'cookie_token' => $token,
            'score'        => 0,
        ) );
        $player_id = $wpdb->insert_id;
        if ( ! $player_id ) {
            return new WP_Error( 'db_error', 'Could not register sim player.', array( 'status' => 500 ) );
        }
        return rest_ensure_response( array( 'player_id' => $player_id, 'cookie' => $token ) );
    }

}