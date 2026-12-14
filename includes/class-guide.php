<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Guide
 *
 * Admin pages: Setup Guide (step-by-step walkthrough) and Shortcodes reference.
 * Static content only. Markup follows WCAG 2.2 AA: real headings, ordered lists,
 * a captioned table, labelled copy buttons and a polite live region.
 */
class A11yTrivia_Guide {

    public static function page_setup_guide() {
        $admin = admin_url( 'admin.php' );
        $steps = array(
            array(
                'Create your categories',
                'Open <a href="' . esc_url( $admin . '?page=a11ytrivia-categories' ) . '">Categories</a> and add the topics you plan to use, such as History or Science. Categories keep the Question Pool easy to filter later.',
            ),
            array(
                'Add questions to the Question Pool',
                'Open <a href="' . esc_url( $admin . '?page=a11ytrivia-questions' ) . '">Question Pool</a> and add questions. Pick a type: multiple choice, true/false, multi-select, short answer, long answer, slider or poll. Set the correct answer, points and timer. An explanation is optional and is shown after the answer is revealed.',
            ),
            array(
                'Build a quiz (optional)',
                'In <a href="' . esc_url( $admin . '?page=a11ytrivia-quizzes' ) . '">Quizzes</a>, group questions into a reusable set. Skip this if you would rather pick questions one at a time when you build a game.',
            ),
            array(
                'Add content pages (optional)',
                'In <a href="' . esc_url( $admin . '?page=a11ytrivia-content' ) . '">Content Pages</a>, write slides such as a welcome, a sponsor message or a break. They appear between questions.',
            ),
            array(
                'Create the game and build its sequence',
                'Open <a href="' . esc_url( $admin . '?page=a11ytrivia-games' ) . '">Games</a> and create a game. Add questions, quizzes and content pages in the order you want them shown. Drag or use the move buttons to reorder.',
            ),
            array(
                'Test it',
                'On the Games page use <strong>Preview</strong> to click through every question and page without registering. Use <strong>Simulate</strong> to run a game with fake players and watch how it behaves under load.',
            ),
            array(
                'Put the player page on your site',
                'Create a normal WordPress page (for example, "Play") and add the shortcode <code>[a11ytrivia_game]</code>. Optionally make a second page with <code>[a11ytrivia_spectator]</code> for screen sharing or a projector. Running more than one game at once? Give each shortcode the game number, like <code>[a11ytrivia_game id="12"]</code>, and use a separate page per game. See <a href="' . esc_url( $admin . '?page=a11ytrivia-shortcodes' ) . '">Shortcodes</a>.',
            ),
            array(
                'Save permalinks once',
                'Go to Settings, then Permalinks, and click Save Changes. You do not need to change anything. This lets WordPress recognize the host dashboard address, <code>/trivia-host</code>.',
            ),
            array(
                'Run the game',
                'Visit <code>' . esc_html( home_url( '/trivia-host' ) ) . '</code> and log in as an administrator. Activate your game, wait for players to register, then press the advance button to move through each question, reveal, explanation and leaderboard. The answer key for the current question is shown on that screen for you only. If several games are running, use the <strong>Control</strong> button on a game to switch which one the dashboard is driving.',
            ),
            array(
                'Finish up',
                'When the game ends, use <strong>Reset</strong> to clear players and scores before the next session, or <strong>Deactivate</strong> to close the game without losing its data.',
            ),
        );
        ?>
        <div class="wrap trivia-guide">
            <h1>Setup Guide</h1>
            <p class="trivia-guide__lead">Ten steps from an empty plugin to a live game. Steps 3 and 4 are optional.</p>
            <ol class="trivia-guide__steps">
                <?php foreach ( $steps as $i => $step ) : ?>
                    <li class="trivia-guide__step" id="step-<?php echo (int) ( $i + 1 ); ?>">
                        <h2 class="trivia-guide__step-title"><?php echo esc_html( $step[0] ); ?></h2>
                        <p><?php echo wp_kses( $step[1], array( 'a' => array( 'href' => array() ), 'code' => array(), 'strong' => array() ) ); ?></p>
                    </li>
                <?php endforeach; ?>
            </ol>
        </div>
        <?php
    }

