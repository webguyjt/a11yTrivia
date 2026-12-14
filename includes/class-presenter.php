<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Presenter
 *
 * Delivers a full-screen presenter/confidence-monitor view of the live game.
 * Accessible via admin.php?page=a11ytrivia-presenter&game_id=X (admin login required).
 * Polls /game-state every 2s and auto-advances with the game.
 */
class A11yTrivia_Presenter {

    public static function init() {
        add_action( 'admin_menu', array( __CLASS__, 'register_page' ) );
    }

    public static function register_page() {
        add_submenu_page(
            null,                      // hidden — no parent
            'a11yTrivia Presenter',
            'a11yTrivia Presenter',
            'manage_options',
            'a11ytrivia-presenter',
            array( __CLASS__, 'render' )
        );
    }

    public static function render() {
        if ( ! current_user_can( 'manage_options' ) ) {
            wp_die( 'Admin access required.' );
        }

        $game_id = absint( $_GET['game_id'] ?? A11yTrivia_Game_State::active_game_id() );

        // Suppress WP admin chrome completely
        ?><!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo( 'charset' ); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Presenter — a11yTrivia</title>
<?php
        wp_enqueue_style(
            'a11ytrivia-presenter',
            A11YTRIVIA_URL . 'assets/css/presenter.css',
            array(),
            A11YTRIVIA_VERSION
        );
        wp_enqueue_script(
            'a11ytrivia-presenter',
            A11YTRIVIA_URL . 'assets/js/presenter.js',
            array(),
            A11YTRIVIA_VERSION,
            false
        );
        wp_localize_script( 'a11ytrivia-presenter', 'TriviaPresenter', array(
            'api'     => rest_url( 'a11ytrivia/v1' ),
            'nonce'   => wp_create_nonce( 'wp_rest' ),
            'game_id' => $game_id,
        ) );
        wp_print_styles();
        wp_print_head_scripts();
?>
</head>
<body class="trivia-presenter-body theme-dark" id="trivia-presenter-root">

    <!-- Toolbar: always visible, auto-hides after 3s of no mouse movement -->
    <div id="presenter-toolbar" class="presenter-toolbar">
        <div class="presenter-toolbar__left">
            <span class="presenter-logo">a11yTrivia</span>
            <span id="presenter-game-title" class="presenter-game-title"></span>
        </div>
        <div class="presenter-toolbar__right">
            <button type="button" id="presenter-theme-btn" class="presenter-btn" title="Toggle theme">
                &#9680; Theme
            </button>
            <button type="button" id="presenter-fullscreen-btn" class="presenter-btn" title="Toggle fullscreen">
                &#9974; Fullscreen
            </button>
            <span id="presenter-phase-badge" class="presenter-phase-badge"></span>
        </div>
    </div>

    <!-- Stats bar: player count + answered progress -->
    <div id="presenter-stats" class="presenter-stats">
        <div class="presenter-stats__item">
            <span class="presenter-stats__label">Players</span>
            <span id="presenter-player-count" class="presenter-stats__value">—</span>
        </div>
        <div class="presenter-stats__item presenter-stats__item--progress" id="presenter-progress-wrap" style="display:none;">
            <span class="presenter-stats__label">Answered</span>
            <div class="presenter-stats__bar-wrap">
                <div class="presenter-stats__bar" id="presenter-answered-bar"></div>
            </div>
            <span id="presenter-answered-text" class="presenter-stats__value">0 / 0</span>
        </div>
        <div class="presenter-stats__item" id="presenter-item-counter" style="display:none;">
            <span class="presenter-stats__label">Item</span>
            <span id="presenter-item-pos" class="presenter-stats__value">—</span>
        </div>
    </div>

    <!-- Main stage -->
    <div id="presenter-stage" class="presenter-stage">
        <div id="presenter-content" class="presenter-content">
            <div class="presenter-waiting">
                <div class="presenter-spinner"></div>
                <p>Waiting for game to start…</p>
            </div>
        </div>
    </div>

<?php wp_print_footer_scripts(); ?>
</body>
</html><?php
        exit;
    }
}
