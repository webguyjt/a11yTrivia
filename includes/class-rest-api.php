<?php
defined( 'ABSPATH' ) || exit;

/**
 * A11yTrivia_REST_API  — v3
 *
 * Player endpoints (public):
 *   POST /register
 *   POST /answer
 *   GET  /game-state
 *
 * Host endpoints (admin + nonce):
 *   POST   /host/advance
 *   POST   /host/activate-game
 *   POST   /host/reset-game
 *   GET    /host/players
 *
 * Questions:
 *   GET    /host/questions
 *   POST   /host/question
 *   DELETE /host/question/{id}
 *   GET    /host/question-tags
 *
 * Quizzes:
 *   GET    /host/quizzes
 *   POST   /host/quiz
 *   DELETE /host/quiz/{id}
 *   GET    /host/quiz/{id}/questions
 *   POST   /host/quiz/{id}/questions          (add question)
 *   DELETE /host/quiz/{id}/questions/{qid}    (remove question)
 *   POST   /host/quiz/{id}/questions/{qid}/move
 *
 * Content:
 *   GET    /host/content
 *   POST   /host/content
 *   DELETE /host/content/{id}
 *
 * Games:
 *   GET    /host/games
 *   POST   /host/game
 *   DELETE /host/game/{id}
 *   GET    /host/game/{id}/items
 *   POST   /host/game/{id}/items              (add single item)
 *   POST   /host/game/{id}/items/set          (replace all items)
 *   DELETE /host/game/{id}/items/{item_id}
 *   POST   /host/game/{id}/load-quiz
 */
class A11yTrivia_REST_API {

    const NS     = 'a11ytrivia/v1';
    const COOKIE = 'a11ytrivia_player_token';

    public static function init() {
        add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
    }


