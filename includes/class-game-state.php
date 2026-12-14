<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Game_State  — v3.2
 *
 * Phase sequence:
 *   lobby
 *     → question     (item_type = question)
 *         → reveal
 *         → explanation  (only if has_explanation = 1)
 *         → review       (only if short_answer or long_answer — host marks responses)
 *         → interstitial (waiting-for-host holding screen)
 *     → poll_results (item_type = question with type=poll — shows bar/pie chart)
 *     → content      (item_type = content)
 *     → leaderboard  (item_type = leaderboard)
 *     → … (repeat for each item) …
 *     → tiebreaker   (sudden death if 1st-place tie at end)
 *         → tb_reveal
 *     → finished
 */
class A11yTrivia_Game_State {

    // -------------------------------------------------------------------------
    // Active game
    // -------------------------------------------------------------------------

    /**
     * Every game currently marked active. Several can run at once.
     */
    public static function active_game_ids() {
        global $wpdb;
        $ids = $wpdb->get_col(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_games
             WHERE status = 'active' AND title NOT LIKE '[SIM]%' ORDER BY id ASC"
        );
        return array_map( 'intval', (array) $ids );
    }

    /**
     * The "default" game, used when a request or shortcode does not name one.
     * That is the most recently activated game if it is still active, otherwise
     * the lowest-numbered active game, otherwise 0.
     */
    public static function active_game_id() {
        global $wpdb;
        // Read directly from DB — bypasses object cache / persistent caching plugins
        $last = (int) $wpdb->get_var(
            "SELECT option_value FROM {$wpdb->options}
             WHERE option_name = 'a11ytrivia_active_game_id' LIMIT 1"
        );
        $ids = self::active_game_ids();
        if ( $last && in_array( $last, $ids, true ) ) return $last;
        return $ids ? $ids[0] : 0;
    }

