<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_Results
 *
 * Everything that reads or writes live-game answers and manual score overrides.
 * Lives in a11yTrivia because it depends on the games tables.
 */
class A11yTrivia_Results {

    public static function get_poll_results( $game_id, $question_id ) {
        global $wpdb;
        $rows = $wpdb->get_results( $wpdb->prepare(
            "SELECT choice, COUNT(*) as count
             FROM {$wpdb->prefix}a11ytrivia_answers
             WHERE game_id = %d AND question_id = %d AND choice IS NOT NULL
             GROUP BY choice",
            $game_id, $question_id
        ) );
        $total   = 0;
        $counts  = array( 'a' => 0, 'b' => 0, 'c' => 0, 'd' => 0 );
        foreach ( $rows as $r ) {
            $counts[ $r->choice ] = (int) $r->count;
            $total += (int) $r->count;
        }
        $results = array();
        foreach ( $counts as $letter => $count ) {
            $results[ $letter ] = array(
                'count'   => $count,
                'percent' => $total > 0 ? round( ($count / $total) * 100, 1 ) : 0,
            );
        }
        return array( 'total' => $total, 'results' => $results );
    }

    /**
     * Get all pending review answers for a question in the active game.
     */
    public static function get_pending_reviews( $game_id, $question_id ) {
        global $wpdb;
        return $wpdb->get_results( $wpdb->prepare(
            "SELECT a.id as answer_id, a.player_id, a.answer_text, a.points_awarded,
                    p.name as player_name,
                    ms.is_correct as override_correct, ms.points_awarded as override_points
             FROM {$wpdb->prefix}a11ytrivia_answers a
             JOIN {$wpdb->prefix}a11ytrivia_players p ON p.id = a.player_id
             LEFT JOIN {$wpdb->prefix}a11ytrivia_manual_scores ms
                ON ms.player_id = a.player_id AND ms.question_id = %d
             WHERE a.game_id = %d AND a.question_id = %d
             ORDER BY p.name ASC",
            $question_id, $game_id, $question_id
        ) );
    }

    /**
     * Apply a host manual score override.
     * Adjusts the player's total score by the difference.
     */
    public static function apply_manual_score( $game_id, $player_id, $question_id, $is_correct, $points ) {
        global $wpdb;
        $game_id     = absint( $game_id );
        $player_id   = absint( $player_id );
        $question_id = absint( $question_id );
        $points      = (int) $points;
        $is_correct  = $is_correct ? 1 : 0;

        // Get previous override if any
        $prev = $wpdb->get_row( $wpdb->prepare(
            "SELECT points_awarded FROM {$wpdb->prefix}a11ytrivia_manual_scores
             WHERE player_id = %d AND question_id = %d",
            $player_id, $question_id
        ) );
        $prev_points = $prev ? (int) $prev->points_awarded : 0;

        // Get the auto-scored points from answers table
        $auto_points = (int) $wpdb->get_var( $wpdb->prepare(
            "SELECT points_awarded FROM {$wpdb->prefix}a11ytrivia_answers
             WHERE player_id = %d AND question_id = %d",
            $player_id, $question_id
        ) );

        // Upsert manual score record
        $existing = $wpdb->get_var( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_manual_scores
             WHERE player_id = %d AND question_id = %d",
            $player_id, $question_id
        ) );
        if ( $existing ) {
            $wpdb->update( $wpdb->prefix . 'a11ytrivia_manual_scores',
                array( 'is_correct' => $is_correct, 'points_awarded' => $points, 'game_id' => $game_id ),
                array( 'player_id' => $player_id, 'question_id' => $question_id )
            );
        } else {
            $wpdb->insert( $wpdb->prefix . 'a11ytrivia_manual_scores', array(
                'player_id'     => $player_id,
                'game_id'       => $game_id,
                'question_id'   => $question_id,
                'is_correct'    => $is_correct,
                'points_awarded'=> $points,
            ) );
        }

        // Adjust player score: remove previous override (or auto), add new
        $score_change = $points - ( $prev ? $prev_points : $auto_points );
        if ( $score_change !== 0 ) {
            $wpdb->query( $wpdb->prepare(
                "UPDATE {$wpdb->prefix}a11ytrivia_players
                 SET score = GREATEST(0, score + %d) WHERE id = %d",
                $score_change, $player_id
            ) );
        }

        // Update the answers row too so leaderboard reflects override
        $wpdb->update( $wpdb->prefix . 'a11ytrivia_answers',
            array( 'is_correct' => $is_correct, 'points_awarded' => $points ),
            array( 'player_id' => $player_id, 'question_id' => $question_id )
        );

        return true;
    }

    /**
     * Get poll results for a question in a game.
     * Returns array of { option, label, count, percent }
     */
    public static function poll_results( $game_id, $question_id, $question ) {
        global $wpdb;
        $options = array();
        foreach ( array( 'a', 'b', 'c', 'd' ) as $l ) {
            $val = $question->{ 'option_' . $l } ?? null;
            if ( $val ) $options[ $l ] = $val;
        }
        if ( ! $options ) return array();

        $total = (int) $wpdb->get_var( $wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_answers
             WHERE game_id = %d AND question_id = %d",
            $game_id, $question_id
        ) );

        $results = array();
        foreach ( $options as $l => $label ) {
            $count = (int) $wpdb->get_var( $wpdb->prepare(
                "SELECT COUNT(*) FROM {$wpdb->prefix}a11ytrivia_answers
                 WHERE game_id = %d AND question_id = %d AND choice = %s",
                $game_id, $question_id, $l
            ) );
            $results[] = array(
                'option'  => $l,
                'label'   => $label,
                'count'   => $count,
                'percent' => $total > 0 ? round( ( $count / $total ) * 100 ) : 0,
            );
        }
        return $results;
    }
}
