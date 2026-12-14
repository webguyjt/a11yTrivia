<?php
defined( 'ABSPATH' ) || exit;

class A11yTrivia_Installer {

    private static function schema() {
        global $wpdb;
        $charset = $wpdb->get_charset_collate();
        $p       = $wpdb->prefix;

        return array(
            'a11ytrivia_games' => array(
                'sql' =>
                    "CREATE TABLE {$p}a11ytrivia_games (
                        id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                        title      VARCHAR(255)    NOT NULL,
                        status     VARCHAR(20)     NOT NULL DEFAULT 'draft',
                        created_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (id),
                        KEY status (status)
                    ) $charset",
                'columns' => array(
                    'id'        => 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
                    'title'     => 'VARCHAR(255) NOT NULL',
                    'status'    => "VARCHAR(20) NOT NULL DEFAULT 'draft'",
                    'created_at'=> 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP',
                ),
                'after' => array(),
            ),
            'a11ytrivia_game_items' => array(
                'sql' =>
                    "CREATE TABLE {$p}a11ytrivia_game_items (
                        id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                        game_id   BIGINT UNSIGNED NOT NULL,
                        item_type VARCHAR(20)     NOT NULL,
                        item_id   BIGINT UNSIGNED NOT NULL,
                        position  SMALLINT        NOT NULL DEFAULT 0,
                        PRIMARY KEY (id),
                        KEY game_position (game_id, position)
                    ) $charset",
                'columns' => array(
                    'id'       => 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
                    'game_id'  => 'BIGINT UNSIGNED NOT NULL',
                    'item_type'=> 'VARCHAR(20) NOT NULL',
                    'item_id'  => 'BIGINT UNSIGNED NOT NULL',
                    'position' => 'SMALLINT NOT NULL DEFAULT 0',
                ),
                'after' => array(),
            ),
            'a11ytrivia_players' => array(
                'sql' =>
                    "CREATE TABLE {$p}a11ytrivia_players (
                        id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                        game_id       BIGINT UNSIGNED NOT NULL,
                        name          VARCHAR(100)    NOT NULL,
                        email         VARCHAR(200)    NOT NULL,
                        cookie_token  VARCHAR(64)     NOT NULL,
                        score         INT             NOT NULL DEFAULT 0,
                        registered_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (id),
                        KEY game_id (game_id),
                        KEY cookie_token (cookie_token)
                    ) $charset",
                'columns' => array(
                    'id'           => 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
                    'game_id'      => 'BIGINT UNSIGNED NOT NULL',
                    'name'         => 'VARCHAR(100) NOT NULL',
                    'email'        => 'VARCHAR(200) NOT NULL',
                    'cookie_token' => 'VARCHAR(64) NOT NULL',
                    'score'        => 'INT NOT NULL DEFAULT 0',
                    'registered_at'=> 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP',
                ),
                'after' => array(
                    'game_id' => 'id',
                ),
            ),
            'a11ytrivia_answers' => array(
                'sql' =>
                    "CREATE TABLE {$p}a11ytrivia_answers (
                        id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                        player_id      BIGINT UNSIGNED NOT NULL,
                        game_id        BIGINT UNSIGNED NOT NULL,
                        question_id    BIGINT UNSIGNED NOT NULL,
                        choice         VARCHAR(10),
                        is_correct     TINYINT(1)      NOT NULL DEFAULT 0,
                        points_awarded SMALLINT        NOT NULL DEFAULT 0,
                        answer_text    TEXT,
                        answered_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (id),
                        UNIQUE KEY player_question (player_id, question_id),
                        KEY game_id (game_id)
                    ) $charset",
                'columns' => array(
                    'id'            => 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
                    'player_id'     => 'BIGINT UNSIGNED NOT NULL',
                    'game_id'       => 'BIGINT UNSIGNED NOT NULL',
                    'question_id'   => 'BIGINT UNSIGNED NOT NULL',
                    'choice'        => 'VARCHAR(10)',
                    'is_correct'    => 'TINYINT(1) NOT NULL DEFAULT 0',
                    'points_awarded'=> 'SMALLINT NOT NULL DEFAULT 0',
                    'answer_text'   => 'TEXT',
                    'answered_at'   => 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP',
                ),
                'after' => array(
                    'game_id'     => 'player_id',
                    'answer_text' => 'points_awarded',
                ),
            ),
            'a11ytrivia_manual_scores' => array(
                'sql' =>
                    "CREATE TABLE {$p}a11ytrivia_manual_scores (
                        id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                        player_id      BIGINT UNSIGNED NOT NULL,
                        game_id        BIGINT UNSIGNED NOT NULL,
                        question_id    BIGINT UNSIGNED NOT NULL,
                        is_correct     TINYINT(1)      NOT NULL DEFAULT 0,
                        points_awarded SMALLINT        NOT NULL DEFAULT 0,
                        reviewed_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        PRIMARY KEY (id),
                        UNIQUE KEY player_question (player_id, question_id),
                        KEY game_id (game_id)
                    ) $charset",
                'columns' => array(
                    'id'            => 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
                    'player_id'     => 'BIGINT UNSIGNED NOT NULL',
                    'game_id'       => 'BIGINT UNSIGNED NOT NULL',
                    'question_id'   => 'BIGINT UNSIGNED NOT NULL',
                    'is_correct'    => 'TINYINT(1) NOT NULL DEFAULT 0',
                    'points_awarded'=> 'SMALLINT NOT NULL DEFAULT 0',
                    'reviewed_at'   => 'DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP',
                ),
                'after' => array(
                    'game_id'       => 'player_id',
                    'question_id'   => 'game_id',
                ),
            ),
            'a11ytrivia_game_state' => array(
                'sql' =>
                    "CREATE TABLE {$p}a11ytrivia_game_state (
                        id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                        game_id               BIGINT UNSIGNED NOT NULL,
                        phase                 VARCHAR(20)     NOT NULL DEFAULT 'lobby',
                        current_item_position SMALLINT        NOT NULL DEFAULT 0,
                        current_item_type     VARCHAR(20)     NOT NULL DEFAULT '',
                        current_item_id       BIGINT UNSIGNED,
                        released_at           DATETIME,
                        tiebreaker_player_ids TEXT,
                        PRIMARY KEY (id),
                        UNIQUE KEY game_id (game_id)
                    ) $charset",
                'columns' => array(
                    'id'                    => 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT',
                    'game_id'               => 'BIGINT UNSIGNED NOT NULL',
                    'phase'                 => "VARCHAR(20) NOT NULL DEFAULT 'lobby'",
                    'current_item_position' => 'SMALLINT NOT NULL DEFAULT 0',
                    'current_item_type'     => "VARCHAR(20) NOT NULL DEFAULT ''",
                    'current_item_id'       => 'BIGINT UNSIGNED',
                    'released_at'           => 'DATETIME',
                    'tiebreaker_player_ids' => 'TEXT',
                ),
                'after' => array(
                    'game_id'               => 'id',
                    'phase'                 => 'game_id',
                    'current_item_position' => 'phase',
                    'current_item_type'     => 'current_item_position',
                    'current_item_id'       => 'current_item_type',
                    'released_at'           => 'current_item_id',
                    'tiebreaker_player_ids' => 'released_at',
                ),
            ),
        );
    }

    /**
     * Create missing tables and add missing columns. Cheap to call: it only
     * does real work when the stored version differs from the code version.
     */
    public static function maybe_install( $force = false ) {
        if ( ! $force && get_option( 'a11ytrivia_db_version' ) === A11YTRIVIA_VERSION ) return;
        self::create_tables();
        // Only remember the install as done if every table is really there,
        // so a failed CREATE is retried on the next request.
        if ( self::all_tables_exist() ) update_option( 'a11ytrivia_db_version', A11YTRIVIA_VERSION );
    }

    private static function all_tables_exist() {
        global $wpdb;
        foreach ( array_keys( self::schema() ) as $table_key ) {
            $full = $wpdb->prefix . $table_key;
            if ( $wpdb->get_var( "SHOW TABLES LIKE '$full'" ) !== $full ) return false;
        }
        return true;
    }

    public static function create_tables() {
        global $wpdb;
        foreach ( self::schema() as $table_key => $def ) {
            $full   = $wpdb->prefix . $table_key;
            $exists = $wpdb->get_var( "SHOW TABLES LIKE '$full'" ) === $full;
            if ( ! $exists ) {
                $wpdb->query( $def['sql'] );
            } else {
                self::upgrade_table( $full, $def['columns'], $def['after'] );
            }
        }
        self::widen_choice_column();
    }

    /**
     * Earlier builds stored an answer's choice in CHAR(1), which cannot hold a
     * multi-select answer such as "a,c". Widen it on existing installs.
     */
    private static function widen_choice_column() {
        global $wpdb;
        $table = $wpdb->prefix . 'a11ytrivia_answers';
        $col   = $wpdb->get_row( "SHOW COLUMNS FROM $table LIKE 'choice'" );
        if ( $col && isset( $col->Type ) && stripos( $col->Type, 'char(1)' ) === 0 ) {
            $wpdb->query( "ALTER TABLE $table MODIFY `choice` VARCHAR(10) NULL" );
        }
    }

    private static function upgrade_table( $full_table, array $expected_columns, array $after_map ) {
        global $wpdb;
        $actual = $wpdb->get_col( "SHOW COLUMNS FROM $full_table" );
        foreach ( $expected_columns as $col => $definition ) {
            if ( in_array( $col, $actual, true ) ) continue;
            $after = isset( $after_map[ $col ] ) ? ' AFTER `' . $after_map[ $col ] . '`' : '';
            $wpdb->query( "ALTER TABLE $full_table ADD COLUMN `$col` $definition$after" );
            $actual[] = $col;
        }
    }

    public static function activate() {
        self::maybe_install( true );
    }

    public static function deactivate() {}

    // Reset a game (clears players, answers, state; keeps the setup)
    public static function reset_game( $game_id ) {
        global $wpdb;
        $game_id = absint( $game_id );

        // Bust the state cache before wiping data
        A11yTrivia_Game_State::bust_cache( $game_id );

        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_players',    array( 'game_id' => $game_id ) );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_answers',    array( 'game_id' => $game_id ) );
        $wpdb->delete( $wpdb->prefix . 'a11ytrivia_game_state', array( 'game_id' => $game_id ) );

        $wpdb->update(
            $wpdb->prefix . 'a11ytrivia_games',
            array( 'status' => 'draft' ),
            array( 'id'     => $game_id )
        );
    }
}