    /**
     * Resolve a game id from a request value. Falls back to the default game.
     * Returns 0 when the named game does not exist.
     */
    public static function resolve_game_id( $requested = 0 ) {
        $requested = absint( $requested );
        if ( ! $requested ) return self::active_game_id();
        global $wpdb;
        $found = $wpdb->get_var( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_games WHERE id = %d", $requested
        ) );
        return $found ? (int) $found : 0;
    }

    /**
     * True if the game exists and is marked active.
     */
    public static function is_active( $game_id ) {
        return in_array( absint( $game_id ), self::active_game_ids(), true );
    }

    public static function set_active_game( $game_id ) {
        global $wpdb;
        $game_id = absint( $game_id );
        // Upsert directly so the write lands regardless of object cache state
        $exists = $wpdb->get_var(
            "SELECT COUNT(*) FROM {$wpdb->options}
             WHERE option_name = 'a11ytrivia_active_game_id'"
        );
        if ( $exists ) {
            $wpdb->update(
                $wpdb->options,
                array( 'option_value' => $game_id ),
                array( 'option_name'  => 'a11ytrivia_active_game_id' )
            );
        } else {
            $wpdb->insert(
                $wpdb->options,
                array(
                    'option_name'  => 'a11ytrivia_active_game_id',
                    'option_value' => $game_id,
                    'autoload'     => 'no',
                )
            );
        }
        // Bust WP object cache so in-process reads also see the new value
        wp_cache_delete( 'a11ytrivia_active_game_id', 'options' );
        wp_cache_delete( 'alloptions', 'options' );
    }

    // -------------------------------------------------------------------------
    // Read state
    // -------------------------------------------------------------------------

    public static function get( $game_id = null ) {
        global $wpdb;
        $game_id = $game_id ? absint( $game_id ) : self::active_game_id();
        if ( ! $game_id ) return null;

        $row = $wpdb->get_row( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_game_state WHERE game_id = %d",
            $game_id
        ) );

        if ( ! $row ) {
            $row = self::create_initial_state( $game_id );
        }
        return $row;
    }

    public static function get_for_player( $player_id = null, $game_id = null ) {
        global $wpdb;
        $game_id = $game_id ? absint( $game_id ) : self::active_game_id();
        if ( ! $game_id ) return array( 'phase' => 'no_game' );

        $state = self::get( $game_id );
        if ( ! $state ) return array( 'phase' => 'no_game' );

        // ------------------------------------------------------------------
        // Cache strategy:
        //   Base state (question text, content, leaderboard, registered_count,
        //   phase, item info) is cached for 3 seconds — identical for all players.
        //   Per-player fields (player_answered, answered_count, is_tb_player,
        //   server_time) are computed fresh on every request and merged in.
        //   Cache is busted on every state mutation (advance, activate, reset).
        // ------------------------------------------------------------------
        $cache_key  = self::cache_key( $game_id );
        $base_cache = get_transient( $cache_key );

        // Tiebreaker IDs are needed for both base (names) and per-player check
        $tb_ids = array();
        if ( $state->tiebreaker_player_ids ) {
            foreach ( explode( ',', $state->tiebreaker_player_ids ) as $tid ) {
                $tb_ids[] = (int) $tid;
            }
        }
        $is_tb_player = $player_id && in_array( (int) $player_id, $tb_ids, true );

        // Per-player: has this player answered the current question?
        $answered = false;
        if ( $player_id && $state->current_item_type === 'question' && $state->current_item_id ) {
            $answered = (bool) $wpdb->get_var( $wpdb->prepare(
                "SELECT id FROM {$wpdb->prefix}a11ytrivia_answers
                 WHERE player_id = %d AND question_id = %d",
                $player_id, $state->current_item_id
            ) );
        }

        // Per-player: how many players have answered (updates every poll during question)
        $answered_count = 0;
        if ( $state->current_item_type === 'question' && $state->current_item_id &&
             in_array( $state->phase, array( 'question', 'tiebreaker', 'poll', 'reveal', 'explanation', 'review', 'interstitial' ), true ) ) {
            $answered_count = (int) $wpdb->get_var( $wpdb->prepare(
                "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_answers
                 WHERE game_id = %d AND question_id = %d",
                $game_id, $state->current_item_id
            ) );
        }

        // Build base cache if missing (cache miss = 2-6 extra queries, happens once per 3s)
        if ( $base_cache === false ) {
            $reveal_phases = array( 'reveal', 'explanation', 'review', 'interstitial', 'tb_reveal', 'finished', 'poll_results' );
            $question      = null;
            $content       = null;

            if ( $state->current_item_type === 'question' && $state->current_item_id ) {
                $question = $wpdb->get_row( $wpdb->prepare(
                    "SELECT id, question_text, option_a, option_b, option_c, option_d,
                            points, timer_seconds, has_explanation, explanation, correct_option,
                            question_type, question_meta
                     FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                    $state->current_item_id
                ) );
                if ( $question && ! in_array( $state->phase, $reveal_phases, true ) ) {
                    $question->correct_option = null;
                    $question->explanation    = null;
                    $question->question_meta  = self::public_meta( $question->question_meta );
                }
            }

            if ( $state->current_item_type === 'content' && $state->current_item_id ) {
                $content = $wpdb->get_row( $wpdb->prepare(
                    "SELECT id, title, body FROM {$wpdb->prefix}soc_content_pages WHERE id = %d",
                    $state->current_item_id
                ) );
            }

            $total_items = (int) $wpdb->get_var( $wpdb->prepare(
                "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_game_items WHERE game_id = %d",
                $game_id
            ) );

            $show_lb = in_array( $state->phase, array( 'leaderboard', 'interstitial', 'review', 'tb_reveal', 'finished' ), true );

            $registered_count = (int) $wpdb->get_var( $wpdb->prepare(
                "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_players WHERE game_id = %d",
                $game_id
            ) );

            // Poll results shown on poll_results phase
            $poll_results = null;
            if ( $state->phase === 'poll_results' && $state->current_item_id ) {
                $poll_results = A11yTrivia_Results::get_poll_results( $game_id, $state->current_item_id );
                // Get the question for option labels
                if ( ! $question ) {
                    $question = $wpdb->get_row( $wpdb->prepare(
                        "SELECT id, question_text, option_a, option_b, option_c, option_d,
                                points, timer_seconds, has_explanation, explanation, correct_option, question_type, question_meta
                         FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                        $state->current_item_id
                    ) );
                }
            }

            // Review data — pending manual scores
            $review_answers = null;
            if ( $state->phase === 'review' && $state->current_item_id ) {
                $review_answers = A11yTrivia_Results::get_pending_reviews( $game_id, $state->current_item_id );
            }

            $base_cache = array(
                'phase'             => $state->phase,
                'current_position'  => (int) $state->current_item_position,
                'total_items'       => $total_items,
                'current_item_type' => $state->current_item_type,
                'released_at'       => $state->released_at,
                'question'          => $question,
                'content'           => $content,
                'tiebreaker_names'  => $tb_ids ? self::get_player_names( $tb_ids ) : array(),
                'leaderboard'       => $show_lb ? self::get_leaderboard( $game_id ) : null,
                'registered_count'  => $registered_count,
                'poll_results'      => $poll_results,
                'review_answers'    => $review_answers,
            );
            set_transient( $cache_key, $base_cache, 3 );
        }

        // The player's own answer, so the reveal screen can show how they did
        $player_answer = null;
        $answer_phases = array( 'reveal', 'explanation', 'review', 'interstitial', 'tb_reveal', 'poll_results' );
        if ( $player_id && $state->current_item_type === 'question' && $state->current_item_id && in_array( $state->phase, $answer_phases, true ) ) {
            $player_answer = $wpdb->get_row( $wpdb->prepare(
                "SELECT choice, answer_text, is_correct, points_awarded
                 FROM {$wpdb->prefix}a11ytrivia_answers WHERE player_id = %d AND question_id = %d",
                $player_id, $state->current_item_id
            ) );
        }

        // Merge per-player fields — always fresh, never cached
        return array_merge( $base_cache, array(
            'player_answer'        => $player_answer,
            'game_id'              => (int) $game_id,
            'server_time'          => current_time( 'mysql' ),
            'player_answered'      => $answered,
            'is_tiebreaker_player' => $is_tb_player,
            'answered_count'       => $answered_count,
            'poll_results'         => $poll_results,
            'review_answers'       => $review_answers,
        ) );
    }

    /**
     * Question settings that are safe to show while a question is still open.
     * Correct answers, accepted text and tolerances stay on the server until the reveal.
     */
    private static function public_meta( $json ) {
        $meta = $json ? json_decode( $json, true ) : array();
        if ( ! is_array( $meta ) ) return null;
        $safe = array_intersect_key( $meta, array_flip( array( 'min', 'max', 'step', 'chart_type' ) ) );
        return wp_json_encode( $safe );
    }

    // -------------------------------------------------------------------------
    // Advance
    // -------------------------------------------------------------------------

    public static function advance( $game_id = null ) {
        global $wpdb;
        $game_id = $game_id ? absint( $game_id ) : self::active_game_id();
        if ( ! $game_id ) {
            return array( 'success' => false, 'message' => 'No active game.' );
        }

        // Bust the shared state cache — advance always changes state
        self::bust_cache( $game_id );

        $state = self::get( $game_id );

        switch ( $state->phase ) {

            // -----------------------------------------------------------------
            case 'lobby':
                $item = self::get_item_at_position( $game_id, 0 );
                if ( ! $item ) {
                    return array( 'success' => false, 'message' => 'No items in this game. Add questions or content pages first.' );
                }
                self::set_phase_for_item( $state, $item );
                return array( 'success' => true, 'phase' => $state->phase );

            // -----------------------------------------------------------------
            case 'poll':
                // Close poll, expire unanswered, then show results
                self::expire_unanswered( $state, $game_id );
                self::update_state( $game_id, array( 'phase' => 'poll_results' ) );
                return array( 'success' => true, 'phase' => 'poll_results' );

            // -----------------------------------------------------------------
            case 'poll_results':
                // Done showing results — advance to next item
                return self::advance_to_next_item( $state, $game_id );

            // -----------------------------------------------------------------
            case 'content':
            case 'leaderboard':
                // Both are "display and wait" — advance moves to next sequence item
                return self::advance_to_next_item( $state, $game_id );

            // -----------------------------------------------------------------
            case 'question':
                self::expire_unanswered( $state, $game_id );
                // Check if this is a poll — skip reveal, go straight to poll_results
                $qtype_row = $wpdb->get_row( $wpdb->prepare(
                    "SELECT question_type FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                    $state->current_item_id
                ) );
                $is_poll = $qtype_row && $qtype_row->question_type === 'poll';
                // Check if text question needs manual review
                $needs_review = $qtype_row && SOC_Question_Types::needs_review( $qtype_row->question_type );
                if ( $is_poll ) {
                    self::update_state( $game_id, array( 'phase' => 'poll_results', 'released_at' => current_time('mysql') ) );
                    return array( 'success' => true, 'phase' => 'poll_results' );
                }
                if ( $needs_review ) {
                    self::update_state( $game_id, array( 'phase' => 'manual_review', 'released_at' => current_time('mysql') ) );
                    return array( 'success' => true, 'phase' => 'manual_review' );
                }
                self::update_state( $game_id, array(
                    'phase'       => 'reveal',
                    'released_at' => current_time( 'mysql' ),
                ) );
                return array( 'success' => true, 'phase' => 'reveal' );

            // -----------------------------------------------------------------
            case 'reveal':
                $q = $wpdb->get_row( $wpdb->prepare(
                    "SELECT has_explanation, question_type FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                    $state->current_item_id
                ) );
                $needs_review = $q && in_array( $q->question_type, array( 'short_answer', 'long_answer' ), true );
                if ( $q && $q->has_explanation ) {
                    self::update_state( $game_id, array( 'phase' => 'explanation' ) );
                    return array( 'success' => true, 'phase' => 'explanation' );
                }
                if ( $needs_review ) {
                    self::update_state( $game_id, array( 'phase' => 'review' ) );
                    return array( 'success' => true, 'phase' => 'review' );
                }
                self::update_state( $game_id, array( 'phase' => 'interstitial' ) );
                return array( 'success' => true, 'phase' => 'interstitial' );

            // -----------------------------------------------------------------
            case 'explanation':
                $q3 = $wpdb->get_row( $wpdb->prepare(
                    "SELECT question_type FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                    $state->current_item_id
                ) );
                if ( $q3 && in_array( $q3->question_type, array( 'short_answer', 'long_answer' ), true ) ) {
                    self::update_state( $game_id, array( 'phase' => 'review' ) );
                    return array( 'success' => true, 'phase' => 'review' );
                }
                self::update_state( $game_id, array( 'phase' => 'interstitial' ) );
                return array( 'success' => true, 'phase' => 'interstitial' );

            // -----------------------------------------------------------------
            case 'review':
                self::update_state( $game_id, array( 'phase' => 'interstitial' ) );
                return array( 'success' => true, 'phase' => 'interstitial' );

            // -----------------------------------------------------------------
            case 'poll_results':
                return self::advance_to_next_item( $state, $game_id );

            // -----------------------------------------------------------------
            case 'interstitial':
                // Holding screen after a question — advance to next sequence item
                return self::advance_to_next_item( $state, $game_id );

            // -----------------------------------------------------------------
            case 'tiebreaker':
                self::expire_unanswered( $state, $game_id );
                self::update_state( $game_id, array( 'phase' => 'tb_reveal' ) );
                return array( 'success' => true, 'phase' => 'tb_reveal' );

            // -----------------------------------------------------------------
            case 'tb_reveal':
                self::update_state( $game_id, array( 'phase' => 'finished' ) );
                $wpdb->update(
                    $wpdb->prefix . 'a11ytrivia_games',
                    array( 'status' => 'finished' ),
                    array( 'id' => $game_id )
                );
                return array( 'success' => true, 'phase' => 'finished' );

            // -----------------------------------------------------------------
            case 'finished':
                return array( 'success' => false, 'message' => 'Game is already finished.' );

            default:
                return array( 'success' => false, 'message' => 'Unknown phase: ' . $state->phase );
        }
    }

    // -------------------------------------------------------------------------
    // Internal: item navigation
    // -------------------------------------------------------------------------

    private static function advance_to_next_item( $state, $game_id ) {
        global $wpdb;
        $next_pos = (int) $state->current_item_position + 1;
        $next     = self::get_item_at_position( $game_id, $next_pos );

        if ( $next ) {
            self::set_phase_for_item( $state, $next );
            return array( 'success' => true, 'phase' => $state->phase, 'position' => $next_pos );
        }

        // No more items — check for tie before finishing
        $tied = self::get_tied_first_player_ids( $game_id );
        if ( count( $tied ) > 1 ) {
            $tb_q = self::find_tiebreaker_question( $game_id );
            if ( $tb_q ) {
                $ids_str = implode( ',', $tied );
                $wpdb->update(
                    $wpdb->prefix . 'a11ytrivia_game_state',
                    array(
                        'phase'                 => 'tiebreaker',
                        'current_item_type'     => 'question',
                        'current_item_id'       => $tb_q->id,
                        'released_at'           => current_time( 'mysql' ),
                        'tiebreaker_player_ids' => $ids_str,
                    ),
                    array( 'game_id' => $game_id )
                );
                return array( 'success' => true, 'phase' => 'tiebreaker', 'tied_count' => count( $tied ) );
            }
        }

        // Finished
        $wpdb->update(
            $wpdb->prefix . 'a11ytrivia_game_state',
            array( 'phase' => 'finished', 'released_at' => current_time( 'mysql' ) ),
            array( 'game_id' => $game_id )
        );
        $wpdb->update(
            $wpdb->prefix . 'a11ytrivia_games',
            array( 'status' => 'finished' ),
            array( 'id' => $game_id )
        );
        return array( 'success' => true, 'phase' => 'finished' );
    }

    /**
     * Set phase + current item from a game_items row.
     * Mutates $state->phase as side-effect so callers can read it back.
     * item_type 'leaderboard' maps directly to phase 'leaderboard'.
     */
    private static function set_phase_for_item( $state, $item ) {
        global $wpdb;
        switch ( $item->item_type ) {
            case 'content':
                $phase = 'content';
                break;
            case 'leaderboard':
                $phase = 'leaderboard';
                break;
            default:
                // Check if this is a poll — goes straight to poll phase
                if ( $item->item_type === 'question' && $item->item_id ) {
                    $qtype = $wpdb->get_var( $wpdb->prepare(
                        "SELECT question_type FROM {$wpdb->prefix}soc_question_bank WHERE id = %d",
                        $item->item_id
                    ) );
                    $phase = ( $qtype === 'poll' ) ? 'poll' : 'question';
                } else {
                    $phase = 'question';
                }
        }
        $wpdb->update(
            $wpdb->prefix . 'a11ytrivia_game_state',
            array(
                'phase'                 => $phase,
                'current_item_position' => $item->position,
                'current_item_type'     => $item->item_type,
                'current_item_id'       => $item->item_id,
                'released_at'           => current_time( 'mysql' ),
            ),
            array( 'game_id' => $state->game_id )
        );
        $state->phase = $phase;
    }

    private static function get_item_at_position( $game_id, $position ) {
        global $wpdb;
        return $wpdb->get_row( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_game_items
             WHERE game_id = %d AND position = %d",
            $game_id, $position
        ) );
    }

    private static function update_state( $game_id, array $data ) {
        global $wpdb;
        $wpdb->update( $wpdb->prefix . 'a11ytrivia_game_state', $data, array( 'game_id' => $game_id ) );
    }

    // -------------------------------------------------------------------------
    // Expire unanswered
    // -------------------------------------------------------------------------

    private static function expire_unanswered( $state, $game_id ) {
        global $wpdb;

        if ( $state->phase === 'tiebreaker' && $state->tiebreaker_player_ids ) {
            $player_ids = array();
            foreach ( explode( ',', $state->tiebreaker_player_ids ) as $id ) {
                $player_ids[] = (int) $id;
            }
        } else {
            $rows = $wpdb->get_results( $wpdb->prepare(
                "SELECT id FROM {$wpdb->prefix}a11ytrivia_players WHERE game_id = %d",
                $game_id
            ) );
            $player_ids = array();
            foreach ( $rows as $r ) { $player_ids[] = (int) $r->id; }
        }

        foreach ( $player_ids as $pid ) {
            $already = $wpdb->get_var( $wpdb->prepare(
                "SELECT id FROM {$wpdb->prefix}a11ytrivia_answers
                 WHERE player_id = %d AND question_id = %d",
                $pid, $state->current_item_id
            ) );
            if ( ! $already ) {
                $wpdb->insert( $wpdb->prefix . 'a11ytrivia_answers', array(
                    'player_id'      => $pid,
                    'game_id'        => $game_id,
                    'question_id'    => $state->current_item_id,
                    'choice'         => null,
                    'is_correct'     => 0,
                    'points_awarded' => 0,
                ) );
            }
        }
    }

    // -------------------------------------------------------------------------
    // Tiebreaker
    // -------------------------------------------------------------------------

    public static function get_tied_first_player_ids( $game_id ) {
        global $wpdb;
        $top = $wpdb->get_var( $wpdb->prepare(
            "SELECT MAX(score) FROM {$wpdb->prefix}a11ytrivia_players WHERE game_id = %d",
            $game_id
        ) );
        if ( $top === null ) return array();

        $rows = $wpdb->get_results( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_players WHERE game_id = %d AND score = %d",
            $game_id, $top
        ) );
        $ids = array();
        foreach ( $rows as $r ) { $ids[] = (int) $r->id; }
        return $ids;
    }

    private static function find_tiebreaker_question( $game_id ) {
        global $wpdb;
        $used = $wpdb->get_col( $wpdb->prepare(
            "SELECT item_id FROM {$wpdb->prefix}a11ytrivia_game_items
             WHERE game_id = %d AND item_type = 'question'",
            $game_id
        ) );
        $exclude = ! empty( $used ) ? implode( ',', array_map( 'intval', $used ) ) : '0';

        return $wpdb->get_row(
            "SELECT * FROM {$wpdb->prefix}soc_question_bank
             WHERE FIND_IN_SET('tiebreaker', REPLACE(tags, ', ', ',')) > 0
             AND id NOT IN ($exclude)
             LIMIT 1"
        );
    }

    // -------------------------------------------------------------------------
    // Leaderboard
    // -------------------------------------------------------------------------

    public static function get_leaderboard( $game_id ) {
        global $wpdb;
        $rows = $wpdb->get_results( $wpdb->prepare(
            "SELECT id, name, score FROM {$wpdb->prefix}a11ytrivia_players
             WHERE game_id = %d ORDER BY score DESC LIMIT 50",
            $game_id
        ) );
        if ( ! $rows ) return array();

        $ranked     = array();
        $rank       = 1;
        $prev_score = null;
        $count      = 0;

        foreach ( $rows as $p ) {
            $count++;
            if ( $p->score !== $prev_score ) $rank = $count;
            $ranked[] = array(
                'id'    => (int) $p->id,
                'name'  => $p->name,
                'score' => (int) $p->score,
                'rank'  => $rank,
                'tied'  => false,
            );
            $prev_score = $p->score;
        }

        // Mark ties
        $rank_counts = array();
        foreach ( $ranked as $e ) {
            $r = $e['rank'];
            $rank_counts[ $r ] = isset( $rank_counts[ $r ] ) ? $rank_counts[ $r ] + 1 : 1;
        }
        foreach ( $ranked as &$e ) {
            $e['tied'] = ( $rank_counts[ $e['rank'] ] > 1 );
        }
        unset( $e );
        return $ranked;
    }

    // -------------------------------------------------------------------------
    // Response tracker — for dashboard question-by-question view
    // -------------------------------------------------------------------------

    public static function get_response_tracker( $game_id ) {
        global $wpdb;
        $game_id = absint( $game_id );

        $registered = (int) $wpdb->get_var( $wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_players WHERE game_id = %d",
            $game_id
        ) );

        $state = self::get( $game_id );
        $current_pos = $state ? (int) $state->current_item_position : -1;
        $current_phase = $state ? $state->phase : 'lobby';

        // Get all question items in sequence order
        $items = $wpdb->get_results( $wpdb->prepare(
            "SELECT gi.id, gi.position, gi.item_id,
                    qb.question_text, qb.points
             FROM {$wpdb->prefix}a11ytrivia_game_items gi
             JOIN {$wpdb->prefix}soc_question_bank qb ON qb.id = gi.item_id
             WHERE gi.game_id = %d AND gi.item_type = 'question'
             ORDER BY gi.position ASC",
            $game_id
        ) );

        $tracker = array();
        foreach ( $items as $item ) {
            $answered = (int) $wpdb->get_var( $wpdb->prepare(
                "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_answers
                 WHERE game_id = %d AND question_id = %d",
                $game_id, $item->item_id
            ) );

            $is_current = ( (int) $item->position === $current_pos &&
                            in_array( $current_phase, array( 'question', 'poll', 'reveal', 'explanation', 'review', 'interstitial' ), true ) );

            $tracker[] = array(
                'position'       => (int) $item->position,
                'question_id'    => (int) $item->item_id,
                'question_text'  => $item->question_text,
                'points'         => (int) $item->points,
                'registered'     => $registered,
                'answered'       => $answered,
                'is_current'     => $is_current,
                'can_close'      => ( $is_current && $current_phase === 'question' ),
            );
        }

        return array(
            'registered'  => $registered,
            'questions'   => $tracker,
            'phase'       => $current_phase,
        );
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private static function get_player_names( array $ids ) {
        global $wpdb;
        if ( empty( $ids ) ) return array();
        $placeholders = implode( ',', array_fill( 0, count( $ids ), '%d' ) );
        $args = $ids;
        array_unshift( $args, "SELECT id, name FROM {$wpdb->prefix}a11ytrivia_players WHERE id IN ($placeholders)" );
        $rows = $wpdb->get_results( call_user_func_array( array( $wpdb, 'prepare' ), $args ) );
        $result = array();
        foreach ( $rows as $r ) {
            $result[] = array( 'id' => (int) $r->id, 'name' => $r->name );
        }
        return $result;
    }



    // -------------------------------------------------------------------------
    // Manual scoring
    // -------------------------------------------------------------------------

    public static function save_manual_score( $game_id, $question_id, $player_id, $is_correct, $points ) {
        global $wpdb;
        $existing = $wpdb->get_var( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_manual_scores
             WHERE game_id = %d AND question_id = %d AND player_id = %d",
            $game_id, $question_id, $player_id
        ) );
        if ( $existing ) {
            $wpdb->update(
                $wpdb->prefix . 'a11ytrivia_manual_scores',
                array( 'is_correct' => $is_correct ? 1 : 0, 'points_awarded' => absint( $points ) ),
                array( 'id' => $existing )
            );
        } else {
            $wpdb->insert( $wpdb->prefix . 'a11ytrivia_manual_scores', array(
                'game_id'        => absint( $game_id ),
                'question_id'    => absint( $question_id ),
                'player_id'      => absint( $player_id ),
                'is_correct'     => $is_correct ? 1 : 0,
                'points_awarded' => absint( $points ),
            ) );
        }
        self::bust_cache( $game_id );
    }

    private static function apply_manual_scores( $game_id, $question_id ) {
        global $wpdb;
        $overrides = $wpdb->get_results( $wpdb->prepare(
            "SELECT player_id, is_correct, points_awarded
             FROM {$wpdb->prefix}a11ytrivia_manual_scores
             WHERE game_id = %d AND question_id = %d",
            $game_id, $question_id
        ) );
        foreach ( $overrides as $o ) {
            // Update the answer row
            $wpdb->update(
                $wpdb->prefix . 'a11ytrivia_answers',
                array( 'is_correct' => $o->is_correct, 'points_awarded' => $o->points_awarded ),
                array( 'game_id' => $game_id, 'question_id' => $question_id, 'player_id' => $o->player_id )
            );
            // Update the player score
            $wpdb->query( $wpdb->prepare(
                "UPDATE {$wpdb->prefix}a11ytrivia_players SET score = score + %d WHERE id = %d",
                $o->points_awarded, $o->player_id
            ) );
        }
    }

        // -------------------------------------------------------------------------
    // Cache helpers
    // Cache key: a11ytrivia_state_{game_id}  TTL: 3 seconds
    // Stores the base (non-player-specific) portion of get_for_player.
    // Busted on every state mutation.
    // -------------------------------------------------------------------------

    private static function cache_key( $game_id ) {
        return 'a11ytrivia_state_' . absint( $game_id );
    }

    public static function bust_cache( $game_id ) {
        delete_transient( self::cache_key( absint( $game_id ) ) );
    }

    public static function bust_active_cache() {
        foreach ( self::active_game_ids() as $id ) self::bust_cache( $id );
    }

        private static function create_initial_state( $game_id ) {
        global $wpdb;
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_game_state', array(
            'game_id'               => $game_id,
            'phase'                 => 'lobby',
            'current_item_position' => 0,
            'current_item_type'     => '',
            'current_item_id'       => null,
            'released_at'           => null,
        ) );
        return $wpdb->get_row( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_game_state WHERE game_id = %d",
            $game_id
        ) );
    }
}
