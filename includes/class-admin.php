<?php
defined( 'ABSPATH' ) || exit;

class A11yTrivia_Admin {

    public static function init() {
        add_action( 'admin_menu',            array( __CLASS__, 'add_menus' ) );
        add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue_assets' ) );
    }

    // -------------------------------------------------------------------------
    // Menu registration
    // -------------------------------------------------------------------------

    public static function add_menus() {
        $parent = 'a11ytrivia-dashboard';
        add_menu_page( 'a11yTrivia', 'a11yTrivia', 'manage_options', $parent, array( __CLASS__, 'page_dashboard' ), 'dashicons-chart-bar', 30 );
        add_submenu_page( $parent, 'Dashboard', 'Dashboard', 'manage_options', 'a11ytrivia-dashboard', array( __CLASS__, 'page_dashboard' ) );
        add_submenu_page( $parent, 'Games',     'Games',     'manage_options', 'a11ytrivia-games',     array( __CLASS__, 'page_games' ) );
        // The question library screens come from SOC Hub, placed in this menu.
        foreach ( array( 'quizzes', 'questions', 'content', 'categories' ) as $page ) {
            SOC_Library_Admin::add_page( $parent, 'a11ytrivia', $page );
        }
        add_submenu_page( $parent, 'Setup Guide', 'Setup Guide', 'manage_options', 'a11ytrivia-setup-guide', array( 'A11yTrivia_Guide', 'page_setup_guide' ) );
        add_submenu_page( $parent, 'Shortcodes',  'Shortcodes',  'manage_options', 'a11ytrivia-shortcodes',  array( 'A11yTrivia_Guide', 'page_shortcodes' ) );
    }

    // -------------------------------------------------------------------------
    // Assets
    // -------------------------------------------------------------------------

    public static function enqueue_assets( $hook ) {
        $game_pages = array(
            'toplevel_page_a11ytrivia-dashboard',
            'a11ytrivia_page_a11ytrivia-games',
        );
        // Guide pages only need the small guide stylesheet and copy-button script
        if ( in_array( $hook, array( 'a11ytrivia_page_a11ytrivia-setup-guide', 'a11ytrivia_page_a11ytrivia-shortcodes' ), true ) ) {
            wp_enqueue_style(  'a11ytrivia-guide', A11YTRIVIA_URL . 'assets/css/guide.css', array(), A11YTRIVIA_VERSION );
            wp_enqueue_script( 'a11ytrivia-guide', A11YTRIVIA_URL . 'assets/js/guide.js',   array(), A11YTRIVIA_VERSION, true );
            return;
        }
        if ( ! in_array( $hook, $game_pages, true ) ) return;

        wp_enqueue_style(  'a11ytrivia-host', A11YTRIVIA_URL . 'assets/css/host.css', array(), A11YTRIVIA_VERSION );
        wp_enqueue_script( 'a11ytrivia-host', A11YTRIVIA_URL . 'assets/js/host.js',   array(), A11YTRIVIA_VERSION, true );

        wp_localize_script( 'a11ytrivia-host', 'TriviaHost', array(
            'api'          => rest_url( 'a11ytrivia/v1' ),
            'core_api'     => rest_url( 'soc/v1' ),
            'nonce'        => wp_create_nonce( 'wp_rest' ),
            'active_game'  => A11yTrivia_Game_State::active_game_id(),
            'current_page' => $hook,
            'ajaxurl'      => admin_url( 'admin-ajax.php' ),
        ) );
    }

    // -------------------------------------------------------------------------
    // Shared header helper
    // -------------------------------------------------------------------------

    private static function page_header( $title ) {
        $titles = array();
        foreach ( A11yTrivia_Game_State::active_game_ids() as $gid ) {
            $g = A11yTrivia_Game_Manager::get( $gid );
            if ( $g ) $titles[] = $g->title;
        }
        echo '<div class="wrap trivia-wrap">';
        echo '<h1>' . esc_html( $title ) . '</h1>';
        echo '<div id="trivia-notice" class="trivia-host-notice" role="status" aria-live="polite"></div>';
        if ( $titles ) {
            $label = count( $titles ) > 1 ? 'Running games: ' : 'Active game: ';
            echo '<div class="trivia-active-game-bar">' . esc_html( $label ) . '<strong>' . esc_html( implode( ', ', $titles ) ) . '</strong> &mdash; <span id="trivia-status-phase" class="trivia-phase-badge">Loading…</span></div>';
        }
    }

    private static function page_footer() {
        echo '</div>';
    }

    // =========================================================================
    // PAGE: Dashboard
    // =========================================================================