    public static function page_shortcodes() {
        $admin = admin_url( 'admin.php' );
        $rows  = array(
            array( 'Players',        '[a11ytrivia_game]',      'Put on a page. Players register, answer questions and see scores. Follows the most recently activated game.', 'shortcode' ),
            array( 'Players (one game)', '[a11ytrivia_game id="12"]', 'Same, but locked to one game. Replace 12 with the game number. Use this when more than one game is running.', 'shortcode' ),
            array( 'Audience view',  '[a11ytrivia_spectator]', 'Put on a page. Read-only screen with questions, registration and response counts, reveals and the leaderboard. No login needed. Follows the most recently activated game.', 'shortcode' ),
            array( 'Audience view (one game)', '[a11ytrivia_spectator id="12"]', 'Same, but locked to one game. Replace 12 with the game number.', 'shortcode' ),
        );
        $links = array(
            array( 'Host dashboard',  home_url( '/trivia-host' ),                         'Admin login required. Launch, monitor and advance games, and switch between running games. Shows the answer key. Save Permalinks once if it shows a 404.' ),
            array( 'Presenter view',  $admin . '?page=a11ytrivia-presenter&game_id=GAME_ID',   'Admin login required. Full-screen view for screen sharing. Replace GAME_ID with the game number.' ),
            array( 'Preview a game',  $admin . '?page=a11ytrivia-preview-tab&game_id=GAME_ID', 'Admin login required. Click through the game without registering.' ),
        );
        ?>
        <div class="wrap trivia-guide">
            <h1>Shortcodes</h1>
            <p class="trivia-guide__lead">Paste a shortcode into any page or post. Use the copy button to avoid typos. The game number is shown in the Games list and in the address bar when you edit a game.</p>
            <p id="trivia-copy-status" class="screen-reader-text" role="status" aria-live="polite"></p>

            <h2>Shortcodes</h2>
            <table class="widefat striped trivia-guide__table">
                <caption class="screen-reader-text">Available shortcodes</caption>
                <thead><tr><th scope="col">Used for</th><th scope="col">Shortcode</th><th scope="col">What it does</th><th scope="col">Copy</th></tr></thead>
                <tbody>
                <?php foreach ( $rows as $r ) : ?>
                    <tr>
                        <th scope="row"><?php echo esc_html( $r[0] ); ?></th>
                        <td><code><?php echo esc_html( $r[1] ); ?></code></td>
                        <td><?php echo esc_html( $r[2] ); ?></td>
                        <td><button type="button" class="button trivia-copy" data-copy="<?php echo esc_attr( $r[1] ); ?>" aria-label="<?php echo esc_attr( 'Copy ' . $r[0] . ' shortcode' ); ?>">Copy</button></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>

            <h2>Other addresses</h2>
            <table class="widefat striped trivia-guide__table">
                <caption class="screen-reader-text">Other plugin addresses</caption>
                <thead><tr><th scope="col">Page</th><th scope="col">Address</th><th scope="col">Notes</th><th scope="col">Copy</th></tr></thead>
                <tbody>
                <?php foreach ( $links as $l ) : ?>
                    <tr>
                        <th scope="row"><?php echo esc_html( $l[0] ); ?></th>
                        <td><code class="trivia-guide__url"><?php echo esc_html( $l[1] ); ?></code></td>
                        <td><?php echo esc_html( $l[2] ); ?></td>
                        <td><button type="button" class="button trivia-copy" data-copy="<?php echo esc_attr( $l[1] ); ?>" aria-label="<?php echo esc_attr( 'Copy ' . $l[0] . ' address' ); ?>">Copy</button></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <?php
    }
}
