/**
 * a11yTrivia — Preview & Simulation JS
 * Handles both ?a11ytrivia_preview=ID and ?a11ytrivia_simulate=ID modes.
 */
(function () {
    'use strict';

    var CFG     = window.TriviaPreview || {};
    var API     = CFG.api     || '/wp-json/a11ytrivia/v1';
    var NONCE   = CFG.nonce   || '';
    var GAME_ID = CFG.game_id || 0;
    var MODE    = CFG.mode    || '';
    var PARAMS  = CFG.params  || { players: 5, speed: 10, accuracy: 70 };
    var AJAXURL = CFG.ajaxurl || '/wp-admin/admin-ajax.php';

    if (!GAME_ID || !MODE) return;

    // -------------------------------------------------------------------------
    // Shared fetch
    // -------------------------------------------------------------------------
    async function apiFetch(url, opts) {
        opts = opts || {};
        var sep = url.indexOf('?') > -1 ? '&' : '?';
        var res = await fetch(url + sep + '_wpnonce=' + encodeURIComponent(NONCE), Object.assign({
            headers    : { 'Content-Type': 'application/json', 'X-WP-Nonce': NONCE },
            credentials: 'same-origin',
        }, opts));
        var json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Request failed');
        return json;
    }

    function escH(s) {
        return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // =========================================================================
    // PREVIEW MODE
    // =========================================================================

    async function runPreview() {
        // Inject preview chrome over the trivia-app div
        var app = document.getElementById('trivia-app');
        if (!app) return;

        app.innerHTML = '<div class="trivia-card" role="main"><p class="trivia-lobby-msg">Loading preview…</p></div>';

        var data;
        try {
            data = await apiFetch(API + '/host/preview/' + GAME_ID);
        } catch(e) {
            app.innerHTML = '<div class="trivia-card"><p class="trivia-lobby-msg" style="color:#dc2626;">Could not load preview: ' + escH(e.message) + '</p></div>';
            return;
        }

        var items = data.items || [];
        if (!items.length) {
            app.innerHTML = '<div class="trivia-card"><p class="trivia-lobby-msg">This game has no items yet. Add questions or content pages first.</p></div>';
            return;
        }

        var current = 0;

        // Build nav bar
        var nav = document.createElement('div');
        nav.className = 'trivia-preview-nav';
        nav.innerHTML =
            '<div class="trivia-preview-nav__left">' +
                '<span class="trivia-preview-badge">PREVIEW</span>' +
                '<strong class="trivia-preview-game-title">' + escH(data.game.title) + '</strong>' +
            '</div>' +
            '<div class="trivia-preview-nav__center">' +
                '<button id="prev-btn" class="trivia-preview-nav-btn" aria-label="Previous item">&#8592; Prev</button>' +
                '<span id="preview-pos" class="trivia-preview-pos">1 / ' + items.length + '</span>' +
                '<button id="next-btn" class="trivia-preview-nav-btn" aria-label="Next item">Next &#8594;</button>' +
            '</div>' +
            '<div class="trivia-preview-nav__right">' +
                '<span id="preview-type-badge" class="trivia-preview-type"></span>' +
                '<a href="javascript:window.close()" class="trivia-preview-nav-btn trivia-preview-close-btn">&#10005; Close</a>' +
            '</div>';

        document.body.appendChild(nav);

        function render(idx) {
            current = idx;
            var item = items[idx];
            document.getElementById('preview-pos').textContent = (idx + 1) + ' / ' + items.length;
            document.getElementById('prev-btn').disabled = (idx === 0);
            document.getElementById('next-btn').disabled = (idx === items.length - 1);

            var typeLabel = item.item_type === 'question' ? 'Question' :
                            item.item_type === 'content'  ? 'Content page' : 'Leaderboard';
            document.getElementById('preview-type-badge').textContent = typeLabel;

            if (item.item_type === 'question' && item.question) {
                renderPreviewQuestion(item.question, idx, items.length);
            } else if (item.item_type === 'content' && item.content) {
                renderPreviewContent(item.content);
            } else if (item.item_type === 'leaderboard') {
                renderPreviewLeaderboard();
            } else {
                app.innerHTML = '<div class="trivia-card"><p class="trivia-lobby-msg" style="color:#dc2626;">Item data missing or deleted.</p></div>';
            }
        }

        document.getElementById('prev-btn').addEventListener('click', function(){ if (current > 0) render(current - 1); });
        document.getElementById('next-btn').addEventListener('click', function(){ if (current < items.length - 1) render(current + 1); });

        // Keyboard nav
        document.addEventListener('keydown', function(e) {
            if (e.key === 'ArrowLeft'  && current > 0)               render(current - 1);
            if (e.key === 'ArrowRight' && current < items.length - 1) render(current + 1);
        });

        render(0);
    }

    function renderPreviewQuestion(q, pos, total) {
        var app = document.getElementById('trivia-app');
        var opts = ['a','b','c','d'].filter(function(l){ return q['option_'+l]; }).map(function(l){
            var isCorrect = (l === q.correct_option);
            return '<button type="button" class="trivia-opt trivia-opt--preview-disabled' +
                   (isCorrect ? ' trivia-opt--preview-correct' : '') +
                   '" disabled aria-label="Option ' + l.toUpperCase() + ': ' + escH(q['option_'+l]) +
                   (isCorrect ? ' (correct answer)' : '') + '">' +
                   '<span class="trivia-opt__letter" aria-hidden="true">' + l.toUpperCase() + '</span>' +
                   '<span class="trivia-opt__text">' + escH(q['option_'+l]) +
                   (isCorrect ? ' <span class="trivia-opt__icon" aria-hidden="true">✓</span>' : '') +
                   '</span></button>';
        }).join('');

        var meta = [];
        if (q.difficulty) meta.push(q.difficulty.replace('_', ' '));
        if (q.category_name) meta.push(q.category_name);
        if (q.tags) meta.push(q.tags);

        var progress = '<div class="trivia-progress" role="progressbar" aria-valuenow="' +
            Math.round(((pos+1)/total)*100) + '" aria-valuemin="0" aria-valuemax="100">' +
            '<div class="trivia-progress__bar" style="width:' + Math.round(((pos+1)/total)*100) + '%"></div>' +
            '<span class="trivia-progress__label">' + (pos+1) + ' / ' + total + '</span></div>';

        app.innerHTML =
            '<div class="trivia-card trivia-card--question trivia-card--preview" role="main">' +
            progress +
            '<div class="trivia-preview-timer-stub" aria-hidden="true">' +
                '<svg class="trivia-timer-ring" viewBox="0 0 48 48">' +
                '<circle class="trivia-timer-ring__track" cx="24" cy="24" r="20"/>' +
                '<circle class="trivia-timer-ring__fill" cx="24" cy="24" r="20" style="stroke-dasharray:125.7;stroke-dashoffset:0;"/>' +
                '</svg>' +
                '<span class="trivia-timer-display">' + q.timer_seconds + 's</span>' +
            '</div>' +
            '<h2 class="trivia-q-text">' + escH(q.question_text) + '</h2>' +
            '<p class="trivia-points-badge">' + q.points + ' pts &bull; ' + q.timer_seconds + 's' +
                (meta.length ? ' &bull; ' + meta.map(escH).join(' &bull; ') : '') + '</p>' +
            '<fieldset class="trivia-options">' +
                '<legend class="trivia-sr-only">Answer options (preview — correct answer shown)</legend>' +
                opts +
            '</fieldset>' +
            '<div class="trivia-preview-note">Preview mode — correct answer highlighted. Options are disabled.</div>' +
            (q.has_explanation && q.explanation ?
                '<div class="trivia-preview-explanation"><strong>Explanation:</strong> ' + escH(q.explanation) + '</div>' : '') +
            '</div>';
    }

    function renderPreviewContent(c) {
        var app = document.getElementById('trivia-app');
        app.innerHTML =
            '<div class="trivia-card trivia-card--content trivia-card--preview" role="main">' +
            '<h2 class="trivia-card__title">' + escH(c.title) + '</h2>' +
            '<div class="trivia-content-body">' + (c.body || '') + '</div>' +
            '<div class="trivia-preview-note">Content page — players see this screen and wait for the host to continue.</div>' +
            '</div>';
    }

    function renderPreviewLeaderboard() {
        var app = document.getElementById('trivia-app');
        var fakePlayers = [
            { rank:1, name:'Alice',   score:210, tied:false },
            { rank:2, name:'Bob',     score:180, tied:false },
            { rank:3, name:'Charlie', score:150, tied:false },
            { rank:4, name:'Diana',   score:150, tied:false },
            { rank:5, name:'Eddie',   score:120, tied:false },
        ];
        var rows = fakePlayers.map(function(p){
            var medal = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
            return '<li class="trivia-lb-row">' +
                '<span class="trivia-lb-rank">' + (medal||p.rank) + '</span>' +
                '<span class="trivia-lb-name">' + escH(p.name) + '</span>' +
                '<span class="trivia-lb-score">' + p.score + ' pts</span></li>';
        }).join('');
        app.innerHTML =
            '<div class="trivia-card trivia-card--leaderboard trivia-card--preview" role="main">' +
            '<h2 class="trivia-card__title">Leaderboard</h2>' +
            '<ol class="trivia-leaderboard" aria-label="Example standings">' + rows + '</ol>' +
            '<div class="trivia-preview-note">Leaderboard — shows live standings at this point. Example players shown.</div>' +
            '</div>';
    }

    // =========================================================================
    // SIMULATION MODE
    // =========================================================================

    var simGameId   = 0;
    var simPlayers  = [];
    var simRunning  = false;
    var simItems    = [];

    async function runSimulation() {
        var app = document.getElementById('trivia-app');
        if (!app) return;

        // Build split-view layout
        document.body.classList.add('trivia-sim-body');

        // Build the split-view wrapper around the existing app div
        var wrap = document.createElement('div');
        wrap.id = 'trivia-sim-wrap';

        var playerPane = document.createElement('div');
        playerPane.id = 'trivia-sim-player';

        var panel = document.createElement('div');
        panel.id = 'trivia-sim-panel';
        panel.innerHTML =
            '<div class="trivia-sim-panel-header">' +
                '<span class="trivia-preview-badge trivia-preview-badge--sim">SIMULATION</span>' +
                '<span id="trivia-sim-status" class="description">Starting up…</span>' +
            '</div>' +
            '<div id="trivia-sim-scoreboard"></div>' +
            '<div id="trivia-sim-log" class="trivia-sim-log"></div>' +
            '<button type="button" id="trivia-sim-stop" class="button trivia-btn-danger" style="margin:.75rem;">Stop &amp; clean up</button>';

        // Move app into the player pane
        app.parentNode.insertBefore(wrap, app);
        playerPane.appendChild(app);
        wrap.appendChild(playerPane);
        wrap.appendChild(panel);

        setStatus('Creating simulation game…');

        try {
            var created = await apiFetch(API + '/host/simulate/create', {
                method: 'POST',
                body  : JSON.stringify({ game_id: GAME_ID }),
            });
            simGameId = created.sim_game_id;
            simLog('Shadow game created (id=' + simGameId + ', ' + created.item_count + ' items)');
        } catch(e) {
            setStatus('Failed: ' + e.message, true);
            return;
        }

        // Register fake players
        var playerCount = Math.max(1, Math.min(20, PARAMS.players));
        var names = ['Alex','Blake','Casey','Dana','Eli','Faye','Gray','Hana',
                     'Ivan','Jade','Kai','Luna','Max','Nova','Owen','Piper',
                     'Quinn','Reed','Sam','Tess'];
        simPlayers = [];
        setStatus('Registering ' + playerCount + ' fake players…');

        for (var i = 0; i < playerCount; i++) {
            try {
                var reg = await registerFakePlayer(names[i] || ('Player '+(i+1)), simGameId);
                simPlayers.push({ id: reg.player_id, name: names[i], score: 0, cookie: reg.cookie });
                simLog('Registered: ' + names[i]);
            } catch(e) {
                simLog('Register failed for ' + names[i] + ': ' + e.message, true);
            }
        }

        renderScoreboard();

        // Register cleanup on tab close
        window.addEventListener('beforeunload', function(){
            if (simGameId) {
                var fd = new FormData();
                fd.append('action', 'a11ytrivia_sim_cleanup');
                fd.append('sim_game_id', simGameId);
                navigator.sendBeacon(AJAXURL, fd);
            }
        });

        document.getElementById('trivia-sim-stop').addEventListener('click', async function(){
            await stopSimulation();
        });

        simRunning = true;
        setStatus('Running…');
        await runSimLoop(simGameId);
    }

    async function registerFakePlayer(name, gameId) {
        // Direct DB insert via a dedicated sim registration that targets a specific game_id
        // We use the normal register endpoint but the sim game is active for a moment
        // Better: use a direct REST call that accepts game_id
        // Use apiFetch which handles nonce correctly
        return await apiFetch(API + '/sim/' + gameId + '/register', {
            method: 'POST',
            body  : JSON.stringify({
                name : name,
                email: 'sim_' + Date.now() + '_' + Math.random().toFixed(4) + '@sim.test',
            }),
        });
    }

    async function runSimLoop(gameId) {
        // Advance through all phases automatically
        var prevPhase = '';
        var maxCycles = 200;
        var cycle     = 0;
        var speed     = PARAMS.speed > 0 ? PARAMS.speed * 1000 : null; // ms

        while (simRunning && cycle++ < maxCycles) {
            var state;
            try {
                state = await apiFetch(API + '/sim/' + gameId + '/state');
            } catch(e) { simLog('State poll failed: ' + e.message, true); break; }

            var phase = state.phase;
            if (phase === 'finished') {
                setStatus('Simulation complete!');
                simLog('Game finished.');
                renderSimPlayerView(state);
                renderFinalScoreboard(state);
                break;
            }
            if (phase === 'no_game') { simLog('Game not found — may have been cleaned up.', true); break; }

            if (phase !== prevPhase) {
                simLog('Phase: ' + phase);
                renderSimPlayerView(state);
                prevPhase = phase;
            }

            if (phase === 'lobby') {
                // Advance to first item
                await advanceSim(gameId);
            } else if (phase === 'question') {
                // Wait for answer speed then submit answers
                var wait = speed !== null ? speed : (3000 + Math.random() * 7000);
                await sleep(Math.min(wait, (state.question.timer_seconds - 1) * 1000));
                await submitFakeAnswers(gameId, state);
                await advanceSim(gameId);
            } else if (phase === 'content') {
                await sleep(1500);
                await advanceSim(gameId);
            } else if (phase === 'leaderboard') {
                renderScoreboardFromState(state);
                await sleep(2000);
                await advanceSim(gameId);
            } else if (phase === 'interstitial') {
                await sleep(800);
                await advanceSim(gameId);
            } else if (phase === 'reveal') {
                await sleep(1000);
                await advanceSim(gameId);
            } else if (phase === 'explanation') {
                await sleep(1500);
                await advanceSim(gameId);
            } else if (phase === 'tiebreaker') {
                await sleep(speed !== null ? speed : 3000);
                await submitFakeAnswers(gameId, state);
                await advanceSim(gameId);
            } else if (phase === 'tb_reveal') {
                await sleep(1500);
                await advanceSim(gameId);
            } else {
                // Unknown phase — just advance
                await sleep(500);
                await advanceSim(gameId);
            }
        }
    }

    async function submitFakeAnswers(gameId, state) {
        var options  = ['a','b','c','d'].filter(function(l){ return state.question && state.question['option_'+l]; });
        var correct  = state.question ? state.question.correct_option : 'a';
        var accuracy = PARAMS.accuracy / 100;

        for (var i = 0; i < simPlayers.length; i++) {
            var p      = simPlayers[i];
            var choice = Math.random() < accuracy ? correct : options[Math.floor(Math.random()*options.length)];
            try {
                await apiFetch(API + '/sim/' + gameId + '/answer', {
                    method : 'POST',
                    body   : JSON.stringify({ player_id: p.id, choice: choice }),
                });
                if (choice === correct) {
                    p.score += (state.question ? parseInt(state.question.points,10) : 10);
                }
            } catch(e) { /* answer may fail if time expired — ignore */ }
        }
        renderScoreboard();
    }

    async function advanceSim(gameId) {
        try {
            await apiFetch(API + '/sim/' + gameId + '/advance', { method: 'POST' });
        } catch(e) { simLog('Advance failed: ' + e.message, true); }
    }

    async function stopSimulation() {
        simRunning = false;
        if (!simGameId) return;
        setStatus('Cleaning up…');
        try {
            await apiFetch(API + '/host/simulate/' + simGameId + '/destroy', { method: 'POST' });
            simGameId = 0;
            setStatus('Stopped. Shadow game deleted.');
            simLog('Simulation stopped and cleaned up.');
        } catch(e) {
            simLog('Cleanup failed: ' + e.message, true);
        }
    }

    function renderSimPlayerView(state) {
        var app = document.getElementById('trivia-app');
        if (!app) return;
        var phase = state.phase;

        if (phase === 'lobby') {
            app.innerHTML = '<div class="trivia-card trivia-card--lobby"><h2 class="trivia-card__title">Waiting for game to start…</h2><div class="trivia-lobby-spinner" aria-hidden="true"></div></div>';
        } else if (phase === 'content' && state.content) {
            app.innerHTML = '<div class="trivia-card trivia-card--content"><h2 class="trivia-card__title">' + escH(state.content.title) + '</h2><div class="trivia-content-body">' + (state.content.body||'') + '</div></div>';
        } else if (phase === 'question' && state.question) {
            var q    = state.question;
            var opts = ['a','b','c','d'].filter(function(l){return q['option_'+l];}).map(function(l){
                return '<button class="trivia-opt" disabled>' +
                    '<span class="trivia-opt__letter">'+l.toUpperCase()+'</span>' +
                    '<span class="trivia-opt__text">'+escH(q['option_'+l])+'</span></button>';
            }).join('');
            app.innerHTML = '<div class="trivia-card trivia-card--question">' +
                '<h2 class="trivia-q-text">' + escH(q.question_text) + '</h2>' +
                '<p class="trivia-points-badge">' + q.points + ' pts &bull; ' + q.timer_seconds + 's</p>' +
                '<fieldset class="trivia-options"><legend class="trivia-sr-only">Options</legend>' + opts + '</fieldset>' +
                '<p class="trivia-answer-count" style="text-align:center;margin-top:.75rem;font-style:italic;color:#6b7280;">Fake players answering…</p>' +
                '</div>';
        } else if (phase === 'reveal' && state.question) {
            var q2 = state.question;
            var opts2 = ['a','b','c','d'].filter(function(l){return q2['option_'+l];}).map(function(l){
                var ok = l===q2.correct_option;
                return '<div class="trivia-opt trivia-opt--reveal '+(ok?'trivia-opt--correct':'trivia-opt--wrong')+'">' +
                    '<span class="trivia-opt__letter">'+l.toUpperCase()+'</span>' +
                    '<span class="trivia-opt__text">'+escH(q2['option_'+l])+(ok?' ✓':'')+'</span></div>';
            }).join('');
            app.innerHTML = '<div class="trivia-card trivia-card--reveal">' +
                '<h2 class="trivia-card__title">Answer revealed</h2>' +
                '<fieldset class="trivia-options trivia-options--reveal"><legend class="trivia-sr-only">Options</legend>' + opts2 + '</fieldset></div>';
        } else if (phase === 'leaderboard' || phase === 'interstitial') {
            renderScoreboardFromState(state);
            if (phase === 'leaderboard' && state.leaderboard) {
                var rows = (state.leaderboard||[]).map(function(p){
                    var medal = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
                    return '<li class="trivia-lb-row"><span class="trivia-lb-rank">'+(medal||p.rank)+'</span><span class="trivia-lb-name">'+escH(p.name)+'</span><span class="trivia-lb-score">'+p.score+' pts</span></li>';
                }).join('');
                app.innerHTML = '<div class="trivia-card trivia-card--leaderboard"><h2 class="trivia-card__title">Leaderboard</h2><ol class="trivia-leaderboard">' + rows + '</ol></div>';
            } else {
                app.innerHTML = '<div class="trivia-card trivia-card--interstitial" style="text-align:center;"><h2 class="trivia-card__title">Stand by…</h2><div class="trivia-lobby-spinner" aria-hidden="true"></div></div>';
            }
        } else if (phase === 'finished') {
            renderFinalScoreboard(state);
        }
    }

    function renderScoreboard() {
        var el = document.getElementById('trivia-sim-scoreboard');
        if (!el || !simPlayers.length) return;
        var sorted = simPlayers.slice().sort(function(a,b){ return b.score - a.score; });
        el.innerHTML = '<table class="widefat" style="font-size:.8rem;"><thead><tr><th>#</th><th>Player</th><th>Score</th></tr></thead><tbody>' +
            sorted.map(function(p,i){
                return '<tr><td>'+(i+1)+'</td><td>'+escH(p.name)+'</td><td>'+p.score+'</td></tr>';
            }).join('') + '</tbody></table>';
    }

    function renderScoreboardFromState(state) {
        if (!state.leaderboard) { renderScoreboard(); return; }
        var el = document.getElementById('trivia-sim-scoreboard');
        if (!el) return;
        el.innerHTML = '<table class="widefat" style="font-size:.8rem;"><thead><tr><th>#</th><th>Player</th><th>Score</th></tr></thead><tbody>' +
            state.leaderboard.map(function(p){
                return '<tr><td>'+p.rank+'</td><td>'+escH(p.name)+'</td><td>'+p.score+'</td></tr>';
            }).join('') + '</tbody></table>';
    }

    function renderFinalScoreboard(state) {
        renderScoreboardFromState(state);
        var app = document.getElementById('trivia-app');
        if (!app) return;
        var rows = ((state.leaderboard)||[]).map(function(p){
            var medal = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
            return '<li class="trivia-lb-row"><span class="trivia-lb-rank">'+(medal||p.rank)+'</span><span class="trivia-lb-name">'+escH(p.name)+'</span><span class="trivia-lb-score">'+p.score+' pts</span></li>';
        }).join('');
        app.innerHTML = '<div class="trivia-card trivia-card--finished" style="text-align:center;">' +
            '<h2 class="trivia-card__title">Game over!</h2>' +
            '<ol class="trivia-leaderboard">' + rows + '</ol></div>';
    }

    function setStatus(msg, isError) {
        var el = document.getElementById('trivia-sim-status');
        if (el) { el.textContent = msg; el.style.color = isError ? '#dc2626' : ''; }
    }

    function simLog(msg, isError) {
        var el = document.getElementById('trivia-sim-log');
        if (!el) return;
        var line = document.createElement('div');
        line.textContent = new Date().toLocaleTimeString() + ' — ' + msg;
        if (isError) line.style.color = '#dc2626';
        el.appendChild(line);
        el.scrollTop = el.scrollHeight;
    }

    function sleep(ms) {
        return new Promise(function(resolve){ setTimeout(resolve, ms); });
    }

    // =========================================================================
    // Boot
    // =========================================================================
    function boot() {
        if (MODE === 'preview')  runPreview();
        if (MODE === 'simulate') runSimulation();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

}());