    public static function register_routes() {
        $ns = self::NS;

        // Player
        register_rest_route( $ns, '/register',   array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'player_register' ),   'permission_callback' => '__return_true' ) );
        register_rest_route( $ns, '/answer',      array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'player_answer' ),     'permission_callback' => '__return_true' ) );
        register_rest_route( $ns, '/game-state',  array( 'methods' => 'GET',  'callback' => array( __CLASS__, 'player_game_state' ), 'permission_callback' => '__return_true' ) );

        // Host: game control
        register_rest_route( $ns, '/host/advance',         array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'host_advance' ),         'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/activate-game',   array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'host_activate_game' ),   'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/deactivate-game', array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'host_deactivate_game' ), 'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/reset-game',      array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'host_reset_game' ),      'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/players',         array( 'methods' => 'GET',  'callback' => array( __CLASS__, 'host_players' ),         'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/current-question', array( 'methods' => 'GET', 'callback' => array( __CLASS__, 'host_current_question' ), 'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/response-tracker', array( 'methods' => 'GET',  'callback' => array( __CLASS__, 'host_response_tracker' ), 'permission_callback' => array( __CLASS__, 'host_permission' ) ) );

        // Manual score review
        register_rest_route( $ns, '/host/review/(?P<game_id>\d+)/(?P<question_id>\d+)', array( 'methods' => 'GET',  'callback' => array( __CLASS__, 'host_review_list' ),  'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/review/score',                                   array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'host_review_score' ), 'permission_callback' => array( __CLASS__, 'host_permission' ) ) );

        // Question types list
        register_rest_route( $ns, '/host/manual-score', array( 'methods' => 'POST', 'callback' => array( __CLASS__, 'host_manual_score' ), 'permission_callback' => array( __CLASS__, 'host_permission' ) ) );

        // Questions

        // Categories

        // Quizzes

        // Content pages

        // Games
        register_rest_route( $ns, '/host/games',                                        array( 'methods' => 'GET',    'callback' => array( __CLASS__, 'game_list' ),        'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game',                                         array( 'methods' => 'POST',   'callback' => array( __CLASS__, 'game_save' ),        'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game/(?P<id>\d+)',                              array( 'methods' => 'DELETE', 'callback' => array( __CLASS__, 'game_delete' ),      'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game/(?P<id>\d+)/items',                       array( 'methods' => 'GET',    'callback' => array( __CLASS__, 'game_items' ),       'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game/(?P<id>\d+)/items',                       array( 'methods' => 'POST',   'callback' => array( __CLASS__, 'game_item_add' ),    'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game/(?P<id>\d+)/items/set',                   array( 'methods' => 'POST',   'callback' => array( __CLASS__, 'game_items_set' ),   'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game/(?P<id>\d+)/items/(?P<item_id>\d+)',      array( 'methods' => 'DELETE', 'callback' => array( __CLASS__, 'game_item_remove' ), 'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
        register_rest_route( $ns, '/host/game/(?P<id>\d+)/load-quiz',                   array( 'methods' => 'POST',   'callback' => array( __CLASS__, 'game_load_quiz' ),   'permission_callback' => array( __CLASS__, 'host_permission' ) ) );
    }

    // =========================================================================
    // Player handlers
    // =========================================================================

    public static function player_register( WP_REST_Request $req ) {
        global $wpdb;
        $name    = sanitize_text_field( $req->get_param( 'name' ) );
        $email   = sanitize_email( $req->get_param( 'email' ) );
        $game_id = A11yTrivia_Game_State::resolve_game_id( $req->get_param( 'game_id' ) );

        if ( ! is_email( $email ) ) {
            return new WP_Error( 'invalid_email', 'Please enter a valid email address.', array( 'status' => 400 ) );
        }
        if ( ! $game_id || ! A11yTrivia_Game_State::is_active( $game_id ) ) {
            return new WP_Error( 'no_game', 'This game is not running right now.', array( 'status' => 403 ) );
        }

        $state = A11yTrivia_Game_State::get( $game_id );
        if ( $state && $state->phase === 'finished' ) {
            return new WP_Error( 'game_finished', 'This game has ended.', array( 'status' => 403 ) );
        }

        $existing = $wpdb->get_row( $wpdb->prepare(
            "SELECT id, cookie_token FROM {$wpdb->prefix}a11ytrivia_players
             WHERE game_id = %d AND email = %s",
            $game_id, $email
        ) );

        if ( $existing ) {
            self::set_cookie( $existing->cookie_token, $game_id );
            return rest_ensure_response( array( 'status' => 'existing', 'player_id' => $existing->id, 'game_id' => $game_id ) );
        }

        $token = wp_generate_password( 32, false );
        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_players', array(
            'game_id'     => $game_id,
            'name'        => $name,
            'email'       => $email,
            'cookie_token'=> $token,
            'score'       => 0,
        ) );
        $player_id = $wpdb->insert_id;
        if ( ! $player_id ) {
            return new WP_Error( 'db_error', 'Could not register. Please try again.', array( 'status' => 500 ) );
        }

        // Bust game state cache — registered_count is part of cached base state
        A11yTrivia_Game_State::bust_cache( $game_id );

        self::set_cookie( $token, $game_id );
        return rest_ensure_response( array( 'status' => 'registered', 'player_id' => $player_id, 'game_id' => $game_id ) );
    }

    public static function player_answer( WP_REST_Request $req ) {
        global $wpdb;
        $player = self::player_from_cookie( $req->get_param( 'game_id' ) );
        if ( ! $player ) {
            return new WP_Error( 'not_registered', 'You are not registered for this game.', array( 'status' => 401 ) );
        }

        $state = A11yTrivia_Game_State::get( $player->game_id );
        if ( ! in_array( $state->phase, array( 'question', 'tiebreaker', 'poll' ), true ) ) {
            return new WP_Error( 'wrong_phase', 'No question is currently active.', array( 'status' => 409 ) );
        }

        if ( $state->phase === 'tiebreaker' ) {
            $tb_ids = array();
            foreach ( explode( ',', $state->tiebreaker_player_ids ?? '' ) as $id ) {
                $tb_ids[] = (int) $id;
            }
            if ( ! in_array( (int) $player->id, $tb_ids, true ) ) {
                return new WP_Error( 'not_in_tiebreaker', 'You are not in the tiebreaker.', array( 'status' => 403 ) );
            }
        }

        $question_id = $state->current_item_id;

        // Server-side timer check
        if ( $state->released_at ) {
            $qt       = $wpdb->get_row( $wpdb->prepare(
                "SELECT timer_seconds FROM {$wpdb->prefix}soc_question_bank WHERE id = %d", $question_id
            ) );
            $deadline = strtotime( $state->released_at ) + (int) $qt->timer_seconds;
            if ( time() > $deadline ) {
                return new WP_Error( 'time_expired', 'Time has expired.', array( 'status' => 409 ) );
            }
        }

        // Idempotency
        $already = $wpdb->get_var( $wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}a11ytrivia_answers WHERE player_id = %d AND question_id = %d",
            $player->id, $question_id
        ) );
        if ( $already ) return rest_ensure_response( array( 'status' => 'already_answered' ) );

        $q = $wpdb->get_row( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}soc_question_bank WHERE id = %d", $question_id
        ) );
        if ( ! $q ) return new WP_Error( 'not_found', 'Question not found.', array( 'status' => 404 ) );

        $type        = $q->question_type ?? 'multiple_choice';
        $choice      = null;
        $answer_text = null;

        if ( $type === 'multi_select' ) {
            $raw    = $req->get_param( 'choices' ) ?? array();
            $valid  = array_filter( (array) $raw, function( $c ) {
                return in_array( strtolower($c), array('a','b','c','d'), true );
            });
            $choice = implode( ',', array_map( 'strtolower', $valid ) );
        } elseif ( $type === 'slider' ) {
            $answer_text = (string) floatval( $req->get_param( 'value' ) ?? 0 );
        } elseif ( in_array( $type, array( 'short_answer', 'long_answer' ), true ) ) {
            $answer_text = sanitize_textarea_field( $req->get_param( 'answer_text' ) ?? '' );
            if ( ! trim( $answer_text ) ) {
                return new WP_Error( 'empty_answer', 'Answer cannot be empty.', array( 'status' => 400 ) );
            }
        } else {
            $choice = strtolower( sanitize_text_field( $req->get_param( 'choice' ) ?? '' ) );
            if ( $type !== 'poll' && ! in_array( $choice, array('a','b','c','d'), true ) ) {
                return new WP_Error( 'invalid_choice', 'Choice must be a, b, c or d.', array( 'status' => 400 ) );
            }
        }

        $scored = SOC_Question_Bank::score_answer( $q, $choice, $answer_text );

        $wpdb->insert( $wpdb->prefix . 'a11ytrivia_answers', array(
            'player_id'     => $player->id,
            'game_id'       => $player->game_id,
            'question_id'   => $question_id,
            'choice'        => $choice,
            'answer_text'   => $answer_text,
            'is_correct'    => $scored['is_correct'] ? 1 : 0,
            'points_awarded'=> $scored['points_awarded'],
        ) );

        if ( $scored['points_awarded'] > 0 ) {
            $wpdb->query( $wpdb->prepare(
                "UPDATE {$wpdb->prefix}a11ytrivia_players SET score = score + %d WHERE id = %d",
                $scored['points_awarded'], $player->id
            ) );
        }

        A11yTrivia_Game_State::bust_cache( $player->game_id );
        return rest_ensure_response( array(
            'status'       => 'recorded',
            'is_correct'   => (bool) $scored['is_correct'],
            'needs_review' => $scored['needs_review'],
        ) );
    }



    public static function player_game_state( WP_REST_Request $req ) {
        $game_id   = A11yTrivia_Game_State::resolve_game_id( $req->get_param( 'game_id' ) );
        $player    = self::player_from_cookie( $game_id );
        $player_id = $player ? $player->id : null;
        $data      = A11yTrivia_Game_State::get_for_player( $player_id, $game_id );

        if ( $player ) {
            $data['player'] = array(
                'id'    => $player->id,
                'name'  => $player->name,
                'score' => $player->score,
            );
        }

        return new WP_REST_Response( $data, 200, array(
            'Cache-Control' => 'no-store, no-cache, must-revalidate',
            'Pragma'        => 'no-cache',
        ) );
    }

    // =========================================================================
    // Host handlers
    // =========================================================================

    public static function host_advance( WP_REST_Request $req ) {
        $game_id = A11yTrivia_Game_State::resolve_game_id( $req->get_param( 'game_id' ) );
        if ( ! $game_id ) return new WP_Error( 'no_game', 'No game selected.', array( 'status' => 400 ) );
        $result = A11yTrivia_Game_State::advance( $game_id );
        return new WP_REST_Response( $result, $result['success'] ? 200 : 400 );
    }

    public static function host_activate_game( WP_REST_Request $req ) {
        $id = absint( $req->get_param( 'game_id' ) );
        if ( ! $id ) return new WP_Error( 'missing_id', 'game_id required.', array( 'status' => 400 ) );
        A11yTrivia_Game_Manager::activate_game( $id );
        return rest_ensure_response( array( 'status' => 'activated', 'game_id' => $id ) );
    }

    public static function host_deactivate_game( WP_REST_Request $req ) {
        $id = absint( $req->get_param( 'game_id' ) ) ?: A11yTrivia_Game_State::active_game_id();
        if ( ! $id ) return new WP_Error( 'no_game', 'No active game to deactivate.', array( 'status' => 400 ) );
        A11yTrivia_Game_Manager::deactivate_game( $id );
        return rest_ensure_response( array( 'status' => 'deactivated', 'game_id' => $id ) );
    }

    public static function host_reset_game( WP_REST_Request $req ) {
        $id = absint( $req->get_param( 'game_id' ) ) ?: A11yTrivia_Game_State::active_game_id();
        A11yTrivia_Installer::reset_game( $id );
        return rest_ensure_response( array( 'status' => 'reset', 'game_id' => $id ) );
    }

    /**
     * Full question + answer data for whatever the active game is currently showing.
     * Host only. The public /game-state hides the correct answer until reveal.
     */
    public static function host_current_question( WP_REST_Request $req ) {
        $game_id = A11yTrivia_Game_State::resolve_game_id( $req->get_param( 'game_id' ) );
        if ( ! $game_id ) return rest_ensure_response( array( 'question' => null ) );

        $state = A11yTrivia_Game_State::get( $game_id );
        if ( ! $state || $state->current_item_type !== 'question' || ! $state->current_item_id ) {
            return rest_ensure_response( array( 'question' => null ) );
        }

        $q = SOC_Question_Bank::get( $state->current_item_id );
        if ( ! $q ) return rest_ensure_response( array( 'question' => null ) );

        $type = $q->question_type ?: 'multiple_choice';
        $meta = $q->question_meta ? json_decode( $q->question_meta, true ) : array();
        if ( ! is_array( $meta ) ) $meta = array();

        $options = array();
        foreach ( array( 'a', 'b', 'c', 'd' ) as $l ) {
            $text = $q->{ 'option_' . $l };
            if ( $type === 'true_false' && $text === '' ) {
                $text = ( $l === 'a' ) ? 'True' : ( $l === 'b' ? 'False' : '' );
            }
            if ( $text !== '' ) $options[ $l ] = $text;
        }

        // Which option letters are correct, by type
        $correct = array();
        if ( in_array( $type, array( 'multiple_choice', 'true_false' ), true ) ) {
            $correct = array( $q->correct_option );
        } elseif ( $type === 'multi_select' ) {
            $correct = isset( $meta['correct_options'] ) ? array_values( $meta['correct_options'] ) : array();
        }

        $types = SOC_Question_Bank::TYPES;

        return rest_ensure_response( array( 'question' => array(
            'id'              => (int) $q->id,
            'type'            => $type,
            'type_label'      => isset( $types[ $type ] ) ? $types[ $type ] : $type,
            'question_text'   => $q->question_text,
            'options'         => $options,
            'correct_letters' => $correct,
            'slider'          => $type === 'slider' ? array(
                'min'       => isset( $meta['min'] )       ? $meta['min']       : 0,
                'max'       => isset( $meta['max'] )       ? $meta['max']       : 100,
                'correct'   => isset( $meta['correct'] )   ? $meta['correct']   : 0,
                'tolerance' => isset( $meta['tolerance'] ) ? $meta['tolerance'] : 0,
            ) : null,
            'text_answer'     => in_array( $type, array( 'short_answer', 'long_answer' ), true ) ? array(
                'correct' => isset( $meta['correct_text'] ) ? $meta['correct_text'] : '',
                'alts'    => isset( $meta['alt_answers'] ) ? array_values( $meta['alt_answers'] ) : array(),
            ) : null,
            'points'          => (int) $q->points,
            'timer_seconds'   => (int) $q->timer_seconds,
            'explanation'     => $q->has_explanation ? $q->explanation : '',
        ) ) );
    }

    public static function host_players( WP_REST_Request $req ) {
        global $wpdb;
        $game_id = A11yTrivia_Game_State::resolve_game_id( $req->get_param( 'game_id' ) );
        $players = $wpdb->get_results( $wpdb->prepare(
            "SELECT p.id, p.name, p.email, p.score, p.registered_at,
                    COUNT(a.id) as questions_answered
             FROM {$wpdb->prefix}a11ytrivia_players p
             LEFT JOIN {$wpdb->prefix}a11ytrivia_answers a ON a.player_id = p.id
             WHERE p.game_id = %d GROUP BY p.id ORDER BY p.score DESC",
            $game_id
        ) );
        return rest_ensure_response( array( 'players' => $players, 'count' => count( $players ) ) );
    }

    public static function host_response_tracker( WP_REST_Request $req ) {
        $game_id = A11yTrivia_Game_State::resolve_game_id( $req->get_param( 'game_id' ) );
        if ( ! $game_id ) return rest_ensure_response( array( 'registered' => 0, 'questions' => array(), 'phase' => 'no_game' ) );
        return rest_ensure_response( A11yTrivia_Game_State::get_response_tracker( $game_id ) );
    }

    // ---- Questions ----------------------------------------------------------






    // ---- Categories ---------------------------------------------------------




    // ---- Quizzes ------------------------------------------------------------








    // ---- Content ------------------------------------------------------------




    // ---- Games --------------------------------------------------------------

    public static function game_list( WP_REST_Request $req ) {
        return rest_ensure_response( array( 'games' => A11yTrivia_Game_Manager::get_all() ) );
    }

    public static function game_save( WP_REST_Request $req ) {
        $id    = absint( $req->get_param( 'id' ) );
        $saved = A11yTrivia_Game_Manager::save_game( $req->get_params(), $id );
        if ( is_wp_error( $saved ) ) {
            return new WP_Error( $saved->get_error_code(), $saved->get_error_message(), array( 'status' => 400 ) );
        }
        return rest_ensure_response( array( 'status' => $id ? 'updated' : 'created', 'id' => $saved ) );
    }

    public static function game_delete( WP_REST_Request $req ) {
        A11yTrivia_Game_Manager::delete_game( absint( $req->get_param( 'id' ) ) );
        return rest_ensure_response( array( 'status' => 'deleted' ) );
    }

    public static function game_items( WP_REST_Request $req ) {
        $items = A11yTrivia_Game_Manager::get_items( absint( $req->get_param( 'id' ) ) );
        return rest_ensure_response( array( 'items' => $items ) );
    }

    public static function game_item_add( WP_REST_Request $req ) {
        $id   = A11yTrivia_Game_Manager::add_item(
            absint( $req->get_param( 'id' ) ),
            sanitize_text_field( $req->get_param( 'item_type' ) ),
            absint( $req->get_param( 'item_id' ) )
        );
        return rest_ensure_response( array( 'status' => 'added', 'id' => $id ) );
    }

    public static function game_items_set( WP_REST_Request $req ) {
        A11yTrivia_Game_Manager::set_items(
            absint( $req->get_param( 'id' ) ),
            (array) $req->get_param( 'items' )
        );
        return rest_ensure_response( array( 'status' => 'saved' ) );
    }

    public static function game_item_remove( WP_REST_Request $req ) {
        A11yTrivia_Game_Manager::remove_item( absint( $req->get_param( 'item_id' ) ) );
        return rest_ensure_response( array( 'status' => 'removed' ) );
    }

    public static function game_load_quiz( WP_REST_Request $req ) {
        $count = A11yTrivia_Game_Manager::load_quiz(
            absint( $req->get_param( 'id' ) ),
            absint( $req->get_param( 'quiz_id' ) ),
            (bool) $req->get_param( 'append' )
        );
        return rest_ensure_response( array( 'status' => 'loaded', 'count' => $count ) );
    }

    // =========================================================================
    // Auth / cookie helpers
    // =========================================================================

    public static function host_permission( WP_REST_Request $req ) {
        if ( ! current_user_can( 'manage_options' ) ) {
            return new WP_Error( 'forbidden', 'Admin access required.', array( 'status' => 403 ) );
        }
        // Accept nonce from header (standard) OR query param (fallback for hosts
        // that strip custom headers via WAF/security plugins)
        $nonce = $req->get_header( 'X-WP-Nonce' );
        if ( ! $nonce ) {
            $nonce = $req->get_param( '_wpnonce' );
        }
        if ( ! $nonce || ! wp_verify_nonce( $nonce, 'wp_rest' ) ) {
            return new WP_Error( 'invalid_nonce', 'Security check failed.', array( 'status' => 403 ) );
        }
        return true;
    }

    /**
     * Each game has its own cookie, so one browser can play in several games.
     */
    private static function cookie_name( $game_id ) {
        return self::COOKIE . '_' . absint( $game_id );
    }

    private static function player_from_cookie( $game_id = 0 ) {
        global $wpdb;
        $game_id = A11yTrivia_Game_State::resolve_game_id( $game_id );
        if ( ! $game_id ) return null;
        $name  = self::cookie_name( $game_id );
        $token = isset( $_COOKIE[ $name ] ) ? sanitize_text_field( $_COOKIE[ $name ] ) : null;
        if ( ! $token ) return null;
        return $wpdb->get_row( $wpdb->prepare(
            "SELECT * FROM {$wpdb->prefix}a11ytrivia_players WHERE cookie_token = %s AND game_id = %d",
            $token, $game_id
        ) );
    }

    private static function set_cookie( $token, $game_id ) {
        setcookie( self::cookie_name( $game_id ), $token, array(
            'expires'  => time() + DAY_IN_SECONDS,
            'path'     => '/',
            'secure'   => is_ssl(),
            'httponly' => true,
            'samesite' => 'Lax',
        ) );
    }

    public static function host_review_list( WP_REST_Request $req ) {
        $game_id     = absint( $req->get_param( 'game_id' ) );
        $question_id = absint( $req->get_param( 'question_id' ) );
        $reviews     = A11yTrivia_Results::get_pending_reviews( $game_id, $question_id );
        return rest_ensure_response( array( 'reviews' => $reviews ) );
    }

    public static function host_review_score( WP_REST_Request $req ) {
        $game_id     = absint( $req->get_param( 'game_id' ) );
        $player_id   = absint( $req->get_param( 'player_id' ) );
        $question_id = absint( $req->get_param( 'question_id' ) );
        $is_correct  = (bool) $req->get_param( 'is_correct' );
        $points      = absint( $req->get_param( 'points' ) );

        A11yTrivia_Results::apply_manual_score( $game_id, $player_id, $question_id, $is_correct, $points );
        A11yTrivia_Game_State::bust_cache( $game_id );
        return rest_ensure_response( array( 'status' => 'scored' ) );
    }

}