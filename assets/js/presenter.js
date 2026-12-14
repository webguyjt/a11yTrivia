/**
 * a11yTrivia — Presenter / Confidence Monitor JS
 * Full-screen host display that auto-follows game state.
 * Polls /game-state every 2s, renders each phase with large readable UI.
 */
(function () {
    'use strict';

    var CFG    = window.TriviaPresenter || {};
    var API    = CFG.api     || '/wp-json/a11ytrivia/v1';
    var NONCE  = CFG.nonce   || '';
    var GAME_ID= CFG.game_id || 0;

    var state = {
        phase     : null,
        questionId: null,
        pollTimer : null,
    };

    // -------------------------------------------------------------------------
    // Fetch
    // -------------------------------------------------------------------------
    async function apiFetch(url) {
        var sep = url.indexOf('?') > -1 ? '&' : '?';
        var res = await fetch(url + sep + '_wpnonce=' + encodeURIComponent(NONCE), {
            headers    : { 'X-WP-Nonce': NONCE },
            credentials: 'same-origin',
        });
        return res.json();
    }

    function esc(s) {
        return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // -------------------------------------------------------------------------
    // Polling — adaptive like player.js
    // -------------------------------------------------------------------------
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

    var pollTimer = null;

    function scheduleNext(phase) {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(doPoll, INTERVALS[phase] || 2000);
    }

    function startPolling() { doPoll(); }

    async function doPoll() {
        try {
            var url = API + '/game-state' + (GAME_ID ? '?game_id=' + GAME_ID : '');
            var data = await apiFetch(url);
            handleState(data);
            scheduleNext(data.phase);
        } catch(e) {
            setTimeout(doPoll, 3000);
        }
    }

    // -------------------------------------------------------------------------
    // State handler
    // -------------------------------------------------------------------------
    function handleState(data) {
        var phase = data.phase || 'no_game';

        // Update toolbar
        updatePhase(phase);
        updateStats(data);

        // Only re-render on phase or question change
        var qId = data.question ? data.question.id : null;
        if (phase === state.phase && qId === state.questionId) {
            // Same phase — just refresh counts on question/poll
            if (phase === 'question' || phase === 'poll' || phase === 'tiebreaker') {
                updateAnsweredBar(data);
            }
            if (phase === 'poll_results' && data.poll_results) {
                updatePollChart(data);
            }
            return;
        }

        state.phase      = phase;
        state.questionId = qId;

        switch (phase) {
            case 'no_game'    : renderWaiting('No active game.');           break;
            case 'lobby'      : renderLobby(data);                          break;
            case 'question'   : renderQuestion(data);                       break;
            case 'poll'       : renderPoll(data);                           break;
            case 'tiebreaker' : renderQuestion(data, true);                 break;
            case 'reveal'     : renderReveal(data);                         break;
            case 'explanation': renderExplanation(data);                    break;
            case 'review'     : renderReview(data);                         break;
            case 'interstitial': renderInterstitial(data);                  break;
            case 'poll_results': renderPollResults(data);                   break;
            case 'content'    : renderContent(data);                        break;
            case 'leaderboard': renderLeaderboard(data);                    break;
            case 'tb_reveal'  : renderTbReveal(data);                       break;
            case 'finished'   : renderFinished(data);                       break;
            default           : renderWaiting('Loading…');
        }
    }

    // -------------------------------------------------------------------------
    // Toolbar helpers
    // -------------------------------------------------------------------------
    var PHASE_LABELS = {
        no_game:'No Game', lobby:'Lobby', question:'Question',
        poll:'Poll', tiebreaker:'Sudden Death', reveal:'Answer',
        explanation:'Explanation', review:'Review', interstitial:'Between Items',
        poll_results:'Poll Results', content:'Content', leaderboard:'Leaderboard',
        tb_reveal:'Tiebreaker Result', finished:'Finished',
    };

    function updatePhase(phase) {
        var el = document.getElementById('presenter-phase-badge');
        if (el) {
            el.textContent = PHASE_LABELS[phase] || phase;
            el.className   = 'presenter-phase-badge presenter-phase--' + phase;
        }
    }

    function updateStats(data) {
        var countEl = document.getElementById('presenter-player-count');
        if (countEl) countEl.textContent = data.registered_count || 0;

        var posEl = document.getElementById('presenter-item-pos');
        var posWrap = document.getElementById('presenter-item-counter');
        if (posEl && data.total_items) {
            posEl.textContent = (data.current_position + 1) + ' / ' + data.total_items;
            if (posWrap) posWrap.style.display = '';
        }

        updateAnsweredBar(data);
    }

    function updateAnsweredBar(data) {
        var wrap = document.getElementById('presenter-progress-wrap');
        var bar  = document.getElementById('presenter-answered-bar');
        var txt  = document.getElementById('presenter-answered-text');
        var active = data.phase === 'question' || data.phase === 'poll' || data.phase === 'tiebreaker';

        if (wrap) wrap.style.display = active ? '' : 'none';
        if (!active) return;

        var answered  = data.answered_count   || 0;
        var registered= data.registered_count || 1;
        var pct       = Math.round((answered / registered) * 100);

        if (bar) bar.style.width = pct + '%';
        if (txt) txt.textContent = answered + ' / ' + registered;
    }

    // -------------------------------------------------------------------------
    // Stage helpers
    // -------------------------------------------------------------------------
    function setStage(html) {
        var el = document.getElementById('presenter-content');
        if (el) el.innerHTML = html;
    }

    function getGameTitle() {
        var el = document.getElementById('presenter-game-title');
        return el ? el.textContent : '';
    }

    function metaOf(q) {
        try { return q.question_meta ? JSON.parse(q.question_meta) : {}; } catch (e) { return {}; }
    }
    function optText(q, l) {
        if (q['option_'+l]) return q['option_'+l];
        if (q.question_type === 'true_false') return l === 'a' ? 'True' : (l === 'b' ? 'False' : '');
        return '';
    }
    // Slider and written questions have no option list; show the answer as plain facts.
    function buildAnswerFacts(q) {
        var m = metaOf(q), type = q.question_type;
        if (type === 'slider') {
            var tol = parseFloat(m.tolerance) || 0;
            return '<p class="presenter-answer">Correct answer: <strong>' + esc(m.correct) + '</strong></p>' +
                   (tol > 0 ? '<p class="presenter-answer-note">Within ' + esc(tol) + ' earns half points</p>' : '');
        }
        if (type === 'short_answer' || type === 'long_answer') {
            var acc = [m.correct_text].concat(m.alt_answers || []).filter(Boolean);
            return acc.length ? '<p class="presenter-answer">Accepted: <strong>' + acc.map(esc).join(', ') + '</strong></p>'
                              : '<p class="presenter-answer-note">The host marks written answers.</p>';
        }
        return '';
    }
    function buildOptions(q, revealCorrect) {
        var letters = ['a','b','c','d'];
        var correctSet = q.question_type === 'multi_select' ? (metaOf(q).correct_options || []) : [q.correct_option];
        if (q.question_type === 'slider' || q.question_type === 'short_answer' || q.question_type === 'long_answer') {
            return revealCorrect ? buildAnswerFacts(q) : '';
        }
        return letters.filter(function(l){ return optText(q, l); }).map(function(l) {
            var isCorrect = revealCorrect && correctSet.indexOf(l) > -1;
            var cls = 'presenter-option' +
                      (isCorrect                     ? ' presenter-option--correct' : '') +
                      (revealCorrect && !isCorrect   ? ' presenter-option--wrong'   : '');
            return '<div class="' + cls + '">' +
                '<span class="presenter-option__letter">' + l.toUpperCase() + '</span>' +
                '<span class="presenter-option__text">' + esc(optText(q, l)) +
                (isCorrect ? ' <span class="presenter-check" aria-hidden="true">✓</span><span class="screen-reader-text"> (correct answer)</span>' : '') +
                '</span></div>';
        }).join('');
    }

    function buildProgress(data) {
        if (!data.total_items) return '';
        var pos = (data.current_position || 0) + 1;
        var tot = data.total_items;
        var pct = Math.round((pos/tot)*100);
        return '<div class="presenter-progress">' +
            '<div class="presenter-progress__bar" style="width:' + pct + '%"></div>' +
            '<span class="presenter-progress__label">' + pos + ' / ' + tot + '</span>' +
            '</div>';
    }

    // -------------------------------------------------------------------------
    // Phase renderers
    // -------------------------------------------------------------------------

    function renderWaiting(msg) {
        setStage('<div class="presenter-waiting"><div class="presenter-spinner"></div>' +
            '<p>' + esc(msg) + '</p></div>');
    }

    function renderLobby(data) {
        var count = data.registered_count || 0;
        setStage(
            '<div class="presenter-lobby">' +
            '<div class="presenter-logo-big">a11yTrivia</div>' +
            '<h1 class="presenter-lobby__title" id="presenter-game-title-big"></h1>' +
            '<div class="presenter-lobby__count">' +
                '<span class="presenter-lobby__count-num">' + count + '</span>' +
                '<span class="presenter-lobby__count-label">players joined</span>' +
            '</div>' +
            '<div class="presenter-lobby__hint">Scan the QR code or visit the game URL to join</div>' +
            '</div>'
        );
        // Sync game title into toolbar
        var titleEl = document.getElementById('presenter-game-title');
    }

    function renderQuestion(data, isTiebreaker) {
        var q = data.question;
        if (!q) return renderWaiting('Loading question…');
        var opts  = buildOptions(q, false);
        var prog  = buildProgress(data);
        var label = isTiebreaker
            ? '<div class="presenter-tiebreaker-badge">⚡ Sudden Death</div>'
            : '';

        setStage(
            '<div class="presenter-question">' +
            prog + label +
            '<div class="presenter-question__meta">' +
                '<span class="presenter-meta-pts">' + q.points + ' pts</span>' +
                '<span class="presenter-meta-timer" id="presenter-timer-display">' + q.timer_seconds + 's</span>' +
            '</div>' +
            '<h2 class="presenter-question__text">' + esc(q.question_text) + '</h2>' +
            '<div class="presenter-options">' + opts + '</div>' +
            '</div>'
        );

        startTimer(data.released_at, q.timer_seconds);
    }

    function renderPoll(data) {
        var q = data.question;
        if (!q) return renderWaiting('Loading poll…');
        var opts  = buildOptions(q, false);
        var prog  = buildProgress(data);

        setStage(
            '<div class="presenter-question presenter-question--poll">' +
            prog +
            '<div class="presenter-poll-badge">📊 Poll</div>' +
            '<h2 class="presenter-question__text">' + esc(q.question_text) + '</h2>' +
            '<div class="presenter-options">' + opts + '</div>' +
            '</div>'
        );
    }

    function renderReveal(data) {
        var q = data.question;
        if (!q) return;
        var opts = buildOptions(q, true);
        var prog = buildProgress(data);

        setStage(
            '<div class="presenter-reveal">' +
            prog +
            '<p class="presenter-reveal__label">Answer Revealed</p>' +
            '<h2 class="presenter-question__text">' + esc(q.question_text) + '</h2>' +
            '<div class="presenter-options presenter-options--reveal">' + opts + '</div>' +
            '</div>'
        );
    }

    function renderExplanation(data) {
        var q = data.question;
        setStage(
            '<div class="presenter-explanation">' +
            '<p class="presenter-reveal__label">Did you know?</p>' +
            '<div class="presenter-explanation__text">' + esc(q ? q.explanation || '' : '') + '</div>' +
            '</div>'
        );
    }

    function renderReview(data) {
        setStage(
            '<div class="presenter-interstitial">' +
            '<div class="presenter-interstitial__icon">✏️</div>' +
            '<h2 class="presenter-interstitial__text">Host is reviewing answers…</h2>' +
            '<p class="presenter-interstitial__sub">Stand by</p>' +
            '</div>'
        );
    }

    function renderInterstitial(data) {
        setStage(
            '<div class="presenter-interstitial">' +
            '<div class="presenter-spinner presenter-spinner--large"></div>' +
            '<p class="presenter-interstitial__sub">Next up soon…</p>' +
            '</div>'
        );
    }

    function renderPollResults(data) {
        var q   = data.question;
        var res = data.poll_results;
        if (!q || !res) return renderWaiting('Tallying results…');

        var letters = ['a','b','c','d'].filter(function(l){ return q['option_'+l]; });
        var meta    = q.question_meta ? JSON.parse(q.question_meta || '{}') : {};
        var chart   = meta.chart_type || 'bar';
        var total   = res.total || 1;

        var bars = letters.map(function(l) {
            var pct   = res.results[l] ? res.results[l].percent : 0;
            var count = res.results[l] ? res.results[l].count   : 0;
            var hue   = { a:'#3b82f6', b:'#8b5cf6', c:'#10b981', d:'#f59e0b' }[l];
            return '<div class="presenter-poll-row">' +
                '<span class="presenter-poll-letter">' + l.toUpperCase() + '</span>' +
                '<span class="presenter-poll-option-text">' + esc(q['option_'+l]) + '</span>' +
                '<div class="presenter-poll-bar-wrap">' +
                    '<div class="presenter-poll-bar" style="width:' + pct + '%;background:' + hue + ';"></div>' +
                '</div>' +
                '<span class="presenter-poll-pct">' + pct + '%</span>' +
                '<span class="presenter-poll-count">(' + count + ')</span>' +
                '</div>';
        }).join('');

        var pieHtml = '';
        if (chart === 'pie') {
            pieHtml = buildPieSVG(letters, res, q, total);
        }

        setStage(
            '<div class="presenter-poll-results">' +
            '<p class="presenter-reveal__label">Poll Results</p>' +
            '<h2 class="presenter-question__text">' + esc(q.question_text) + '</h2>' +
            (pieHtml ? '<div class="presenter-pie-wrap">' + pieHtml + '</div>' : '') +
            '<div class="presenter-poll-bars">' + bars + '</div>' +
            '<div class="presenter-poll-total">' + total + ' responses</div>' +
            '</div>'
        );
    }

    function buildPieSVG(letters, res, q, total) {
        var colors = { a:'#3b82f6', b:'#8b5cf6', c:'#10b981', d:'#f59e0b' };
        var r = 80, cx = 100, cy = 100;
        var startAngle = -Math.PI / 2;
        var slices = '';
        var legend = '';

        letters.forEach(function(l) {
            var pct   = res.results[l] ? res.results[l].percent / 100 : 0;
            if (pct <= 0) return;
            var angle = pct * 2 * Math.PI;
            var endAngle = startAngle + angle;
            var x1 = cx + r * Math.cos(startAngle);
            var y1 = cy + r * Math.sin(startAngle);
            var x2 = cx + r * Math.cos(endAngle);
            var y2 = cy + r * Math.sin(endAngle);
            var large = angle > Math.PI ? 1 : 0;
            slices += '<path d="M ' + cx + ' ' + cy +
                ' L ' + x1.toFixed(2) + ' ' + y1.toFixed(2) +
                ' A ' + r + ' ' + r + ' 0 ' + large + ' 1 ' +
                x2.toFixed(2) + ' ' + y2.toFixed(2) + ' Z" fill="' + colors[l] + '"/>';
            startAngle = endAngle;
        });

        return '<svg viewBox="0 0 200 200" width="200" height="200">' + slices + '</svg>';
    }

    function updatePollChart(data) {
        // Live-update bars without full re-render
        var res = data.poll_results;
        if (!res) return;
        document.querySelectorAll('.presenter-poll-row').forEach(function(row) {
            var letter = (row.querySelector('.presenter-poll-letter') || {}).textContent;
            if (!letter) return;
            var l   = letter.toLowerCase();
            var pct = res.results[l] ? res.results[l].percent : 0;
            var cnt = res.results[l] ? res.results[l].count   : 0;
            var bar = row.querySelector('.presenter-poll-bar');
            var pctEl = row.querySelector('.presenter-poll-pct');
            var cntEl = row.querySelector('.presenter-poll-count');
            if (bar)   bar.style.width      = pct + '%';
            if (pctEl) pctEl.textContent    = pct + '%';
            if (cntEl) cntEl.textContent    = '(' + cnt + ')';
        });
    }

    function renderContent(data) {
        var c = data.content;
        setStage(
            '<div class="presenter-content-page">' +
            '<h2 class="presenter-content-page__title">' + esc(c ? c.title : '') + '</h2>' +
            '<div class="presenter-content-page__body">' + (c ? c.body || '' : '') + '</div>' +
            '</div>'
        );
    }

    function renderLeaderboard(data) {
        var board = data.leaderboard || [];
        var rows  = board.slice(0, 10).map(function(p, i) {
            var medal  = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
            var tiedCls= p.tied ? ' presenter-lb-row--tied' : '';
            return '<div class="presenter-lb-row' + tiedCls + '">' +
                '<span class="presenter-lb-rank">' + (medal || p.rank) + '</span>' +
                '<span class="presenter-lb-name">' + esc(p.name) +
                    (p.tied ? ' <span class="presenter-tied">⚖</span>' : '') +
                '</span>' +
                '<span class="presenter-lb-score">' + p.score + '</span>' +
                '</div>';
        }).join('');

        setStage(
            '<div class="presenter-leaderboard">' +
            '<h2 class="presenter-lb-heading">Leaderboard</h2>' +
            '<div class="presenter-lb-list">' + (rows || '<p>No scores yet.</p>') + '</div>' +
            '</div>'
        );
    }

    function renderTbReveal(data) {
        renderReveal(data);
    }

    function renderFinished(data) {
        renderLeaderboard(data);
        var stage = document.getElementById('presenter-content');
        if (stage) {
            var heading = stage.querySelector('.presenter-lb-heading');
            if (heading) {
                heading.textContent = '🏆 Final Results';
                heading.style.fontSize = '3rem';
            }
        }
    }

    // -------------------------------------------------------------------------
    // Timer ring
    // -------------------------------------------------------------------------
    var timerRAF = null;

    function startTimer(releasedAt, seconds) {
        if (timerRAF) cancelAnimationFrame(timerRAF);
        if (!releasedAt || !seconds) return;

        var deadline   = new Date(releasedAt.replace(' ', 'T') + 'Z').getTime() + seconds * 1000;
        var urgent     = false;

        function tick() {
            var remaining = Math.max(0, (deadline - Date.now()) / 1000);
            var el        = document.getElementById('presenter-timer-display');
            if (!el) return;

            el.textContent = Math.ceil(remaining) + 's';
            if (remaining <= 5 && !urgent) {
                urgent = true;
                el.classList.add('presenter-timer--urgent');
            }
            if (remaining > 0) {
                timerRAF = requestAnimationFrame(tick);
            } else {
                el.textContent = '0s';
            }
        }
        timerRAF = requestAnimationFrame(tick);
    }

    // -------------------------------------------------------------------------
    // UI controls — theme toggle, fullscreen, toolbar auto-hide
    // -------------------------------------------------------------------------
    function initControls() {
        // Theme toggle
        var themeBtn = document.getElementById('presenter-theme-btn');
        var root     = document.getElementById('trivia-presenter-root');
        if (themeBtn && root) {
            themeBtn.addEventListener('click', function() {
                var isDark = root.classList.contains('theme-dark');
                root.classList.toggle('theme-dark',  !isDark);
                root.classList.toggle('theme-light',  isDark);
                localStorage.setItem('sos_presenter_theme', isDark ? 'light' : 'dark');
            });
            // Restore saved theme
            var saved = localStorage.getItem('sos_presenter_theme');
            if (saved) {
                root.className = root.className.replace(/theme-\w+/, 'theme-' + saved);
            }
        }

        // Fullscreen
        var fsBtn = document.getElementById('presenter-fullscreen-btn');
        if (fsBtn) {
            fsBtn.addEventListener('click', function() {
                if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(function(){});
                } else {
                    document.exitFullscreen();
                }
            });
            document.addEventListener('fullscreenchange', function() {
                fsBtn.textContent = document.fullscreenElement ? '✕ Exit Full' : '⛶ Fullscreen';
            });
        }

        // Toolbar auto-hide after 3s of no mouse movement
        var toolbar  = document.getElementById('presenter-toolbar');
        var stats    = document.getElementById('presenter-stats');
        var hideTimer;
        function showToolbar() {
            if (toolbar) toolbar.classList.remove('presenter-toolbar--hidden');
            if (stats)   stats.classList.remove('presenter-stats--hidden');
            clearTimeout(hideTimer);
            hideTimer = setTimeout(function() {
                if (toolbar) toolbar.classList.add('presenter-toolbar--hidden');
                if (stats)   stats.classList.add('presenter-stats--hidden');
            }, 3000);
        }
        document.addEventListener('mousemove', showToolbar);
        document.addEventListener('touchstart', showToolbar);
        showToolbar();
    }

    // -------------------------------------------------------------------------
    // Boot
    // -------------------------------------------------------------------------
    function boot() {
        initControls();
        startPolling();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

}());