    public static function page_dashboard() {
        if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Access denied.' );
        self::page_header( 'a11yTrivia — Dashboard' );
        ?>
        <div class="trivia-host-cols">

            <!-- Left: Game control -->
            <div>
                <div class="trivia-host-panel" role="region" aria-labelledby="trivia-control-heading">
                    <div class="trivia-host-panel__header">
                        <h2 id="trivia-control-heading">Game control</h2>
                    </div>

                    <!-- Status bar -->
                    <div class="trivia-status-bar" style="margin:0;border:none;border-bottom:1px solid #f0f0f1;border-radius:0;">
                        <div class="trivia-status-bar__item">
                            <span class="trivia-status-bar__label">Phase:</span>
                            <span id="trivia-status-phase-bar" class="trivia-phase-badge trivia-phase-badge--lobby">Lobby</span>
                        </div>
                        <div class="trivia-status-bar__item">
                            <span class="trivia-status-bar__label">Progress:</span>
                            <span id="trivia-status-progress">—</span>
                        </div>
                        <div class="trivia-status-bar__item">
                            <span class="trivia-status-bar__label">Players:</span>
                            <span id="trivia-player-count" class="trivia-player-count-badge">0</span>
                        </div>
                    </div>

                    <div class="trivia-advance-wrap">
                        <button type="button" id="trivia-advance-btn"
                                class="trivia-host-btn trivia-host-btn--advance"
                                aria-describedby="trivia-advance-desc">
                            Select a game to begin
                        </button>
                        <p id="trivia-advance-desc" class="trivia-advance-desc">
                            Activate a game from the Games page first.
                        </p>
                    </div>
                </div>

                <!-- Player roster -->
                <div class="trivia-host-panel" style="margin-top:1.5rem;" role="region" aria-labelledby="trivia-roster-heading">
                    <div class="trivia-host-panel__header">
                        <h2 id="trivia-roster-heading">Players</h2>
                        <div style="display:flex;gap:.5rem;flex-wrap:wrap;">
                            <button type="button" id="trivia-deactivate-btn" class="button trivia-btn-warning">Deactivate game</button>
                            <button type="button" id="trivia-reset-btn" class="button trivia-btn-danger">Reset game</button>
                        </div>
                    </div>
                    <div class="trivia-host-panel__body">
                        <p class="description" style="margin-top:0;"><strong>Deactivate</strong> marks the game as draft and stops new players from joining — player data is kept. <strong>Reset</strong> also clears all players and answers.</p>
                        <div class="trivia-roster-wrap">
                            <table class="widefat striped" aria-label="Registered players">
                                <thead>
                                    <tr>
                                        <th>#</th><th>Name</th><th>Email</th>
                                        <th>Score</th><th>Answered</th>
                                    </tr>
                                </thead>
                                <tbody id="trivia-roster-body">
                                    <tr><td colspan="5" class="trivia-host-empty">No players yet.</td></tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Manual review panel (shown during manual_review phase) -->
                <div class="trivia-host-panel" id="trivia-manual-review-panel" style="display:none;margin-bottom:1.5rem;" role="region" aria-labelledby="trivia-review-heading">
                    <div class="trivia-host-panel__header">
                        <h2 id="trivia-review-heading">&#9998; Review answers</h2>
                        <span class="description">Mark each response correct or incorrect, then click Advance.</span>
                    </div>
                    <div class="trivia-host-panel__body" id="trivia-review-body" style="padding:0;">
                        <p class="trivia-host-empty">Loading responses&hellip;</p>
                    </div>
                </div>

            <!-- Right: Response tracker + quick links -->
            <div>
                <div class="trivia-host-panel" role="region" aria-labelledby="trivia-tracker-heading">
                    <div class="trivia-host-panel__header">
                        <h2 id="trivia-tracker-heading">Response tracker</h2>
                        <span class="description" id="trivia-tracker-reg">— registered</span>
                    </div>
                    <div class="trivia-host-panel__body" style="padding:0;">
                        <div id="trivia-tracker-list">
                            <p class="trivia-host-empty" style="padding:1rem;">No active game.</p>
                        </div>
                    </div>
                </div>

                <div class="trivia-host-panel" style="margin-top:1.5rem;">
                    <div class="trivia-host-panel__header"><h2>Quick links</h2></div>
                    <div class="trivia-host-panel__body">
                        <ul style="margin:0;list-style:disc;padding-left:1.25rem;line-height:2;">
                            <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=a11ytrivia-questions' ) ); ?>">Manage question bank</a></li>
                            <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=a11ytrivia-categories' ) ); ?>">Manage categories</a></li>
                            <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=a11ytrivia-quizzes' ) ); ?>">Build quizzes</a></li>
                            <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=a11ytrivia-content' ) ); ?>">Manage content pages</a></li>
                            <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=a11ytrivia-games' ) ); ?>">Set up &amp; activate a game</a></li>
                        </ul>
                    </div>
                </div>
            </div>

        </div>
        <?php
        self::page_footer();
    }









