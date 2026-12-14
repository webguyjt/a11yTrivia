<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Game_Manager
 * CRUD for named games and their ordered item sequences.
 */
class A11yTrivia_Game_Manager {

    // ---- Games --------------------------------------------------------------

    public static function get_all() {
        global $wpdb;
        return $wpdb->get_results(
            "SELECT g.*, COUNT(gi.id) as item_count
             FROM {$wpdb->prefix}a11ytrivia_games g
             LEFT JOIN {$wpdb->prefix}a11ytrivia_game_items gi ON gi.game_id = g.id
             GROUP BY g.id
             ORDER BY g.created_at DESC"
        );
    }

    public static function get( $id ) {
        global $wpdb;
        return $wpdb->get_row( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_games WHERE id = %d", $id
        ) );
    }

    public static function save_game( array $data, $id = 0 ) {
        global $wpdb;
        $clean = array(
            'title' => sanitize_text_field( $data['title'] ?? '' ),
        );
        if ( ! $clean['title'] ) return new WP_Error( 'missing_title', 'Game title is required.' );
        if ( $id > 0 ) {
            $wpdb->update( $wpdb->prefix . 'a11ytrivia_games', $clean, array( 'id' => $id ) );
            return $id;
        }
        $clean['status'] = 'draft';
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_games', $clean );
        return $wpdb->insert_id;
    }

    public static function delete_game( $id ) {
        global $wpdb;
        $id = absint( $id );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_items',  array( 'game_id' => $id ) );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_state',  array( 'game_id' => $id ) );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_players',     array( 'game_id' => $id ) );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_answers',     array( 'game_id' => $id ) );
        return $wpdb->delete( $wpdb->prefix . 'a11ytrivia_games', array( 'id' => $id ) );
    }

    public static function activate_game( $id ) {
        global $wpdb;
        $id = absint( $id );
        // Several games can be active at the same time. The last one activated
        // becomes the default for shortcodes that do not name a game.
        $wpdb->update(
            $wpdb->prefix . 'a11ytrivia_games',
            array( 'status' => 'active' ),
            array( 'id' => $id )
        );
        A11yTrivia_Game_State::set_active_game( $id );
        A11yTrivia_Game_State::bust_cache( $id );

        // Only reset the phase state so it starts from lobby.
        // Players and answers are intentionally preserved — use Reset to clear them.
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_state', array( 'game_id' => $id ) );
    }

    /**
     * Deactivate one game (the default game if no id is given).
     * Marks it draft. Other running games are not touched.
     * Player data and answers are preserved.
     */
    public static function deactivate_game( $game_id = null ) {
        global $wpdb;

        if ( ! $game_id ) {
            $game_id = A11yTrivia_Game_State::active_game_id();
        }
        $game_id = absint( $game_id );
        if ( ! $game_id ) return;

        $wpdb->update(
            $wpdb->prefix . 'a11ytrivia_games',
            array( 'status' => 'draft' ),
            array( 'id'     => $game_id )
        );

        A11yTrivia_Game_State::bust_cache( $game_id );
        // Drop the default pointer only if it pointed at this game; the default
        // then falls back to another running game, if any.
        global $wpdb;
        $pointer = (int) $wpdb->get_var(
            "SELECT option_value FROM {$wpdb->options} WHERE option_name = 'a11ytrivia_active_game_id' LIMIT 1"
        );
        if ( $pointer === $game_id ) A11yTrivia_Game_State::set_active_game( 0 );
    }

    // ---- Game items (ordered sequence) --------------------------------------

    public static function get_items( $game_id ) {
        global $wpdb;
        $items = $wpdb->get_results( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_game_items
             WHERE game_id = %d ORDER BY position ASC",
            $game_id
        ) );

        // Hydrate with title/text for display
        foreach ( $items as &$item ) {
            if ( $item->item_type === 'question' ) {
                $q = $wpdb->get_row( $wpdb->prepare(
                    "SELECT question_text, points, tags FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                    $item->item_id
                ) );
                $item->label  = $q ? $q->question_text : '(deleted question)';
                $item->meta   = $q ? $q->points . ' pts' : '';
                $item->tags   = $q ? $q->tags : '';
            } elseif ( $item->item_type === 'content' ) {
                $c = $wpdb->get_row( $wpdb->prepare(
                    "SELECT title FROM {$wpdb->prefix}soc_content_pages WHERE id = %d",
                    $item->item_id
                ) );
                $item->label  = $c ? $c->title : '(deleted content)';
                $item->meta   = 'Content page';
                $item->tags   = '';
            } elseif ( $item->item_type === 'leaderboard' ) {
                $item->label  = 'Leaderboard';
                $item->meta   = 'Shows current standings';
                $item->tags   = '';
            } else {
                $item->label  = $item->item_type;
                $item->meta   = '';
                $item->tags   = '';
            }
        }
        unset( $item );
        return $items;
    }

    /**
     * Replace all items for a game.
     * $items = [ ['item_type'=>'question','item_id'=>3,'position'=>0], ... ]
     */
    public static function set_items( $game_id, array $items ) {
        global $wpdb;
        $game_id = absint( $game_id );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_items', array( 'game_id' => $game_id ) );
        foreach ( $items as $item ) {
            $wpdb->insert( $wpdb->prefix . 'a11ytrivia_game_items', array(
                'game_id'  => $game_id,
                'item_type'=> sanitize_text_field( $item['item_type'] ),
                'item_id'  => absint( $item['item_id'] ),
                'position' => (int) $item['position'],
            ) );
        }
    }

    /**
     * Add a single item to the end of a game's sequence.
     */
    public static function add_item( $game_id, $item_type, $item_id ) {
        global $wpdb;
        $game_id = absint( $game_id );
        $max = (int) $wpdb->get_var( $wpdb->prepare(
            "SELECT MAX(position) FROM {$wpdb->prefix}a11ytrivia_game_items WHERE game_id = %d",
            $game_id
        ) );
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_game_items', array(
            'game_id'  => $game_id,
            'item_type'=> sanitize_text_field( $item_type ),
            'item_id'  => absint( $item_id ),
            'position' => $max + 1,
        ) );
        return $wpdb->insert_id;
    }

    public static function remove_item( $item_id ) {
        global $wpdb;
        $item_id = absint( $item_id );
        $game_id = $wpdb->get_var( $wpdb->prepare(
            "SELECT game_id FROM {$wpdb->prefix}a11ytrivia_game_items WHERE id = %d", $item_id
        ) );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_items', array( 'id' => $item_id ) );
        if ( $game_id ) self::repack_positions( $game_id );
    }

    /**
     * Bulk-load all questions from a quiz into a game.
     */
    public static function load_quiz( $game_id, $quiz_id, $append = false ) {
        global $wpdb;
        $game_id = absint( $game_id );
        $quiz_id = absint( $quiz_id );

        if ( ! $append ) {
            $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_items', array( 'game_id' => $game_id ) );
        }

        $questions = SOC_Quiz_Manager::get_questions( $quiz_id );
        $max = (int) $wpdb->get_var( $wpdb->prepare(
            "SELECT MAX(position) FROM {$wpdb->prefix}a11ytrivia_game_items WHERE game_id = %d",
            $game_id
        ) );
        $pos = $append ? $max + 1 : 0;

        foreach ( $questions as $q ) {
            $wpdb->insert( $wpdb->prefix . 'a11ytrivia_game_items', array(
                'game_id'  => $game_id,
                'item_type'=> 'question',
                'item_id'  => $q->id,
                'position' => $pos++,
            ) );
        }
        return $pos;
    }

    private static function repack_positions( $game_id ) {
        global $wpdb;
        $rows = $wpdb->get_results( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_game_items
             WHERE game_id = %d ORDER BY position ASC",
            $game_id
        ) );
        $pos = 0;
        foreach ( $rows as $row ) {
            $wpdb->update(
                $wpdb->prefix . 'a11ytrivia_game_items',
                array( 'position' => $pos++ ),
                array( 'id' => $row->id )
            );
        }
    }
}
