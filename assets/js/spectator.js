/**
 * a11yTrivia — Spectator JS
 * Public read-only live view of the active game.
 * Reuses player UI rendering, strips all interactivity.
 * No registration, no answer submission.
 */
( function () {
    'use strict';

    var CFG   = window.TriviaSpectator || {};
    var API   = CFG.api   || '/wp-json/a11ytrivia/v1';
    var NONCE = CFG.nonce || '';

    // Phase labels for stats badge
    var PHASE_LABELS = {
        no_game     : '',
        lobby       : 'Waiting to start',
        question    : 'Question',
        poll        : 'Poll',
        tiebreaker  : 'Sudden Death',
        reveal      : 'Answer',
        explanation : 'Explanation',
        review      : 'Review',
        interstitial: 'Between items',
        poll_results: 'Poll Results',
        content     : 'Content',
        leaderboard : 'Leaderboard',
        tb_reveal   : 'Tiebreaker Result',
        finished    : 'Game Over',
    };

    // Adaptive polling intervals (ms) — same philosophy as player.js
    var INTERVALS = {
        no_game     : 5000,
        lobby       : 2000,
        question    : 1500,
        poll        : 1500,
        tiebreaker  : 1500,
        reveal      : 3000,
        explanation : 3000,
        review      : 3000,
        interstitial: 2500,
        poll_results: 2000,
        content     : 3000,
        leaderboard : 3000,
        tb_reveal   : 3000,
        finished    : 8000,
    };

    var appState = {
        phase      : null,
        questionId : null,
        timerHandle: null,
    };

    // -------------------------------------------------------------------------
    // Fetch — uses REST nonce for authenticated endpoints
    // -------------------------------------------------------------------------
    async function fetchState() {
        var sep = API.indexOf('?') > -1 ? '&' : '?';
        var wrap = document.querySelector('.trivia-spectator-wrap');
        var gid  = wrap ? parseInt(wrap.getAttribute('data-game-id'), 10) || 0 : 0;
        var res = await fetch(
            API + '/game-state' + sep + (gid ? 'game_id=' + gid + '&' : '') + '_wpnonce=' + encodeURIComponent(NONCE),
            { headers: { 'X-WP-Nonce': NONCE }, credentials: 'same-origin' }
        );
        return res.json();
    }

    function escH(s) {
        return String(s || '')
            .replace(/&/g,'&amp;').replace(/</g,'&lt;')
            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // -------------------------------------------------------------------------
    // Polling
    // -------------------------------------------------------------------------
    var pollTimer = null;

    function scheduleNext(phase) {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(doPoll, INTERVALS[phase] || 3000);
    }

    function startPolling() { doPoll(); }

    async function doPoll() {
        try {
            var data = await fetchState();
            handleState(data);
            scheduleNext(data.phase);
        } catch(e) {
            // Network hiccup — retry after a pause
            pollTimer = setTimeout(doPoll, 4000);
        }
    }

    // -------------------------------------------------------------------------
    // State handler
    // -------------------------------------------------------------------------
    function handleState(data) {
        var phase = data.phase || 'no_game';

        updateStats(data, phase);

        // Only re-render on phase change or new question
        var qId = data.question ? data.question.id : null;
        var changed = (phase !== appState.phase || qId !== appState.questionId);

        appState.phase      = phase;
        appState.questionId = qId;

        // Always refresh counts during active question/poll
        if ( !changed ) {
            if ( phase === 'question' || phase === 'poll' || phase === 'tiebreaker' ) {
                updateAnsweredStat(data);
            }
            if ( phase === 'poll_results' && data.poll_results ) {
                refreshPollBars(data.poll_results, data.question);
            }
            return;
        }

        // Full re-render
        switch (phase) {
            case 'no_game'     : renderNoGame();               break;
            case 'lobby'       : renderLobby(data);            break;
            case 'question'    : renderQuestion(data, false);  break;
            case 'poll'        : renderQuestion(data, false);  break;
            case 'tiebreaker'  : renderQuestion(data, true);   break;
            case 'reveal'      : renderReveal(data);           break;
            case 'explanation' : renderExplanation(data);      break;
            case 'review'      : renderReview();               break;
            case 'interstitial': renderInterstitial();         break;
            case 'poll_results': renderPollResults(data);      break;
            case 'content'     : renderContent(data);          break;
            case 'leaderboard' : renderLeaderboard(data);      break;
            case 'tb_reveal'   : renderReveal(data);           break;
            case 'finished'    : renderFinished(data);         break;
            default            : renderNoGame();
        }
    }

    // -------------------------------------------------------------------------
    // Stats bar
    // -------------------------------------------------------------------------
    function updateStats(data, phase) {
        // Registered count
        var regEl = document.getElementById('trivia-spec-reg-num');
        if (regEl) regEl.textContent = data.registered_count || 0;

        // Phase badge
        var badgeEl = document.getElementById('trivia-spec-phase-badge');
        if (badgeEl) {
            var label = PHASE_LABELS[phase] || '';
            badgeEl.textContent  = label;
            badgeEl.className    = 'trivia-spec-phase-badge' +
                (label ? ' trivia-spec-phase-badge--' + phase : '');
        }

        updateAnsweredStat(data);
    }

    function updateAnsweredStat(data) {
        var phase   = data.phase;
        var active  = phase === 'question' || phase === 'poll' || phase === 'tiebreaker';
        var wrap    = document.getElementById('trivia-spec-answered-wrap');
        var numEl   = document.getElementById('trivia-spec-ans-num');
        var barEl   = document.getElementById('trivia-spec-progress-bar');
        var barWrap = document.getElementById('trivia-spec-progress-bar-wrap');

        if (wrap) wrap.style.display = active ? '' : 'none';
        if (!active) return;

        var answered   = data.answered_count   || 0;
        var registered = data.registered_count || 1;
        var pct        = Math.round((answered / registered) * 100);

        if (numEl)   numEl.textContent = answered + ' / ' + registered;
        if (barEl)   barEl.style.width = pct + '%';
        if (barWrap) barWrap.setAttribute('aria-valuenow', pct);
    }

    // -------------------------------------------------------------------------
    // App div helper
    // -------------------------------------------------------------------------
    function app() { return document.getElementById('trivia-app'); }

    function setApp(html) {
        var el = app();
        if (el) el.innerHTML = html;
    }

    // -------------------------------------------------------------------------
    // Phase renderers — use same player CSS classes, options non-interactive
    // -------------------------------------------------------------------------

    function renderNoGame() {
        stopTimer();
        setApp(
            '<div class="trivia-card trivia-card--lobby">' +
            '<h2 class="trivia-card__title">No game currently in progress</h2>' +
            '<p class="trivia-lobby-msg">Check back soon — the next game will appear here automatically.</p>' +
            '</div>'
        );
    }

    function renderLobby(data) {
        stopTimer();
        var count = data.registered_count || 0;
        setApp(
            '<div class="trivia-card trivia-card--lobby">' +
            '<h2 class="trivia-card__title">Game starting soon…</h2>' +
            '<p class="trivia-lobby-msg">' +
                '<span class="trivia-spec-lobby-count">' + count + '</span> ' +
                (count === 1 ? 'player has' : 'players have') + ' joined' +
            '</p>' +
            '<div class="trivia-lobby-spinner" aria-hidden="true"></div>' +
            '</div>'
        );
    }

    function renderQuestion(data, isTiebreaker) {
        var q = data.question;
        if (!q) return;

        var letters = ['a','b','c','d'].filter(function(l){ return q['option_'+l]; });
        var opts    = letters.map(function(l) {
            return '<div class="trivia-opt trivia-opt--spectator" aria-label="Option ' + l.toUpperCase() + ': ' + escH(q['option_'+l]) + '">' +
                '<span class="trivia-opt__letter" aria-hidden="true">' + l.toUpperCase() + '</span>' +
                '<span class="trivia-opt__text">' + escH(q['option_'+l]) + '</span>' +
            '</div>';
        }).join('');

        var badge = isTiebreaker
            ? '<div class="trivia-tiebreaker-badge">⚡ Sudden Death Tiebreaker</div>'
            : ( q.question_type === 'poll' ? '<div class="trivia-poll-badge">📊 Poll</div>' : '' );

        var type = q.question_type || 'multiple_choice';
        var isTextType = type === 'short_answer' || type === 'long_answer';
        var isSlider   = type === 'slider';

        var inputHtml = '';
        if (isTextType) {
            inputHtml = '<div class="trivia-spec-text-placeholder">Players are typing their answers…</div>';
        } else if (isSlider) {
            var meta = {};
            try { meta = JSON.parse(q.question_meta || '{}'); } catch(e){}
            inputHtml =
                '<div class="trivia-spec-slider-wrap">' +
                '<div class="trivia-spec-slider-range">' +
                    '<span>' + (meta.min||0) + '</span>' +
                    '<input type="range" min="' + (meta.min||0) + '" max="' + (meta.max||100) + '" step="' + (meta.step||1) + '" value="' + Math.round(((meta.min||0)+(meta.max||100))/2) + '" disabled class="trivia-slider" aria-label="Slider (spectator view)">' +
                    '<span>' + (meta.max||100) + '</span>' +
                '</div>' +
                '<p class="trivia-spec-slider-hint">Players are submitting their answers…</p>' +
                '</div>';
        }

        setApp(
            '<div class="trivia-card trivia-card--question trivia-card--spectator">' +
            badge +
            '<div class="trivia-timer-wrap" aria-hidden="true">' +
                '<svg class="trivia-timer-ring" viewBox="0 0 48 48">' +
                    '<circle class="trivia-timer-ring__track" cx="24" cy="24" r="20"/>' +
                    '<circle class="trivia-timer-ring__fill" id="trivia-spec-timer-ring" cx="24" cy="24" r="20"/>' +
                '</svg>' +
                '<span class="trivia-timer-display" id="trivia-spec-timer-val">' + q.timer_seconds + '</span>' +
            '</div>' +
            '<h2 class="trivia-q-text">' + escH(q.question_text) + '</h2>' +
            '<p class="trivia-points-badge">' + q.points + ' pts &bull; ' + q.timer_seconds + 's</p>' +
            ( !isTextType && !isSlider
                ? '<div class="trivia-options trivia-options--spectator" role="list">' + opts + '</div>'
                : inputHtml
            ) +
            '<div class="trivia-spec-watching">Spectating — answers locked for viewers</div>' +
            '</div>'
        );

        startTimer(data.released_at, q.timer_seconds);
    }

    function renderReveal(data) {
        stopTimer();
        var q = data.question;
        if (!q) return;

        var meta = {};
        try { meta = JSON.parse(q.question_meta || '{}'); } catch(e) {}
        var type = q.question_type || 'multiple_choice';
        var label = function(l) {
            if (q['option_'+l]) return q['option_'+l];
            return type === 'true_false' ? (l === 'a' ? 'True' : (l === 'b' ? 'False' : '')) : '';
        };
        var correctSet = type === 'multi_select' ? (meta.correct_options || []) : [q.correct_option];
        var body;
        if (type === 'slider') {
            var tol = parseFloat(meta.tolerance) || 0;
            body = '<p class="trivia-spec-answer">Correct answer: <strong>' + escH(meta.correct) + '</strong></p>' +
                   (tol > 0 ? '<p class="trivia-spec-slider-hint">Within ' + escH(tol) + ' earns half points</p>' : '');
        } else if (type === 'short_answer' || type === 'long_answer') {
            var acc = [meta.correct_text].concat(meta.alt_answers || []).filter(Boolean);
            body = acc.length ? '<p class="trivia-spec-answer">Accepted: <strong>' + acc.map(escH).join(', ') + '</strong></p>'
                              : '<p class="trivia-spec-slider-hint">The host marks written answers.</p>';
        } else {
            body = '<ul class="trivia-options trivia-options--reveal trivia-options--spectator" aria-label="Answer options" style="list-style:none;padding:0;margin:0 0 1rem">' +
                ['a','b','c','d'].filter(function(l){ return label(l); }).map(function(l) {
                    var isCorrect = correctSet.indexOf(l) > -1;
                    var cls = 'trivia-opt trivia-opt--spectator' +
                        (isCorrect ? ' trivia-opt--correct' : ' trivia-opt--wrong trivia-opt--spectator-wrong');
                    return '<li class="' + cls + '">' +
                        '<span class="trivia-opt__letter" aria-hidden="true">' + l.toUpperCase() + '</span>' +
                        '<span class="trivia-opt__text">' + escH(label(l)) +
                            (isCorrect ? ' <span class="trivia-opt__icon" aria-hidden="true">✓</span><span class="trivia-sr-only"> (correct answer)</span>' : '') +
                        '</span></li>';
                }).join('') + '</ul>';
        }

        setApp(
            '<div class="trivia-card trivia-card--reveal trivia-card--spectator">' +
            '<p class="trivia-reveal-label">Answer Revealed</p>' +
            '<h2 class="trivia-q-text">' + escH(q.question_text) + '</h2>' +
            body +
            '</div>'
        );
    }

    function renderExplanation(data) {
        stopTimer();
        var q = data.question;
        setApp(
            '<div class="trivia-card trivia-card--explanation trivia-card--spectator">' +
            '<p class="trivia-reveal-label">Did you know?</p>' +
            '<div class="trivia-explanation-text">' + escH(q ? q.explanation || '' : '') + '</div>' +
            '</div>'
        );
    }

    function renderReview() {
        stopTimer();
        setApp(
            '<div class="trivia-card trivia-card--waiting trivia-card--spectator">' +
            '<h2 class="trivia-card__title">Host is reviewing answers…</h2>' +
            '<p class="trivia-lobby-msg">Scores will update shortly.</p>' +
            '<div class="trivia-lobby-spinner" aria-hidden="true"></div>' +
            '</div>'
        );
    }

    function renderInterstitial() {
        stopTimer();
        setApp(
            '<div class="trivia-card trivia-card--waiting trivia-card--spectator">' +
            '<h2 class="trivia-card__title">Next question coming up…</h2>' +
            '<div class="trivia-lobby-spinner" aria-hidden="true"></div>' +
            '</div>'
        );
    }

    function renderPollResults(data) {
        stopTimer();
        var q   = data.question;
        var res = data.poll_results;
        if (!q || !res) return;

        var letters = ['a','b','c','d'].filter(function(l){ return q['option_'+l]; });
        var COLORS  = { a:'#3b82f6', b:'#8b5cf6', c:'#10b981', d:'#f59e0b' };

        var bars = letters.map(function(l) {
            var pct   = res.results[l] ? res.results[l].percent : 0;
            var count = res.results[l] ? res.results[l].count   : 0;
            return '<div class="trivia-spec-poll-row">' +
                '<span class="trivia-spec-poll-letter">' + l.toUpperCase() + '</span>' +
                '<span class="trivia-spec-poll-text">' + escH(q['option_'+l]) + '</span>' +
                '<div class="trivia-spec-poll-bar-wrap">' +
                    '<div class="trivia-spec-poll-bar" id="trivia-spec-bar-' + l + '" style="width:' + pct + '%;background:' + COLORS[l] + ';" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"></div>' +
                '</div>' +
                '<span class="trivia-spec-poll-pct" id="trivia-spec-pct-' + l + '">' + pct + '%</span>' +
                '<span class="trivia-spec-poll-count" id="trivia-spec-cnt-' + l + '">(' + count + ')</span>' +
            '</div>';
        }).join('');

        setApp(
            '<div class="trivia-card trivia-card--poll-results trivia-card--spectator">' +
            '<p class="trivia-reveal-label">Poll Results</p>' +
            '<h2 class="trivia-q-text">' + escH(q.question_text) + '</h2>' +
            '<div class="trivia-spec-poll-bars">' + bars + '</div>' +
            '<p class="trivia-spec-poll-total">' + (res.total || 0) + ' responses</p>' +
            '</div>'
        );
    }

    function refreshPollBars(res, q) {
        if (!q) return;
        ['a','b','c','d'].forEach(function(l) {
            var pct   = res.results[l] ? res.results[l].percent : 0;
            var count = res.results[l] ? res.results[l].count   : 0;
            var bar   = document.getElementById('trivia-spec-bar-' + l);
            var pctEl = document.getElementById('trivia-spec-pct-' + l);
            var cntEl = document.getElementById('trivia-spec-cnt-' + l);
            if (bar)   { bar.style.width = pct + '%'; bar.setAttribute('aria-valuenow', pct); }
            if (pctEl) pctEl.textContent = pct + '%';
            if (cntEl) cntEl.textContent = '(' + count + ')';
        });
    }

    function renderContent(data) {
        stopTimer();
        var c = data.content;
        setApp(
            '<div class="trivia-card trivia-card--content trivia-card--spectator">' +
            '<h2 class="trivia-card__title">' + escH(c ? c.title : '') + '</h2>' +
            '<div class="trivia-content-body">' + (c ? c.body || '' : '') + '</div>' +
            '</div>'
        );
    }

    function renderLeaderboard(data) {
        stopTimer();
        var board = data.leaderboard || [];
        var rows  = board.map(function(p) {
            var medal = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
            return '<li class="trivia-lb-row' + (p.tied ? ' trivia-lb-row--tied' : '') + '">' +
                '<span class="trivia-lb-rank">' + (medal || p.rank) + '</span>' +
                '<span class="trivia-lb-name">' + escH(p.name) + '</span>' +
                '<span class="trivia-lb-score">' + p.score + ' pts</span>' +
            '</li>';
        }).join('');

        setApp(
            '<div class="trivia-card trivia-card--leaderboard trivia-card--spectator">' +
            '<h2 class="trivia-card__title">Leaderboard</h2>' +
            '<ol class="trivia-leaderboard" aria-label="Current standings">' +
            ( rows || '<li class="trivia-lb-row"><span class="trivia-lb-name">No scores yet</span></li>' ) +
            '</ol>' +
            '</div>'
        );
    }

    function renderFinished(data) {
        stopTimer();
        var board = data.leaderboard || [];
        var rows  = board.map(function(p) {
            var medal = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
            return '<li class="trivia-lb-row' + (p.tied ? ' trivia-lb-row--tied' : '') + '">' +
                '<span class="trivia-lb-rank">' + (medal || p.rank) + '</span>' +
                '<span class="trivia-lb-name">' + escH(p.name) + '</span>' +
                '<span class="trivia-lb-score">' + p.score + ' pts</span>' +
            '</li>';
        }).join('');

        setApp(
            '<div class="trivia-card trivia-card--finished trivia-card--spectator">' +
            '<h2 class="trivia-card__title">🏆 Game Over — Final Results</h2>' +
            '<ol class="trivia-leaderboard" aria-label="Final standings">' +
            ( rows || '<li class="trivia-lb-row"><span class="trivia-lb-name">No scores recorded</span></li>' ) +
            '</ol>' +
            '</div>'
        );
    }

    // -------------------------------------------------------------------------
    // Timer — same ring animation as player.js
    // -------------------------------------------------------------------------
    function stopTimer() {
        if (appState.timerHandle) {
            cancelAnimationFrame(appState.timerHandle);
            appState.timerHandle = null;
        }
    }

    function startTimer(releasedAt, seconds) {
        stopTimer();
        if (!releasedAt || !seconds) return;

        var CIRCUMFERENCE = 2 * Math.PI * 20; // r=20
        var deadline      = new Date(releasedAt.replace(' ','T') + 'Z').getTime() + seconds * 1000;

        function tick() {
            var remaining = Math.max(0, (deadline - Date.now()) / 1000);
            var ratio     = remaining / seconds;

            var ringEl = document.getElementById('trivia-spec-timer-ring');
            var valEl  = document.getElementById('trivia-spec-timer-val');

            if (ringEl) {
                ringEl.style.strokeDasharray  = CIRCUMFERENCE;
                ringEl.style.strokeDashoffset = CIRCUMFERENCE * (1 - ratio);
            }
            if (valEl) valEl.textContent = Math.ceil(remaining);

            if (remaining > 0) {
                appState.timerHandle = requestAnimationFrame(tick);
            }
        }
        appState.timerHandle = requestAnimationFrame(tick);
    }

    // -------------------------------------------------------------------------
    // Boot
    // -------------------------------------------------------------------------
    function boot() {
        startPolling();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

}() );
