<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Host_Dashboard
 *
 * Registers yoursite.com/trivia-host as a clean frontend host control room.
 * Admin login required. No wp-admin chrome.
 */
class A11yTrivia_Host_Dashboard {

    const SLUG = 'trivia-host';

    public static function init() {
        add_action( 'init',              array( __CLASS__, 'register_rewrite' ) );
        add_filter( 'query_vars',        array( __CLASS__, 'add_query_var' ) );
        add_action( 'template_redirect', array( __CLASS__, 'intercept' ) );
    }

    public static function register_rewrite() {
        add_rewrite_rule(
            '^' . self::SLUG . '/?$',
            'index.php?a11ytrivia_host_dashboard=1',
            'top'
        );
    }

    public static function add_query_var( $vars ) {
        $vars[] = 'a11ytrivia_host_dashboard';
        return $vars;
    }

    public static function intercept() {
        if ( ! get_query_var( 'a11ytrivia_host_dashboard' ) ) return;

        if ( ! is_user_logged_in() ) {
            wp_redirect( wp_login_url( home_url( '/' . self::SLUG ) ) );
            exit;
        }
        if ( ! current_user_can( 'manage_options' ) ) {
            wp_die( 'You do not have permission to access the host dashboard.', 403 );
        }

        self::render();
        exit;
    }

    public static function render() {
        $user       = wp_get_current_user();
        $logout_url = wp_logout_url( home_url( '/' . self::SLUG ) );
        $admin_url  = admin_url();
?><!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo('charset'); ?>">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Host Dashboard — a11yTrivia</title>
<?php
        wp_enqueue_style(
            'trivia-host-dashboard',
            A11YTRIVIA_URL . 'assets/css/host-dashboard.css',
            array(), A11YTRIVIA_VERSION
        );
        wp_enqueue_script(
            'trivia-host-dashboard',
            A11YTRIVIA_URL . 'assets/js/host-dashboard.js',
            array(), A11YTRIVIA_VERSION, false
        );
        wp_localize_script( 'trivia-host-dashboard', 'TriviaHostDash', array(
            'api'        => rest_url( 'a11ytrivia/v1' ),
            'nonce'      => wp_create_nonce( 'wp_rest' ),
            'admin_url'  => $admin_url,
            'logout_url' => $logout_url,
            'user_name'  => esc_html( $user->display_name ),
            'user_initial'=> esc_html( strtoupper( mb_substr( $user->display_name, 0, 1 ) ) ),
        ) );
        wp_print_styles();
        wp_print_head_scripts();
?>
</head>
<body class="thd-body" id="thd-root">

<header class="thd-topbar" role="banner">
    <div class="thd-topbar__brand">
        <span class="thd-logo">SOS</span>
        <span class="thd-logo-sub">Trivia Host</span>
    </div>
    <div class="thd-topbar__center">
        <div class="thd-active-game-info" id="thd-active-info" style="display:none;">
            <span class="thd-active-dot" aria-hidden="true"></span>
            <span id="thd-active-game-name">—</span>
        </div>
        <span class="thd-no-game-label" id="thd-no-game-label">No active game</span>
    </div>
    <div class="thd-topbar__right">
        <div class="thd-user">
            <span class="thd-user__avatar" aria-hidden="true" id="thd-user-initial"></span>
            <span id="thd-user-name"></span>
        </div>
        <a href="<?php echo esc_url( $admin_url ); ?>" class="thd-topbar-btn" target="_blank" rel="noopener">
            WP Admin ↗
        </a>
        <a href="<?php echo esc_url( $logout_url ); ?>" class="thd-topbar-btn">
            Sign out
        </a>
    </div>
</header>

<main class="thd-grid" role="main">

    <!-- GAMES -->
    <section class="thd-panel" id="thd-panel-games" aria-labelledby="thd-games-heading">
        <div class="thd-panel__header">
            <h2 class="thd-panel__title" id="thd-games-heading">
                <span aria-hidden="true">🎮</span> Games
            </h2>
            <button type="button" class="thd-icon-btn" id="thd-games-refresh" title="Refresh">↺</button>
        </div>
        <div class="thd-panel__body" id="thd-games-body">
            <div class="thd-waiting"><div class="thd-spinner"></div><p>Loading…</p></div>
        </div>
    </section>

    <!-- LIVE CONTROL -->
    <section class="thd-panel thd-panel--control" id="thd-panel-control" aria-labelledby="thd-control-heading">
        <div class="thd-panel__header">
            <h2 class="thd-panel__title" id="thd-control-heading">
                <span aria-hidden="true">⚡</span> Live Control
            </h2>
            <span class="thd-phase-pill" id="thd-phase-pill">—</span>
        </div>
        <div class="thd-panel__body" id="thd-control-body">
            <div class="thd-waiting" id="thd-control-waiting">
                <div class="thd-waiting__icon" aria-hidden="true">🎯</div>
                <p class="thd-waiting__title">No game active</p>
                <p class="thd-waiting__sub">Activate a game from the Games panel to begin</p>
            </div>
        </div>
    </section>

    <!-- ROSTER -->
    <section class="thd-panel" id="thd-panel-roster" aria-labelledby="thd-roster-heading">
        <div class="thd-panel__header">
            <h2 class="thd-panel__title" id="thd-roster-heading">
                <span aria-hidden="true">👥</span> Players
            </h2>
            <span class="thd-count-pill" id="thd-roster-count">0</span>
        </div>
        <div class="thd-panel__body thd-panel__body--scroll" id="thd-roster-body">
            <div class="thd-waiting" id="thd-roster-waiting">
                <p class="thd-waiting__title">No active game</p>
                <p class="thd-waiting__sub">Players appear here once a game is activated</p>
            </div>
        </div>
    </section>

    <!-- LEADERBOARD -->
    <section class="thd-panel" id="thd-panel-lb" aria-labelledby="thd-lb-heading">
        <div class="thd-panel__header">
            <h2 class="thd-panel__title" id="thd-lb-heading">
                <span aria-hidden="true">🏆</span> Leaderboard
            </h2>
            <span class="thd-count-pill" id="thd-lb-count">0</span>
        </div>
        <div class="thd-panel__body thd-panel__body--scroll" id="thd-lb-body">
            <div class="thd-waiting" id="thd-lb-waiting">
                <p class="thd-waiting__title">No scores yet</p>
                <p class="thd-waiting__sub">Leaderboard updates as questions are answered</p>
            </div>
        </div>
    </section>

</main>

<div id="thd-toast" class="thd-toast" role="alert" aria-live="polite" aria-atomic="true"></div>

<?php wp_print_footer_scripts(); ?>
</body>
</html><?php
    }

    public static function flush() {
        self::register_rewrite();
        flush_rewrite_rules();
    }
}