    // =========================================================================
    // PAGE: Games
    // =========================================================================

    public static function page_games() {
        if ( ! current_user_can( 'manage_options' ) ) wp_die( 'Access denied.' );
        self::page_header( 'Games' );
        ?>
        <div class="trivia-host-cols">

            <!-- Left: Game list -->
            <div>
                <div class="trivia-host-panel">
                    <div class="trivia-host-panel__header"><h2>Saved games</h2></div>
                    <div class="trivia-host-panel__body">
                        <div id="trivia-game-list"><p class="trivia-host-empty">Loading…</p></div>
                    </div>
                </div>

                <!-- Game sequence builder -->
                <div class="trivia-host-panel" id="trivia-game-builder-panel" style="margin-top:1.5rem;display:none;">
                    <div class="trivia-host-panel__header">
                        <h2>Sequence: <span id="trivia-game-builder-name">—</span></h2>
                    </div>
                    <div class="trivia-host-panel__body">
                        <p class="description">
                            Drag rows to reorder, use &#8593;&#8595; arrows, or type a position number and click <strong>Save order</strong>.
                            Questions, content pages, and leaderboards can all be placed anywhere.
                        </p>
                        <div id="trivia-game-sequence"><p class="trivia-host-empty">No items yet.</p></div>

                        <div style="margin-top:1rem;display:flex;gap:.75rem;flex-wrap:wrap;align-items:center;">
                            <button type="button" id="trivia-seq-save-btn" class="button button-primary">Save order</button>
                            <span class="description">Drag, click arrows, or edit numbers, then save.</span>
                        </div>

                        <!-- Load quiz shortcut -->
                        <div style="margin-top:1.25rem;padding-top:1rem;border-top:1px solid #f0f0f1;">
                            <strong style="font-size:.875rem;">Load a quiz:</strong>
                            <div style="display:flex;gap:.75rem;margin-top:.5rem;flex-wrap:wrap;align-items:center;">
                                <select id="trivia-load-quiz-select" style="flex:1;">
                                    <option value="">— choose quiz —</option>
                                </select>
                                <button type="button" id="trivia-load-quiz-btn" class="button">Load (replace)</button>
                                <button type="button" id="trivia-load-quiz-append-btn" class="button">Append</button>
                            </div>
                        </div>

                        <!-- Add content page -->
                        <div style="margin-top:1rem;padding-top:1rem;border-top:1px solid #f0f0f1;">
                            <strong style="font-size:.875rem;">Add a content page:</strong>
                            <div style="display:flex;gap:.75rem;margin-top:.5rem;flex-wrap:wrap;align-items:center;">
                                <select id="trivia-add-content-select" style="flex:1;">
                                    <option value="">— choose page —</option>
                                </select>
                                <button type="button" id="trivia-add-content-btn" class="button">Add to sequence</button>
                            </div>
                        </div>

                        <!-- Add leaderboard -->
                        <div style="margin-top:1rem;padding-top:1rem;border-top:1px solid #f0f0f1;">
                            <strong style="font-size:.875rem;">Add a leaderboard:</strong>
                            <p class="description" style="margin:.25rem 0 .5rem;">Shows current standings at that point. Place after a round, at the halfway mark, etc.</p>
                            <button type="button" id="trivia-add-leaderboard-btn" class="button">&#9776; Add leaderboard to sequence</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Right: Create game form -->
            <div>
                <div class="trivia-host-panel">
                    <div class="trivia-host-panel__header">
                        <h2 id="trivia-game-form-title">New game</h2>
                    </div>
                    <div class="trivia-host-panel__body">
                        <form id="trivia-game-form" novalidate>
                            <input type="hidden" id="trivia-game-id" value="">
                            <div class="trivia-host-field">
                                <label for="trivia-game-title">Game title <span aria-hidden="true">*</span></label>
                                <input type="text" id="trivia-game-title" class="large-text" required>
                            </div>
                            <div class="trivia-form-actions">
                                <button type="submit" id="trivia-game-save-btn" class="button button-primary">Save game</button>
                                <button type="button" id="trivia-game-cancel-btn" class="button" style="display:none">Cancel</button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>

        </div>
        <?php
        self::page_footer();
    }


}
