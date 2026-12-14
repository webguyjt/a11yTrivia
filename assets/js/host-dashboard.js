/**
 * a11yTrivia — Frontend Host Dashboard JS
 * Single-page dark host control room at /trivia-host
 * Four live panels: Games, Live Control, Roster, Leaderboard
 */
(function () {
    'use strict';

    var CFG        = window.TriviaHostDash || {};
    var API        = CFG.api        || '/wp-json/a11ytrivia/v1';
    var NONCE      = CFG.nonce      || '';
    var ADMIN_URL  = CFG.admin_url  || '/wp-admin/';
    var LOGOUT_URL = CFG.logout_url || '/wp-login.php?action=logout';

    // -------------------------------------------------------------------------
    // Fetch helpers
    // -------------------------------------------------------------------------
    async function apiFetch(url, opts) {
        opts = opts || {};
        var res = await fetch(url, Object.assign({
            credentials: 'same-origin',
            headers: Object.assign({
                'Content-Type' : 'application/json',
                'X-WP-Nonce'   : NONCE,
            }, opts.headers || {}),
        }, opts));
        var json = await res.json();
        if (!res.ok) throw new Error(json.message || ('HTTP ' + res.status));
        return json;
    }

    function get(url)          { return apiFetch(API + url); }
    function post(url, body)   { return apiFetch(API + url, { method:'POST', body: JSON.stringify(body||{}) }); }

    // The host can run several games at once; every control call names the one selected.
    function gq() { return state.selectedGameId ? '?game_id=' + state.selectedGameId : ''; }
    function running() { return state.games.filter(function (g) { return g.status === 'active' && String(g.title).indexOf('[SIM]') !== 0; }); }
    function selectedGame() {
        return state.games.filter(function (g) { return parseInt(g.id, 10) === state.selectedGameId; })[0] || null;
    }
    function selectGame(id, silent) {
        state.selectedGameId = parseInt(id, 10) || 0;
        try { localStorage.setItem(SEL_KEY, String(state.selectedGameId)); } catch (e) {}
        state.hostQ = null; state.hostQKey = null;
        renderLeaderboard([]);
        renderRoster([]);
        renderGames(state.games);
        updateTopbar({ phase: state.phase || 'no_game' });
        if (!silent) {
            var sel = selectedGame();
            toast('Now controlling: ' + (sel ? sel.title : 'game ' + state.selectedGameId), 'info');
        }
        pollState();
        pollRoster();
    }

    function escH(s) {
        return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;')
            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // -------------------------------------------------------------------------
    // Toast
    // -------------------------------------------------------------------------
    var toastTimer;
    function toast(msg, type) {
        var el = document.getElementById('thd-toast');
        if (!el) return;
        el.textContent = msg;
        el.className   = 'thd-toast thd-toast--' + (type||'info') + ' thd-toast--show';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function(){ el.classList.remove('thd-toast--show'); }, 3000);
    }

    // -------------------------------------------------------------------------
    // Polling state
    // -------------------------------------------------------------------------
    var POLL_INTERVALS = {
        no_game:3000, lobby:2000, question:1500, poll:1500, tiebreaker:1500,
        reveal:2500, explanation:3000, review:3000, interstitial:2000,
        poll_results:2000, content:3000, leaderboard:2000,
        tb_reveal:3000, finished:5000,
    };

    var SEL_KEY = 'thd_selected_game';
    var state = {
        activeGameId : 0,
        selectedGameId: 0,
        games        : [],
        phase        : null,
        pollTimer    : null,
        rosterTimer  : null,
    };

    // -------------------------------------------------------------------------
    // Boot
    // -------------------------------------------------------------------------
    function boot() {
        // Inject user info
        var nameEl = document.getElementById('thd-user-name');
        var initEl = document.getElementById('thd-user-initial');
        if (nameEl) nameEl.textContent = CFG.user_name || '';
        if (initEl) initEl.textContent = CFG.user_initial || '?';

        try { state.selectedGameId = parseInt(localStorage.getItem(SEL_KEY), 10) || 0; } catch (e) {}

        document.getElementById('thd-games-refresh')
            .addEventListener('click', loadGames);

        loadGames();
    }

    // =========================================================================
    // PANEL 1 — GAMES LIST
    // =========================================================================
    async function loadGames() {
        var body = document.getElementById('thd-games-body');
        body.innerHTML = '<div class="thd-waiting"><div class="thd-spinner"></div><p>Loading…</p></div>';
        try {
            var data = await get('/host/games');
            state.games = data.games || [];
            var live = running();
            var stillRunning = live.some(function (g) { return parseInt(g.id, 10) === state.selectedGameId; });
            var changed = false;
            if (!stillRunning) {
                var next = live.length ? parseInt(live[0].id, 10) : 0;
                changed = next !== state.selectedGameId;
                state.selectedGameId = next;
                try { localStorage.setItem(SEL_KEY, String(next)); } catch (e) {}
            }
            renderGames(state.games);
            updateTopbar({ phase: state.phase || 'no_game' });
            if (changed || !state.started) {
                state.started = true;
                state.hostQ = null; state.hostQKey = null;
                pollState();
                pollRoster();
            }
        } catch(e) {
            body.innerHTML = '<p class="thd-error" role="alert">Could not load games: ' + escH(e.message) + '</p>';
            if (!state.started) { state.started = true; pollState(); pollRoster(); }
        }
    }

    function renderGames(games) {
        var body = document.getElementById('thd-games-body');
        if (!games.length) {
            body.innerHTML = '<div class="thd-waiting"><p class="thd-waiting__title">No games yet</p>' +
                '<p class="thd-waiting__sub">Create games in <a href="' + escH(ADMIN_URL) + 'admin.php?page=a11ytrivia-games" target="_blank" class="thd-link">WP Admin ↗</a></p></div>';
            return;
        }

        body.innerHTML = games.filter(function (g) { return String(g.title).indexOf('[SIM]') !== 0; }).map(function(g) {
            var isActive = g.status === 'active';
            var isSel    = isActive && parseInt(g.id, 10) === state.selectedGameId;
            var statusCls = isActive ? 'thd-status thd-status--active' : 'thd-status thd-status--draft';
            var statusTxt = isActive ? 'Running' : (g.status === 'finished' ? 'Finished' : 'Draft');
            return '<div class="thd-game-row' + (isSel ? ' thd-game-row--selected' : '') + '" data-id="' + g.id + '">' +
                '<div class="thd-game-row__info">' +
                    '<span class="thd-game-row__title">' + escH(g.title) + '</span>' +
                    '<span class="' + statusCls + '">' + statusTxt + '</span>' +
                    (isSel ? '<span class="thd-status thd-status--selected"><span aria-hidden="true">✓</span> Controlling</span>' : '') +
                '</div>' +
                '<div class="thd-game-row__actions">' +
                    ( !isActive
                        ? '<button type="button" class="thd-btn thd-btn--primary thd-btn--sm thd-activate-btn" data-id="' + g.id + '" aria-label="Activate ' + escH(g.title) + '">Activate</button>'
                        : ( isSel ? '' : '<button type="button" class="thd-btn thd-btn--ghost thd-btn--sm thd-select-btn" data-id="' + g.id + '" aria-label="Control ' + escH(g.title) + '">Control</button>' ) +
                          '<button type="button" class="thd-btn thd-btn--danger  thd-btn--sm thd-deactivate-btn" data-id="' + g.id + '" aria-label="Deactivate ' + escH(g.title) + '">Deactivate</button>'
                    ) +
                    '<button type="button" class="thd-btn thd-btn--ghost thd-btn--sm thd-reset-btn" data-id="' + g.id + '" title="Reset game data" aria-label="Reset ' + escH(g.title) + '">Reset</button>' +
                '</div>' +
            '</div>';
        }).join('');

        // Wire buttons
        body.querySelectorAll('.thd-select-btn').forEach(function(btn) {
            btn.addEventListener('click', function() { selectGame(btn.dataset.id); });
        });
        body.querySelectorAll('.thd-activate-btn').forEach(function(btn) {
            btn.addEventListener('click', function() { activateGame(btn.dataset.id); });
        });
        body.querySelectorAll('.thd-deactivate-btn').forEach(function(btn) {
            btn.addEventListener('click', function() { deactivateGame(btn.dataset.id); });
        });
        body.querySelectorAll('.thd-reset-btn').forEach(function(btn) {
            btn.addEventListener('click', function() { resetGame(btn.dataset.id); });
        });
    }

    async function activateGame(id) {
        try {
            await post('/host/activate-game', { game_id: parseInt(id,10) });
            toast('Game activated', 'success');
            state.selectedGameId = parseInt(id,10);
            try { localStorage.setItem(SEL_KEY, String(state.selectedGameId)); } catch (e) {}
            state.hostQ = null; state.hostQKey = null;
            await loadGames();
            pollState();
            pollRoster();
        } catch(e) { toast('Activate failed: ' + e.message, 'error'); }
    }

    async function deactivateGame(id) {
        try {
            await post('/host/deactivate-game', { game_id: parseInt(id,10) });
            toast('Game deactivated', 'info');
            await loadGames();
            pollState();
            pollRoster();
        } catch(e) { toast('Deactivate failed: ' + e.message, 'error'); }
    }

    async function resetGame(id) {
        if (!confirm('Reset this game? All players and scores will be deleted.')) return;
        try {
            await post('/host/reset-game', { game_id: parseInt(id,10) });
            toast('Game reset', 'info');
            await loadGames();
            pollState();
            pollRoster();
        } catch(e) { toast('Reset failed: ' + e.message, 'error'); }
    }

    // =========================================================================
    // PANEL 2 — LIVE CONTROL
    // =========================================================================

    var PHASE_LABELS = {
        no_game:'—', lobby:'Lobby', question:'Question', poll:'Poll',
        tiebreaker:'Sudden Death', reveal:'Answer Revealed',
        explanation:'Explanation', review:'Host Review',
        interstitial:'Between Items', poll_results:'Poll Results',
        content:'Content Page', leaderboard:'Leaderboard',
        tb_reveal:'TB Result', finished:'Finished',
    };

    var ADVANCE_LABELS = {
        lobby       : 'Start Game →',
        question    : 'Close Question →',
        poll        : 'Close Poll →',
        reveal      : 'Next →',
        explanation : 'Next →',
        review      : 'Done Reviewing →',
        interstitial: 'Next Item →',
        poll_results: 'Continue →',
        content     : 'Continue →',
        leaderboard : 'Continue →',
        tiebreaker  : 'Close Tiebreaker →',
        tb_reveal   : 'Next →',
    };

    async function pollState() {
        clearTimeout(state.pollTimer);
        try {
            var data = await get('/game-state' + gq());
            state.phase = data.phase;
            await loadHostQuestion(data);
            renderControl(data);
            updateTopbar(data);
            if (data.leaderboard) renderLeaderboard(data.leaderboard);
            else if (data.phase === 'no_game' || data.phase === 'lobby') renderLeaderboard([]);
            var interval = POLL_INTERVALS[data.phase] || 2000;
            state.pollTimer = setTimeout(pollState, interval);
        } catch(e) {
            state.pollTimer = setTimeout(pollState, 4000);
        }
    }

    function updateTopbar(data) {
        var activeInfo  = document.getElementById('thd-active-info');
        var noGameLabel = document.getElementById('thd-no-game-label');
        var nameEl      = document.getElementById('thd-active-game-name');
        var live        = running();
        var sel         = selectedGame();

        if (live.length && sel) {
            if (activeInfo)  activeInfo.style.display  = '';
            if (noGameLabel) noGameLabel.style.display = 'none';
            if (nameEl) {
                nameEl.textContent = sel.title +
                    (live.length > 1 ? ' (' + live.length + ' games running)' : '');
            }
        } else {
            if (activeInfo)  activeInfo.style.display  = 'none';
            if (noGameLabel) noGameLabel.style.display = '';
        }
    }

    // ------------------------------------------------------------------
    // Host-only answer data (the public game-state hides it until reveal)
    // ------------------------------------------------------------------
    async function loadHostQuestion(data) {
        var isQ = data.question && data.current_item_type !== 'content' &&
                  ['no_game','lobby','finished','leaderboard','content','interstitial'].indexOf(data.phase) === -1;
        if (!isQ) { state.hostQ = null; state.hostQKey = null; return; }
        var key = String(data.current_position) + ':' + String(data.question.id || '');
        if (state.hostQKey === key && state.hostQ) return;
        try {
            var res = await get('/host/current-question' + gq());
            state.hostQ = res && res.question ? res.question : null;
            state.hostQKey = state.hostQ ? key : null;
        } catch (e) {
            state.hostQ = null;
        }
    }

    function renderAnswerBlock(hq) {
        if (!hq) return '';
        var h = '<section class="thd-answers" aria-label="Answer key, visible to host only">' +
                '<h3 class="thd-answers__title">Answer key <span class="thd-answers__type">' + escH(hq.type_label) + '</span></h3>';
        var letters = Object.keys(hq.options || {});

        if (letters.length && hq.type !== 'slider' && hq.type !== 'short_answer' && hq.type !== 'long_answer') {
            h += '<ul class="thd-answers__list">';
            letters.forEach(function (l) {
                var ok = hq.correct_letters.indexOf(l) !== -1;
                h += '<li class="thd-answers__item' + (ok ? ' is-correct' : '') + '">' +
                     '<span class="thd-answers__letter" aria-hidden="true">' + l.toUpperCase() + '</span> ' +
                     '<span class="thd-answers__text">' + escH(hq.options[l]) + '</span>' +
                     (ok ? ' <span class="thd-answers__flag"><span aria-hidden="true">✓</span> Correct answer</span>' : '') +
                     '</li>';
            });
            h += '</ul>';
            if (hq.type === 'poll') h += '<p class="thd-answers__note">Poll: no correct answer.</p>';
        }
        if (hq.type === 'slider' && hq.slider) {
            var sl = hq.slider;
            h += '<p class="thd-answers__line"><span aria-hidden="true">✓</span> Correct value: <strong>' + escH(sl.correct) + '</strong>' +
                 ' (range ' + escH(sl.min) + '–' + escH(sl.max) + ', half points within ±' + escH(sl.tolerance) + ')</p>';
        }
        if (hq.text_answer) {
            h += '<p class="thd-answers__line"><span aria-hidden="true">✓</span> Expected answer: <strong>' + escH(hq.text_answer.correct || '(none set)') + '</strong></p>';
            if (hq.text_answer.alts && hq.text_answer.alts.length) {
                h += '<p class="thd-answers__line">Also accepted: ' + hq.text_answer.alts.map(escH).join(', ') + '</p>';
            }
            h += '<p class="thd-answers__note">Close matches may need your review.</p>';
        }
        h += '<p class="thd-answers__meta">' + hq.points + ' pts · ' + hq.timer_seconds + 's</p>';
        if (hq.explanation) {
            h += '<div class="thd-answers__explain"><strong>Explanation:</strong> ' + hq.explanation + '</div>';
        }
        return h + '</section>';
    }

    function renderControl(data) {
        var phase   = data.phase || 'no_game';
        var body    = document.getElementById('thd-control-body');
        var pill    = document.getElementById('thd-phase-pill');

        // Update phase pill
        if (pill) {
            pill.textContent = PHASE_LABELS[phase] || phase;
            pill.className   = 'thd-phase-pill thd-phase-pill--' + phase;
        }

        if (phase === 'no_game') {
            body.innerHTML =
                '<div class="thd-waiting" id="thd-control-waiting">' +
                '<div class="thd-waiting__icon" aria-hidden="true">🎯</div>' +
                '<p class="thd-waiting__title">No game active</p>' +
                '<p class="thd-waiting__sub">Activate a game from the Games panel to begin</p>' +
                '</div>';
            return;
        }

        if (phase === 'finished') {
            body.innerHTML =
                '<div class="thd-waiting">' +
                '<div class="thd-waiting__icon" aria-hidden="true">🏁</div>' +
                '<p class="thd-waiting__title">Game complete!</p>' +
                '<p class="thd-waiting__sub">Reset or deactivate from the Games panel.</p>' +
                '</div>';
            return;
        }

        var q     = data.question;
        var pos   = (data.current_position || 0) + 1;
        var total = data.total_items || 0;

        // Progress bar
        var progPct = total ? Math.round((pos/total)*100) : 0;
        var progHtml =
            '<div class="thd-ctrl-progress">' +
            '<div class="thd-ctrl-progress__bar" style="width:' + progPct + '%"></div>' +
            '<span class="thd-ctrl-progress__label">Item ' + pos + ' of ' + total + '</span>' +
            '</div>';

        // Current item info
        var itemHtml = '';
        if (q && phase !== 'leaderboard' && phase !== 'content' && phase !== 'interstitial') {
            var answered   = data.answered_count   || 0;
            var registered = data.registered_count || 0;
            var ansPct     = registered ? Math.round((answered/registered)*100) : 0;
            itemHtml =
                '<div class="thd-ctrl-question">' +
                '<p class="thd-ctrl-question__text">' + escH(q.question_text) + '</p>' +
                '<div class="thd-ctrl-answered">' +
                    '<div class="thd-ctrl-answered__bar-wrap">' +
                        '<div class="thd-ctrl-answered__bar" style="width:' + ansPct + '%"></div>' +
                    '</div>' +
                    '<span class="thd-ctrl-answered__label">' + answered + ' / ' + registered + ' answered</span>' +
                '</div>' +
                renderAnswerBlock(state.hostQ) +
                '</div>';
        } else if (data.content && phase === 'content') {
            itemHtml = '<div class="thd-ctrl-question"><p class="thd-ctrl-question__text">📄 ' + escH(data.content.title) + '</p></div>';
        }

        // Advance button
        var advLabel  = ADVANCE_LABELS[phase] || 'Next →';
        var canAdvance = phase !== 'finished' && phase !== 'no_game';
        var advHtml    = canAdvance
            ? '<button type="button" class="thd-btn thd-btn--advance" id="thd-advance-btn">' + advLabel + '</button>'
            : '';

        var sg = selectedGame();
        var gameHtml = sg
            ? '<p class="thd-ctrl-game">Controlling: <strong>' + escH(sg.title) + '</strong></p>'
            : '';
        body.innerHTML = gameHtml + progHtml + itemHtml + advHtml;

        if (canAdvance) {
            document.getElementById('thd-advance-btn')
                .addEventListener('click', advanceGame);
        }
    }

    async function advanceGame() {
        var btn = document.getElementById('thd-advance-btn');
        if (btn) { btn.disabled = true; btn.textContent = 'Advancing…'; }
        try {
            await post('/host/advance', { game_id: state.selectedGameId });
            await pollState();
            await pollRoster();
        } catch(e) {
            toast('Advance failed: ' + e.message, 'error');
            if (btn) { btn.disabled = false; }
        }
    }

    // =========================================================================
    // PANEL 3 — ROSTER
    // =========================================================================
    async function pollRoster() {
        clearTimeout(state.rosterTimer);
        try {
            var data = await get('/host/players' + gq());
            renderRoster(data.players || []);
        } catch(e) { /* silent */ }
        state.rosterTimer = setTimeout(pollRoster, 5000);
    }

    function renderRoster(players) {
        var body     = document.getElementById('thd-roster-body');
        var countEl  = document.getElementById('thd-roster-count');
        if (countEl) countEl.textContent = players.length;

        if (!players.length) {
            body.innerHTML =
                '<div class="thd-waiting">' +
                '<p class="thd-waiting__title">No players yet</p>' +
                '<p class="thd-waiting__sub">Players will appear here as they join</p>' +
                '</div>';
            return;
        }

        body.innerHTML =
            '<ul class="thd-roster-list" role="list">' +
            players.map(function(p) {
                var initial = String(p.name||'?').charAt(0).toUpperCase();
                var score   = parseInt(p.score,10) || 0;
                return '<li class="thd-roster-item">' +
                    '<span class="thd-roster-item__avatar" aria-hidden="true">' + escH(initial) + '</span>' +
                    '<span class="thd-roster-item__name">' + escH(p.name) + '</span>' +
                    '<span class="thd-roster-item__score">' + score + ' pts</span>' +
                '</li>';
            }).join('') +
            '</ul>';
    }

    // =========================================================================
    // PANEL 4 — LEADERBOARD
    // =========================================================================
    function renderLeaderboard(board) {
        var body    = document.getElementById('thd-lb-body');
        var countEl = document.getElementById('thd-lb-count');
        if (countEl) countEl.textContent = board.length;

        if (!board.length) {
            body.innerHTML =
                '<div class="thd-waiting">' +
                '<p class="thd-waiting__title">No scores yet</p>' +
                '<p class="thd-waiting__sub">Leaderboard updates as questions are answered</p>' +
                '</div>';
            return;
        }

        body.innerHTML =
            '<ol class="thd-lb-list" role="list">' +
            board.map(function(p) {
                var medal = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
                return '<li class="thd-lb-item' + (p.tied?' thd-lb-item--tied':'') + '">' +
                    '<span class="thd-lb-item__rank">' + (medal || p.rank) + '</span>' +
                    '<span class="thd-lb-item__name">' + escH(p.name) + '</span>' +
                    '<span class="thd-lb-item__score">' + p.score + '</span>' +
                '</li>';
            }).join('') +
            '</ol>';
    }

    // -------------------------------------------------------------------------
    // Boot on DOM ready
    // -------------------------------------------------------------------------
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

}());
