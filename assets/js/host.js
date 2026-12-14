/**
 * a11yTrivia — Game admin (dashboard and games)
 */
( function () {
    'use strict';

    var API   = (window.TriviaHost && window.TriviaHost.api)          || '/wp-json/a11ytrivia/v1';
    var NONCE = (window.TriviaHost && window.TriviaHost.nonce)        || '';
    var PAGE  = (window.TriviaHost && window.TriviaHost.current_page) || '';
    var CORE  = (window.TriviaHost && window.TriviaHost.core_api) || '/wp-json/soc/v1';

    // -------------------------------------------------------------------------
    // Shared utilities
    // -------------------------------------------------------------------------
    async function hFetch( url, options ) {
        options = options || {};
        // Append nonce as query param fallback for hosts that strip custom headers
        var separator = url.indexOf('?') === -1 ? '?' : '&';
        var fetchUrl  = url + separator + '_wpnonce=' + encodeURIComponent(NONCE);
        var res = await fetch( fetchUrl, Object.assign( {
            headers    : { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-WP-Nonce': NONCE },
            credentials: 'same-origin',
        }, options ) );
        var json = await res.json();
        if ( ! res.ok ) throw new Error( json.message || 'Request failed (' + res.status + ')' );
        return json;
    }

    function escH( s ) {
        return String( s || '' )
            .replace( /&/g, '&amp;' ).replace( /</g, '&lt;' )
            .replace( />/g, '&gt;' ).replace( /"/g, '&quot;' );
    }

    var noticeTimer;
    function showNotice( msg, type ) {
        var el = document.getElementById( 'trivia-notice' );
        if ( ! el ) return;
        el.textContent   = msg;
        el.className     = 'trivia-host-notice trivia-host-notice--' + ( type || 'info' );
        el.style.display = 'block';
        clearTimeout( noticeTimer );
        noticeTimer = setTimeout( function () { el.style.display = 'none'; }, 4000 );
    }

    // =========================================================================
    // MODULE: Dashboard
    // =========================================================================
    function initDashboard() {
        var advanceInFlight = false;

        var PHASE_META = {
            lobby      : { label: 'Start — release first item',     desc: 'Sends players to the first item in the sequence.' },
            content    : { label: 'Dismiss content & continue',     desc: 'Moves everyone past this content page.' },
            question   : { label: 'Close question & reveal answer', desc: 'Locks answers and shows the correct answer.' },
            reveal     : { label: 'Continue →',                     desc: 'Moves to explanation or waiting screen.' },
            explanation: { label: 'Continue →',                     desc: 'Moves to the waiting screen.' },
            interstitial:{ label: 'Next item →',                    desc: 'Advances to the next item in the sequence.' },
            manual_review:{ label: 'Finish review & continue',       desc: 'Apply scores and move to next item.' },
            poll_results :{ label: 'Continue →',                     desc: 'Moves past the poll results.' },
            leaderboard: { label: 'Continue →',                     desc: 'Moves to the next item or ends the game.' },
            tiebreaker : { label: 'Close tiebreaker & reveal',      desc: 'Locks tiebreaker answers.' },
            tb_reveal  : { label: 'Show final results',             desc: 'Ends the game and shows final standings.' },
            finished   : { label: 'Game finished',                  desc: 'Reset or activate a new game to play again.' },
            no_game    : { label: 'No active game',                 desc: 'Go to Games to activate a game.' },
        };

        function pollAll() {
            pollState();
            pollPlayers();
        }

        async function pollState() {
            try {
                var data = await hFetch( API + '/game-state' );
                lastHostPhase = data.phase; // captured for adaptive scheduling
                renderAdvanceButton( data.phase, data.current_position, data.total_items );
                var phaseEl = document.getElementById( 'trivia-status-phase-bar' );
                if ( phaseEl ) {
                    phaseEl.textContent = formatPhase( data.phase );
                    phaseEl.className   = 'trivia-phase-badge trivia-phase-badge--' + data.phase;
                }
                var progEl = document.getElementById( 'trivia-status-progress' );
                if ( progEl ) {
                    progEl.textContent = ( data.phase === 'lobby' || data.phase === 'finished' || data.phase === 'no_game' )
                        ? '—' : 'Item ' + ( data.current_position + 1 ) + ' of ' + data.total_items;
                }
                // Show/hide manual review panel
                renderManualReview(data);
            } catch (e) {}
        }

        async function renderManualReview(data) {
            var panel = document.getElementById('trivia-manual-review-panel');
            if (!panel) return;
            var answers = data.review_answers;
            var q       = data.question;
            if (!answers || !q) { panel.style.display='none'; return; }
            panel.style.display = '';
            var meta = {};
            try { if (q.question_meta) meta = JSON.parse(q.question_meta); } catch(e) {}
            var correct = meta.correct_text || '';
            var html = '<p style="font-size:.85rem;color:#50575e;margin:0 0 .5rem;">' +
                '<strong>Question:</strong> '+escH(q.question_text)+'</p>' +
                (correct ? '<p style="font-size:.8rem;background:#ecfdf5;padding:.35rem .6rem;border-radius:4px;margin:0 0 .75rem;">Auto-match answer: <strong>'+escH(correct)+'</strong></p>' : '') +
                '<table class="widefat striped" style="font-size:.82rem;"><thead><tr>' +
                '<th>Player</th><th>Answer</th><th>Auto</th><th>Points</th><th>Mark</th>' +
                '</tr></thead><tbody>' +
                answers.map(function(a){
                    var autoIcon = a.is_correct ? '✓' : (a.answer_text ? '✗' : '—');
                    var autoCls  = a.is_correct ? 'color:#065f46' : 'color:#991b1b';
                    return '<tr data-player="'+a.player_id+'">' +
                        '<td>'+escH(a.player_name)+'</td>' +
                        '<td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;">'+escH(a.answer_text||'(no answer)')+'</td>' +
                        '<td style="'+autoCls+'">'+autoIcon+'</td>' +
                        '<td><input type="number" class="trivia-review-pts small-text" value="'+a.final_points+'" min="0" style="width:4rem;"></td>' +
                        '<td style="white-space:nowrap;">' +
                            '<button class="button button-small trivia-review-correct" data-pid="'+a.player_id+'" style="color:#065f46;border-color:#065f46;">✓</button> ' +
                            '<button class="button button-small trivia-review-wrong"   data-pid="'+a.player_id+'" style="color:#991b1b;border-color:#991b1b;">✗</button>' +
                        '</td></tr>';
                }).join('') + '</tbody></table>';
            document.getElementById('trivia-review-body').innerHTML = html;

            var gameId = data.question ? null : null;
            var qId    = q ? q.id : null;

            panel.querySelectorAll('.trivia-review-correct').forEach(function(btn){
                btn.addEventListener('click', async function(){
                    var row = btn.closest('tr');
                    var pts = parseInt(row.querySelector('.trivia-review-pts').value,10)||0;
                    await saveReview(btn.dataset.pid, qId, true, pts);
                    row.style.background='#ecfdf5';
                });
            });
            panel.querySelectorAll('.trivia-review-wrong').forEach(function(btn){
                btn.addEventListener('click', async function(){
                    var row = btn.closest('tr');
                    await saveReview(btn.dataset.pid, qId, false, 0);
                    row.querySelector('.trivia-review-pts').value = 0;
                    row.style.background='#fef2f2';
                });
            });
        }

        async function saveReview(playerId, questionId, isCorrect, points) {
            try {
                await hFetch(API+'/host/manual-score',{method:'POST',body:JSON.stringify({
                    question_id: questionId,
                    player_id  : parseInt(playerId,10),
                    is_correct : isCorrect ? 1 : 0,
                    points     : points,
                })});
            } catch(e) { showNotice('Could not save score: '+e.message,'error'); }
        }

        async function pollPlayers() {
            try {
                var data = await hFetch( API + '/host/players' );
                renderRoster( data.players || [] );
                var cnt = document.getElementById( 'trivia-player-count' );
                if ( cnt ) cnt.textContent = data.count || 0;
            } catch (e) {}
        }

        function renderAdvanceButton( phase, pos, total ) {
            var btn  = document.getElementById( 'trivia-advance-btn' );
            var desc = document.getElementById( 'trivia-advance-desc' );
            if ( ! btn ) return;
            var meta  = PHASE_META[ phase ] || { label: 'Advance', desc: '' };
            var label = meta.label;
            // For interstitial and leaderboard, show context-aware label
            if ( (phase === 'interstitial' || phase === 'leaderboard') && total ) {
                label = ( pos + 1 < total ) ? 'Next item →' : 'End game';
            }
            btn.textContent = label;
            btn.disabled    = ( phase === 'finished' || phase === 'no_game' || advanceInFlight );
            if ( desc ) desc.textContent = meta.desc;
        }

        function renderRoster( players ) {
            var tbody = document.getElementById( 'trivia-roster-body' );
            if ( ! tbody ) return;
            if ( ! players.length ) {
                tbody.innerHTML = '<tr><td colspan="5" class="trivia-host-empty">No players yet.</td></tr>';
                return;
            }
            tbody.innerHTML = players.map( function ( p, i ) {
                return '<tr><td>' + (i+1) + '</td><td>' + escH(p.name) + '</td>' +
                    '<td>' + escH(p.email) + '</td><td>' + p.score + '</td>' +
                    '<td>' + (p.questions_answered||0) + '</td></tr>';
            } ).join('');
        }

        function formatPhase( phase ) {
            var map = { lobby:'Lobby', content:'Content page', question:'Question live',
                reveal:'Answer revealed', explanation:'Explanation',
                interstitial:'Between items',
                manual_review:'Review answers',
                poll_results:'Poll results',
                leaderboard:'Leaderboard', tiebreaker:'Sudden death',
                tb_reveal:'Tiebreaker revealed', finished:'Finished', no_game:'No game' };
            return map[phase] || phase;
        }

        var advBtn = document.getElementById( 'trivia-advance-btn' );
        if ( advBtn ) {
            advBtn.addEventListener( 'click', async function () {
                if ( advanceInFlight ) return;
                advanceInFlight = true;
                advBtn.disabled    = true;
                advBtn.textContent = 'Releasing…';
                try {
                    var r = await hFetch( API + '/host/advance', { method: 'POST' } );
                    if ( !r.success ) showNotice( r.message, 'error' );
                    pollAll();
                } catch (e) { showNotice( e.message || 'Could not advance.', 'error' ); }
                finally { advanceInFlight = false; }
            } );
        }

        var resetBtn = document.getElementById( 'trivia-reset-btn' );
        if ( resetBtn ) {
            resetBtn.addEventListener( 'click', async function () {
                if ( !confirm('Reset the game? This clears all players and answers.') ) return;
                try {
                    await hFetch( API + '/host/reset-game', { method: 'POST' } );
                    showNotice( 'Game reset.', 'success' );
                    pollAll();
                } catch (e) { showNotice( e.message, 'error' ); }
            } );
        }

        var deactivateBtn = document.getElementById('trivia-deactivate-btn');
        if ( deactivateBtn ) {
            deactivateBtn.addEventListener( 'click', async function () {
                if ( !confirm('Deactivate this game? Players of this game will see that it is not running. Player data is kept intact.') ) return;
                try {
                    await hFetch( API + '/host/deactivate-game', { method: 'POST', body: JSON.stringify({ game_id: (window.TriviaHost && TriviaHost.active_game) || 0 }) } );
                    showNotice( 'Game deactivated.', 'success' );
                    pollAll();
                } catch (e) { showNotice( e.message, 'error' ); }
            } );
        }

        // Adaptive host polling — same phase-based logic as player.
        // Host needs faster updates during active question (close button),
        // slower is fine during stable display phases.
        var HOST_INTERVALS = {
            no_game     : 5000,
            lobby       : 3000,
            question    : 2000,
            tiebreaker  : 2000,
            reveal      : 3000,
            explanation : 3000,
            interstitial: 3000,
            content     : 3000,
            leaderboard : 3000,
            tb_reveal   : 3000,
            finished    : 8000,
            __default__ : 3000,
        };

        var hostPollTimer    = null;
        var trackerPollTimer = null;
        var lastHostPhase    = null;

        function scheduleHostPoll(phase) {
            clearTimeout(hostPollTimer);
            var ms = HOST_INTERVALS[phase] || HOST_INTERVALS['__default__'];
            hostPollTimer = setTimeout(runHostPoll, ms);
        }

        function scheduleTrackerPoll(phase) {
            clearTimeout(trackerPollTimer);
            // Tracker only matters during question phases — slow otherwise
            var ms = (phase === 'question' || phase === 'tiebreaker') ? 2000 : 4000;
            trackerPollTimer = setTimeout(runTrackerPoll, ms);
        }

        async function runHostPoll() {
            await pollAll();
            scheduleHostPoll(lastHostPhase);
        }

        async function runTrackerPoll() {
            await pollTracker();
            scheduleTrackerPoll(lastHostPhase);
        }

        pollAll();
        scheduleHostPoll(null);

        // Response tracker
        async function pollTracker() {
            try {
                var data = await hFetch(API + '/host/response-tracker');
                renderTracker(data);
            } catch(e) {}
        }

        function renderTracker(data) {
            var el  = document.getElementById('trivia-tracker-list');
            var reg = document.getElementById('trivia-tracker-reg');
            if (!el) return;
            var questions = data.questions || [];
            if (reg) reg.textContent = (data.registered || 0) + ' registered';
            if (!questions.length) {
                el.innerHTML = '<p class="trivia-host-empty" style="padding:1rem;">No questions in this game yet.</p>';
                return;
            }
            var html = '<table class="widefat" style="border:none;"><thead><tr>' +
                '<th style="width:2rem;">#</th><th>Question</th>' +
                '<th style="width:6rem;text-align:center;">Registered</th>' +
                '<th style="width:6rem;text-align:center;">Answered</th>' +
                '<th style="width:5rem;"></th>' +
                '</tr></thead><tbody>';
            questions.forEach(function(q) {
                var pct  = q.registered > 0 ? Math.round((q.answered/q.registered)*100) : 0;
                var rowCls = q.is_current ? ' class="trivia-tracker-row--active"' : '';
                html += '<tr'+rowCls+'>' +
                    '<td style="font-weight:700;color:#6b7280;">'+(q.position+1)+'</td>' +
                    '<td class="trivia-col-q-text">'+escH(q.question_text)+'</td>' +
                    '<td style="text-align:center;">'+q.registered+'</td>' +
                    '<td style="text-align:center;">' +
                        '<div style="display:flex;align-items:center;gap:.4rem;justify-content:center;">' +
                        '<div style="width:48px;height:6px;background:#e5e7eb;border-radius:999px;overflow:hidden;">' +
                        '<div style="width:'+pct+'%;height:100%;background:'+(pct===100?'#059669':'#2563eb')+';border-radius:999px;"></div>' +
                        '</div>'+q.answered+
                        '</div>' +
                    '</td>' +
                    '<td>'+(q.can_close ? '<button class="button button-small trivia-tracker-close" data-pos="'+q.position+'">Close</button>' : '')+'</td>' +
                    '</tr>';
            });
            html += '</tbody></table>';
            el.innerHTML = html;

            el.querySelectorAll('.trivia-tracker-close').forEach(function(btn) {
                btn.addEventListener('click', async function() {
                    if (!confirm('Close this question now and reveal the answer?')) return;
                    try {
                        await hFetch(API + '/host/advance', {method:'POST'});
                        showNotice('Question closed.', 'success');
                        pollAll();
                        pollTracker();
                    } catch(e) { showNotice(e.message,'error'); }
                });
            });
        }

        pollTracker();
        scheduleTrackerPoll(null);
    }
    // =========================================================================
    // MODULE: Games
    // =========================================================================
    function initGames() {
        var activeBuilderGameId = null;
        var currentItems = [];
        var dragSrcId = null; // item id being dragged

        // Admin page URLs for preview/simulation — no shortcode dependency
        function getAdminUrl() {
            return (window.TriviaHost && window.TriviaHost.ajaxurl)
                ? window.TriviaHost.ajaxurl.replace('admin-ajax.php', 'admin.php')
                : '/wp-admin/admin.php';
        }

        function launchPreview(gameId) {
            var url = getAdminUrl() + '?page=a11ytrivia-preview-tab&game_id=' + gameId;
            window.open(url, '_blank');
        }

        function launchPresenter(gameId) {
            var url = getAdminUrl() + '?page=a11ytrivia-presenter&game_id=' + gameId;
            window.open(url, '_blank');
        }

        // ---- Simulation state ----
        var simRunning  = false;
        var simGameId   = 0;
        var simPlayers  = [];

        var DIFF_LABELS_SIM = { very_easy:'Very Easy', easy:'Easy', medium:'Medium', hard:'Hard', very_hard:'Very Hard' };

        function openSimModal(gameId) {
            // Remove existing panel if any
            var existing = document.getElementById('trivia-sim-inline');
            if (existing) existing.remove();

            // Show config panel below the game list
            var panel = document.createElement('div');
            panel.id = 'trivia-sim-inline';
            panel.className = 'trivia-host-panel';
            panel.style.marginTop = '1.5rem';
            panel.innerHTML =
                '<div class="trivia-host-panel__header">' +
                    '<h2>Simulation: <span id="sim-game-title">Game #' + gameId + '</span></h2>' +
                    '<button type="button" id="sim-close-config" class="button">&#10005;</button>' +
                '</div>' +
                '<div class="trivia-host-panel__body">' +
                    '<p class="description">Creates a shadow copy of the game with fake players. Runs entirely in this panel — your live game is unaffected. Shadow game is deleted when finished or stopped.</p>' +
                    '<div style="display:flex;gap:1.5rem;flex-wrap:wrap;margin-bottom:1rem;">' +
                        '<div class="trivia-host-field" style="margin:0">' +
                            '<label for="sim-players">Fake players</label>' +
                            '<input type="number" id="sim-players" value="5" min="1" max="100" class="small-text">' +
                        '</div>' +
                        '<div class="trivia-host-field" style="margin:0">' +
                            '<label for="sim-speed">Answer speed</label>' +
                            '<select id="sim-speed" class="regular-text">' +
                                '<option value="3">Fast (3s)</option>' +
                                '<option value="10" selected>Normal (10s)</option>' +
                                '<option value="20">Slow (20s)</option>' +
                                '<option value="0">Random</option>' +
                            '</select>' +
                        '</div>' +
                        '<div class="trivia-host-field" style="margin:0">' +
                            '<label for="sim-accuracy">Accuracy</label>' +
                            '<select id="sim-accuracy" class="regular-text">' +
                                '<option value="100">100% correct</option>' +
                                '<option value="75" selected>75% correct</option>' +
                                '<option value="50">50/50 random</option>' +
                                '<option value="25">25% correct</option>' +
                                '<option value="0">All wrong</option>' +
                            '</select>' +
                        '</div>' +
                        '<div style="display:flex;align-items:flex-end;">' +
                            '<button type="button" id="sim-start-btn" class="button button-primary">&#9654; Run simulation</button>' +
                        '</div>' +
                    '</div>' +
                    // Status + log + scoreboard
                    '<div id="sim-status-bar" style="display:none;padding:.5rem .75rem;background:#f0f9ff;border:1px solid #bae6fd;border-radius:4px;margin-bottom:.75rem;font-size:.875rem;">' +
                        '<strong id="sim-status-text">Starting…</strong>' +
                        ' &nbsp; <button type="button" id="sim-stop-btn" class="button button-small trivia-btn-danger">Stop</button>' +
                    '</div>' +
                    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;">' +
                        '<div>' +
                            '<p style="font-weight:600;font-size:.8rem;margin:0 0 .4rem;">Event log</p>' +
                            '<div id="sim-log" style="background:#1e293b;color:#94a3b8;font-family:monospace;font-size:.75rem;padding:.625rem;border-radius:4px;height:220px;overflow-y:auto;line-height:1.6;"></div>' +
                        '</div>' +
                        '<div>' +
                            '<p style="font-weight:600;font-size:.8rem;margin:0 0 .4rem;">Scoreboard</p>' +
                            '<div id="sim-scoreboard" style="height:220px;overflow-y:auto;"></div>' +
                        '</div>' +
                    '</div>' +
                '</div>';

            // Insert after the game list panel
            var gameListPanel = document.getElementById('trivia-game-list');
            if (gameListPanel && gameListPanel.closest('.trivia-host-panel')) {
                gameListPanel.closest('.trivia-host-panel').after(panel);
            } else {
                document.getElementById('trivia-game-list').parentNode.appendChild(panel);
            }

            document.getElementById('sim-close-config').addEventListener('click', function(){
                if (simRunning) {
                    if (!confirm('Stop the running simulation and clean up?')) return;
                    stopSim();
                }
                panel.remove();
            });

            document.getElementById('sim-start-btn').addEventListener('click', function(){
                var players  = parseInt(document.getElementById('sim-players').value, 10) || 5;
                var speed    = parseInt(document.getElementById('sim-speed').value, 10);
                var accuracy = parseInt(document.getElementById('sim-accuracy').value, 10);
                runInlineSimulation(gameId, players, speed, accuracy);
            });
        }

        // ---- Inline simulation engine ----

        function simLog(msg, isError) {
            var el = document.getElementById('sim-log');
            if (!el) return;
            var line = document.createElement('div');
            line.style.borderBottom = '1px solid #334155';
            line.style.paddingBottom = '1px';
            if (isError) line.style.color = '#f87171';
            line.textContent = new Date().toLocaleTimeString() + ' ' + msg;
            el.appendChild(line);
            el.scrollTop = el.scrollHeight;
        }

        function simStatus(msg, isError) {
            var el = document.getElementById('sim-status-text');
            if (el) { el.textContent = msg; el.style.color = isError ? '#dc2626' : ''; }
        }

        function simScoreboard(players) {
            var el = document.getElementById('sim-scoreboard');
            if (!el || !players.length) return;
            var sorted = players.slice().sort(function(a,b){ return b.score-a.score; });
            el.innerHTML = '<table class="widefat" style="font-size:.8rem;"><thead><tr>' +
                '<th>#</th><th>Player</th><th>Score</th></tr></thead><tbody>' +
                sorted.map(function(p,i){
                    return '<tr><td>'+(i+1)+'</td><td>'+escH(p.name)+'</td><td>'+p.score+'</td></tr>';
                }).join('') + '</tbody></table>';
        }

        async function stopSim() {
            simRunning = false;
            if (!simGameId) return;
            simStatus('Cleaning up…');
            try {
                await hFetch(API+'/host/simulate/'+simGameId+'/destroy',{method:'POST'});
                simGameId = 0;
                simLog('Simulation stopped. Shadow game deleted.');
                simStatus('Stopped.');
            } catch(e) {
                simLog('Cleanup error: '+e.message, true);
            }
        }

        async function runInlineSimulation(gameId, playerCount, speed, accuracy) {
            if (simRunning) { showNotice('A simulation is already running.','error'); return; }

            // Show status bar, disable start button
            var statusBar = document.getElementById('sim-status-bar');
            var startBtn  = document.getElementById('sim-start-btn');
            if (statusBar) statusBar.style.display = '';
            if (startBtn)  startBtn.disabled = true;
            document.getElementById('sim-log').innerHTML = '';
            document.getElementById('sim-scoreboard').innerHTML = '';

            document.getElementById('sim-stop-btn').addEventListener('click', async function(){
                await stopSim();
                if (startBtn) startBtn.disabled = false;
            });

            simRunning = true;
            simPlayers = [];

            // Step 1: Create shadow game
            simStatus('Creating shadow game…');
            try {
                var created = await hFetch(API+'/host/simulate/create',{
                    method:'POST', body:JSON.stringify({game_id:parseInt(gameId,10)})
                });
                simGameId = created.sim_game_id;
                simLog('Shadow game created — '+created.item_count+' items, id='+simGameId);
            } catch(e) {
                simLog('Failed to create shadow game: '+e.message, true);
                simStatus('Failed: '+e.message, true);
                simRunning = false;
                if (startBtn) startBtn.disabled = false;
                return;
            }

            // Step 2: Register fake players
            var NAMES = ['Alex','Blake','Casey','Dana','Eli','Faye','Gray','Hana',
                         'Ivan','Jade','Kai','Luna','Max','Nova','Owen','Piper',
                         'Quinn','Reed','Sam','Tess'];
            playerCount = Math.max(1, Math.min(100, playerCount));
            simStatus('Registering '+playerCount+' fake players…');

            for (var i = 0; i < playerCount; i++) {
                var name = NAMES[i] || ('Player '+(i+1));
                try {
                    var reg = await hFetch(API+'/sim/'+simGameId+'/register',{
                        method:'POST',
                        body:JSON.stringify({
                            name : name,
                            email: 'sim'+Date.now()+i+'@sim.local'
                        })
                    });
                    simPlayers.push({ id: reg.player_id, name: name, score: 0 });
                    simLog('Registered: '+name);
                } catch(e) {
                    simLog('Could not register '+name+': '+e.message, true);
                }
            }

            simScoreboard(simPlayers);
            simLog('All players registered. Starting game…');

            // Step 3: Run through phases
            await runSimLoop(simGameId, speed, accuracy);

            simRunning = false;
            if (startBtn) startBtn.disabled = false;
        }

        async function runSimLoop(gameId, speed, accuracy) {
            var prevPhase = '';
            var maxCycles = 300;
            var cycle     = 0;
            var speedMs   = speed > 0 ? speed * 1000 : null;

            while (simRunning && cycle++ < maxCycles) {
                var state;
                try {
                    state = await hFetch(API+'/sim/'+gameId+'/state');
                } catch(e) {
                    simLog('State poll failed: '+e.message, true);
                    break;
                }

                var phase = state.phase;
                if (phase !== prevPhase) {
                    simLog('→ '+phase.toUpperCase()+(state.question ? ': '+state.question.question_text.substring(0,60) : ''));
                    prevPhase = phase;
                }

                if (phase === 'finished' || phase === 'no_game') {
                    simLog('Game complete!');
                    simStatus('Complete! ');
                    if (state.leaderboard) {
                        simPlayers = state.leaderboard.map(function(p){ return {id:p.id,name:p.name,score:p.score}; });
                    }
                    simScoreboard(simPlayers);
                    // Cleanup shadow game
                    try {
                        await hFetch(API+'/host/simulate/'+simGameId+'/destroy',{method:'POST'});
                        simGameId = 0;
                        simLog('Shadow game cleaned up.');
                    } catch(e) {}
                    break;
                }

                if (phase === 'lobby') {
                    await simAdvance(gameId);
                } else if (phase === 'question' || phase === 'tiebreaker') {
                    var wait = speedMs !== null ? speedMs : (2000 + Math.random()*5000);
                    var timerMax = state.question ? (state.question.timer_seconds - 1) * 1000 : 25000;
                    await simSleep(Math.min(wait, timerMax));
                    await submitSimAnswers(gameId, state, accuracy);
                    await simAdvance(gameId);
                } else if (phase === 'reveal' || phase === 'explanation') {
                    await simSleep(800);
                    await simAdvance(gameId);
                } else if (phase === 'interstitial' || phase === 'content' || phase === 'leaderboard') {
                    if (phase === 'leaderboard' && state.leaderboard) {
                        simPlayers = state.leaderboard.map(function(p){ return {id:p.id,name:p.name,score:p.score}; });
                        simScoreboard(simPlayers);
                        simStatus('Leaderboard shown…');
                    }
                    await simSleep(1000);
                    await simAdvance(gameId);
                } else if (phase === 'tb_reveal') {
                    await simSleep(800);
                    await simAdvance(gameId);
                } else {
                    await simSleep(500);
                    await simAdvance(gameId);
                }
            }
        }

        async function submitSimAnswers(gameId, state, accuracy) {
            if (!state.question) return;
            var options  = ['a','b','c','d'].filter(function(l){ return state.question['option_'+l]; });
            var correct  = state.question.correct_option;
            var acc      = accuracy / 100;
            for (var i = 0; i < simPlayers.length; i++) {
                var p      = simPlayers[i];
                var choice = Math.random() < acc ? correct : options[Math.floor(Math.random()*options.length)];
                try {
                    var res = await hFetch(API+'/sim/'+gameId+'/answer',{
                        method:'POST',
                        body:JSON.stringify({ player_id: p.id, choice: choice })
                    });
                    if (choice === correct) p.score += parseInt(state.question.points,10)||10;
                } catch(e) { /* time expired — fine */ }
            }
            simScoreboard(simPlayers);
            simLog('Answers submitted ('+Math.round(acc*100)+'% accurate)');
        }

        async function simAdvance(gameId) {
            try {
                await hFetch(API+'/sim/'+gameId+'/advance',{method:'POST'});
            } catch(e) { simLog('Advance error: '+e.message, true); }
        }

        function simSleep(ms) {
            return new Promise(function(resolve){ setTimeout(resolve, ms); });
        }

        async function loadGames() {
            try {
                var data = await hFetch(API+'/host/games');
                renderGameList(data.games||[]);
            } catch(e) { showNotice(e.message,'error'); }
        }

        function renderGameList(games) {
            var el = document.getElementById('trivia-game-list');
            if (!el) return;
            if (!games.length) { el.innerHTML='<p class="trivia-host-empty">No games yet.</p>'; return; }
            el.innerHTML = '<table class="widefat striped"><thead><tr>' +
                '<th>Title</th><th>Status</th><th>Items</th><th></th>' +
                '</tr></thead><tbody>' +
                games.map(function(g){
                    var cls = 'trivia-phase-badge trivia-phase-badge--' +
                        (g.status==='active'?'question':g.status==='finished'?'finished':'lobby');
                    return '<tr><td><strong>'+escH(g.title)+'</strong></td>' +
                        '<td><span class="'+cls+'">'+escH(g.status)+'</span></td>' +
                        '<td>'+(g.item_count||0)+'</td>' +
                        '<td class="trivia-col-actions">' +
                        '<button class="button button-small trivia-game-build-btn" data-id="'+g.id+'" data-title="'+escH(g.title)+'">Build</button> ' +
                        '<button class="button button-small trivia-game-preview-btn" data-id="'+g.id+'" title="Preview game items">Preview</button> ' +
                        '<button class="button button-small trivia-game-sim-btn" data-id="'+g.id+'" title="Run a simulation">Simulate</button> ' +
                        (g.status!=='active'
                            ? '<button class="button button-primary button-small trivia-game-activate-btn" data-id="'+g.id+'">Activate</button> '
                            : '<em style="color:#065f46;font-size:.8rem;">&#10003; Active</em> ')+
                        '<button class="button button-small trivia-game-del-btn" data-id="'+g.id+'">Delete</button>' +
                        '</td></tr>';
                }).join('') + '</tbody></table>';

            el.querySelectorAll('.trivia-game-build-btn').forEach(function(btn){
                btn.addEventListener('click',function(){ openBuilder(btn.dataset.id,btn.dataset.title); });
            });
            el.querySelectorAll('.trivia-game-activate-btn').forEach(function(btn){
                btn.addEventListener('click',function(){ activateGame(btn.dataset.id); });
            });
            el.querySelectorAll('.trivia-game-del-btn').forEach(function(btn){
                btn.addEventListener('click',function(){ deleteGame(btn.dataset.id); });
            });
            el.querySelectorAll('.trivia-game-preview-btn').forEach(function(btn){
                btn.addEventListener('click',function(){ launchPreview(btn.dataset.id); });
            });
            el.querySelectorAll('.trivia-game-present-btn').forEach(function(btn){
                btn.addEventListener('click',function(){ launchPresenter(btn.dataset.id); });
            });
            el.querySelectorAll('.trivia-game-sim-btn').forEach(function(btn){
                btn.addEventListener('click',function(){ openSimModal(btn.dataset.id); });
            });
        }

        async function openBuilder(id, title) {
            activeBuilderGameId = parseInt(id,10);
            var nameEl = document.getElementById('trivia-game-builder-name');
            if (nameEl) nameEl.textContent = title;
            document.getElementById('trivia-game-builder-panel').style.display='';
            await Promise.all([loadGameItems(), loadQuizzesForSelect(), loadContentForSelect()]);
        }

        async function loadGameItems() {
            if (!activeBuilderGameId) return;
            try {
                var data = await hFetch(API+'/host/game/'+activeBuilderGameId+'/items');
                currentItems = data.items||[];
                renderSequence(currentItems);
            } catch(e) { showNotice(e.message,'error'); }
        }

        // -----------------------------------------------------------------
        // Sequence renderer — with drag-and-drop + arrows + position input
        // -----------------------------------------------------------------
        function itemBadge(itemType) {
            switch(itemType) {
                case 'question':
                    return '<span class="trivia-tag-pill">Q</span>';
                case 'content':
                    return '<span class="trivia-tag-pill trivia-tag-pill--content">Page</span>';
                case 'leaderboard':
                    return '<span class="trivia-tag-pill trivia-tag-pill--leaderboard">&#9776; Board</span>';
                default:
                    return '<span class="trivia-tag-pill">'+escH(itemType)+'</span>';
            }
        }

        function renderSequence(items) {
            var el = document.getElementById('trivia-game-sequence');
            if (!el) return;
            if (!items.length) { el.innerHTML='<p class="trivia-host-empty">No items yet. Load a quiz or add items below.</p>'; return; }

            var tbody = '';
            items.forEach(function(item, i) {
                tbody +=
                    '<tr class="trivia-seq-row" draggable="true" data-item-id="'+item.id+'">' +
                    // Drag handle
                    '<td class="trivia-seq-handle" aria-hidden="true" title="Drag to reorder">⠿</td>' +
                    // Position input
                    '<td><input type="number" class="trivia-seq-pos small-text" value="'+item.position+'" min="0" style="width:4rem;" aria-label="Position for '+escH(item.label||item.item_type)+'"></td>' +
                    // Type badge
                    '<td>'+itemBadge(item.item_type)+'</td>' +
                    // Label
                    '<td class="trivia-seq-label">'+escH(item.label||'Leaderboard')+'</td>' +
                    // Meta
                    '<td class="trivia-seq-meta">'+escH(item.meta||'')+'</td>' +
                    // Arrows + remove
                    '<td class="trivia-col-actions" style="white-space:nowrap;">' +
                    '<button class="button button-small trivia-seq-up" data-idx="'+i+'" aria-label="Move up"'+(i===0?' disabled':'')+'>↑</button> ' +
                    '<button class="button button-small trivia-seq-down" data-idx="'+i+'" aria-label="Move down"'+(i===items.length-1?' disabled':'')+'>↓</button> ' +
                    '<button class="button button-small trivia-seq-remove" data-item-id="'+item.id+'" aria-label="Remove">✕</button>' +
                    '</td>' +
                    '</tr>';
            });

            el.innerHTML = '<table class="widefat trivia-seq-table"><thead><tr>' +
                '<th style="width:1.5rem"></th>' +
                '<th style="width:5rem">Pos.</th>' +
                '<th style="width:5rem">Type</th>' +
                '<th>Item</th>' +
                '<th>Meta</th>' +
                '<th style="width:8rem"></th>' +
                '</tr></thead><tbody id="trivia-seq-tbody">'+tbody+'</tbody></table>';

            // Arrow buttons
            el.querySelectorAll('.trivia-seq-up').forEach(function(btn){
                btn.addEventListener('click',function(){ moveRow(parseInt(btn.dataset.idx,10), -1); });
            });
            el.querySelectorAll('.trivia-seq-down').forEach(function(btn){
                btn.addEventListener('click',function(){ moveRow(parseInt(btn.dataset.idx,10), 1); });
            });

            // Remove buttons
            el.querySelectorAll('.trivia-seq-remove').forEach(function(btn){
                btn.addEventListener('click', async function(){
                    try {
                        await hFetch(API+'/host/game/'+activeBuilderGameId+'/items/'+btn.dataset.itemId,{method:'DELETE'});
                        loadGameItems();
                    } catch(e) { showNotice(e.message,'error'); }
                });
            });

            // Drag-and-drop on tbody rows
            var rows = el.querySelectorAll('.trivia-seq-row');
            rows.forEach(function(row){ attachDrag(row); });
        }

        // Move a row up/down in the in-memory list and re-render
        function moveRow(idx, delta) {
            var newIdx = idx + delta;
            if (newIdx < 0 || newIdx >= currentItems.length) return;
            var tmp = currentItems[idx];
            currentItems[idx]    = currentItems[newIdx];
            currentItems[newIdx] = tmp;
            // Update position values to match new order
            currentItems.forEach(function(item,i){ item.position = i; });
            renderSequence(currentItems);
        }

        // ---- HTML5 drag-and-drop -----------------------------------------
        function attachDrag(row) {
            row.addEventListener('dragstart', function(e) {
                dragSrcId = row.dataset.itemId;
                row.classList.add('trivia-seq-dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', dragSrcId);
            });
            row.addEventListener('dragend', function() {
                row.classList.remove('trivia-seq-dragging');
                document.querySelectorAll('.trivia-seq-row').forEach(function(r){
                    r.classList.remove('trivia-seq-over');
                });
            });
            row.addEventListener('dragover', function(e) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                document.querySelectorAll('.trivia-seq-row').forEach(function(r){
                    r.classList.remove('trivia-seq-over');
                });
                row.classList.add('trivia-seq-over');
            });
            row.addEventListener('dragleave', function() {
                row.classList.remove('trivia-seq-over');
            });
            row.addEventListener('drop', function(e) {
                e.preventDefault();
                row.classList.remove('trivia-seq-over');
                if (!dragSrcId || dragSrcId === row.dataset.itemId) return;

                var srcIdx  = currentItems.findIndex(function(i){ return String(i.id)===String(dragSrcId); });
                var destIdx = currentItems.findIndex(function(i){ return String(i.id)===String(row.dataset.itemId); });
                if (srcIdx === -1 || destIdx === -1) return;

                // Reorder
                var moved = currentItems.splice(srcIdx, 1)[0];
                currentItems.splice(destIdx, 0, moved);
                currentItems.forEach(function(item,i){ item.position = i; });
                dragSrcId = null;
                renderSequence(currentItems);
            });
        }

        async function loadQuizzesForSelect() {
            try {
                var data = await hFetch(CORE+'/host/quizzes');
                var sel  = document.getElementById('trivia-load-quiz-select');
                if (sel) {
                    sel.innerHTML = '<option value="">— choose quiz —</option>' +
                        (data.quizzes||[]).map(function(q){
                            return '<option value="'+q.id+'">'+escH(q.title)+' ('+(q.question_count||0)+' Qs)</option>';
                        }).join('');
                }
            } catch(e) {}
        }

        async function loadContentForSelect() {
            try {
                var data = await hFetch(CORE+'/host/content');
                var sel  = document.getElementById('trivia-add-content-select');
                if (sel) {
                    sel.innerHTML = '<option value="">— choose page —</option>' +
                        (data.pages||[]).map(function(p){
                            return '<option value="'+p.id+'">'+escH(p.title)+'</option>';
                        }).join('');
                }
            } catch(e) {}
        }

        async function activateGame(id) {
            if (!confirm('Activate this game? Other running games keep running. Player data for this game is preserved — use Reset to clear it.')) return;
            try {
                await hFetch(API+'/host/activate-game',{method:'POST',body:JSON.stringify({game_id:parseInt(id,10)})});
                showNotice('Game activated!','success');
                loadGames();
            } catch(e) { showNotice(e.message,'error'); }
        }

        async function deleteGame(id) {
            if (!confirm('Delete this game and all its player data?')) return;
            try {
                await hFetch(API+'/host/game/'+id,{method:'DELETE'});
                showNotice('Game deleted.','success');
                if (activeBuilderGameId==id) {
                    activeBuilderGameId=null;
                    document.getElementById('trivia-game-builder-panel').style.display='none';
                }
                loadGames();
            } catch(e) { showNotice(e.message,'error'); }
        }

        // ---- Save order (reads current in-memory order, repacks 0-based) ---
        var saveOrderBtn = document.getElementById('trivia-seq-save-btn');
        if (saveOrderBtn) {
            saveOrderBtn.addEventListener('click', async function(){
                // Read position inputs — they may override the drag order
                var rows = document.querySelectorAll('#trivia-game-sequence tr[data-item-id]');
                var items = [];
                rows.forEach(function(row){
                    var posInput = row.querySelector('.trivia-seq-pos');
                    var itemId   = row.dataset.itemId;
                    var existing = currentItems.find(function(i){ return String(i.id)===String(itemId); });
                    if (existing) items.push({
                        item_type: existing.item_type,
                        item_id  : existing.item_id,
                        position : parseInt(posInput ? posInput.value : existing.position, 10),
                    });
                });
                items.sort(function(a,b){ return a.position-b.position; });
                items.forEach(function(item,i){ item.position=i; });
                try {
                    await hFetch(API+'/host/game/'+activeBuilderGameId+'/items/set',
                        {method:'POST',body:JSON.stringify({id:activeBuilderGameId,items:items})});
                    showNotice('Order saved.','success');
                    loadGameItems();
                } catch(e) { showNotice(e.message,'error'); }
            });
        }

        // Load quiz
        var loadQuizBtn = document.getElementById('trivia-load-quiz-btn');
        if (loadQuizBtn) loadQuizBtn.addEventListener('click', async function(){
            var quizId = (document.getElementById('trivia-load-quiz-select')||{}).value;
            if (!quizId) { showNotice('Select a quiz first.','error'); return; }
            try {
                await hFetch(API+'/host/game/'+activeBuilderGameId+'/load-quiz',
                    {method:'POST',body:JSON.stringify({quiz_id:parseInt(quizId,10),append:false})});
                showNotice('Quiz loaded.','success'); loadGameItems();
            } catch(e) { showNotice(e.message,'error'); }
        });

        var appendQuizBtn = document.getElementById('trivia-load-quiz-append-btn');
        if (appendQuizBtn) appendQuizBtn.addEventListener('click', async function(){
            var quizId = (document.getElementById('trivia-load-quiz-select')||{}).value;
            if (!quizId) { showNotice('Select a quiz first.','error'); return; }
            try {
                await hFetch(API+'/host/game/'+activeBuilderGameId+'/load-quiz',
                    {method:'POST',body:JSON.stringify({quiz_id:parseInt(quizId,10),append:true})});
                showNotice('Quiz appended.','success'); loadGameItems();
            } catch(e) { showNotice(e.message,'error'); }
        });

        // Add content page
        var addContentBtn = document.getElementById('trivia-add-content-btn');
        if (addContentBtn) addContentBtn.addEventListener('click', async function(){
            var pageId = (document.getElementById('trivia-add-content-select')||{}).value;
            if (!pageId) { showNotice('Select a content page first.','error'); return; }
            try {
                await hFetch(API+'/host/game/'+activeBuilderGameId+'/items',
                    {method:'POST',body:JSON.stringify({item_type:'content',item_id:parseInt(pageId,10)})});
                showNotice('Content page added.','success'); loadGameItems();
            } catch(e) { showNotice(e.message,'error'); }
        });

        // Add leaderboard
        var addLbBtn = document.getElementById('trivia-add-leaderboard-btn');
        if (addLbBtn) addLbBtn.addEventListener('click', async function(){
            if (!activeBuilderGameId) { showNotice('Open a game builder first.','error'); return; }
            try {
                await hFetch(API+'/host/game/'+activeBuilderGameId+'/items',
                    {method:'POST',body:JSON.stringify({item_type:'leaderboard',item_id:0})});
                showNotice('Leaderboard added to sequence.','success'); loadGameItems();
            } catch(e) { showNotice(e.message,'error'); }
        });

        // Game form
        var gameForm = document.getElementById('trivia-game-form');
        if (gameForm) {
            gameForm.addEventListener('submit', async function(e){
                e.preventDefault();
                var id  = document.getElementById('trivia-game-id').value;
                var btn = document.getElementById('trivia-game-save-btn');
                btn.disabled=true; btn.textContent='Saving…';
                try {
                    await hFetch(API+'/host/game',{method:'POST',body:JSON.stringify({
                        id:id||null,
                        title:document.getElementById('trivia-game-title').value.trim(),
                    })});
                    showNotice('Game saved.','success');
                    gameForm.reset();
                    document.getElementById('trivia-game-id').value='';
                    document.getElementById('trivia-game-form-title').textContent='New game';
                    document.getElementById('trivia-game-cancel-btn').style.display='none';
                    loadGames();
                } catch(err) { showNotice(err.message,'error'); }
                finally { btn.disabled=false; btn.textContent='Save game'; }
            });
        }

        var cancelGameBtn = document.getElementById('trivia-game-cancel-btn');
        if (cancelGameBtn) cancelGameBtn.addEventListener('click',function(){
            document.getElementById('trivia-game-form').reset();
            document.getElementById('trivia-game-id').value='';
            document.getElementById('trivia-game-form-title').textContent='New game';
            cancelGameBtn.style.display='none';
        });

        loadGames();
    }


    // =========================================================================
    // Boot
    // =========================================================================
    function boot() {
        if (PAGE.indexOf('a11ytrivia-dashboard')>-1) { initDashboard(); return; }
        if (PAGE.indexOf('a11ytrivia-games')    >-1) { initGames();     return; }
    }

    if (document.readyState==='loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

}());
