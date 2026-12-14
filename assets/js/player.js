/**
 * a11yTrivia v3 — Player JavaScript
 * Polls /game-state every 1.5s and renders the correct screen.
 */
( function () {
    'use strict';

    var APP_EL        = document.getElementById('trivia-app');
    var API           = (APP_EL && APP_EL.getAttribute('data-api')) ||
                        (window.TriviaPlayer ? window.TriviaPlayer.api : '/wp-json/a11ytrivia/v1');
    // Game this page belongs to. 0 means "whichever game is running"; the
    // server then tells us the real id and we stick to it.
    var SHORTCODE_ID  = APP_EL ? (parseInt(APP_EL.getAttribute('data-game-id'), 10) || 0) : 0;
    var GAME_ID       = SHORTCODE_ID;
    function storeKey(id) { return 'a11ytrivia_player_' + (id || 0); }

    // Adaptive polling intervals (ms) per phase.
    // Fast during transitions the player is waiting to see (lobby, question active).
    // Slow during stable display phases where nothing will change until the host acts.
    // Timer accuracy is unaffected — it runs client-side from released_at.
    var POLL_INTERVALS = {
        no_game     : 5000,  // No active game — check occasionally
        lobby       : 2000,  // Waiting to start — reasonably responsive
        question    : 2000,  // Question live — need answer-count updates
        tiebreaker  : 2000,  // Same as question
        reveal      : 4000,  // Answer shown — stable until host advances
        explanation : 4000,  // Stable display
        interstitial: 3000,  // Between items — host will advance soon
        content     : 3000,  // Content page — stable
        leaderboard : 4000,  // Standings shown — stable
        tb_reveal   : 4000,  // Tiebreaker result shown — stable
        finished    : 8000,  // Game over — very infrequent
        __default__ : 3000,  // Fallback
    };

    var state = {
        phase      : null,
        playerId   : null,
        playerName : null,
        answered   : false,
        timerHandle: null,
        liveRegion : null,
        lastAnnounced: '',
    };

    // -------------------------------------------------------------------------
    // Boot
    // -------------------------------------------------------------------------
    function boot() {
        var app = document.getElementById('trivia-app');
        if ( ! app ) return;

        state.liveRegion = document.createElement('div');
        state.liveRegion.setAttribute('aria-live', 'polite');
        state.liveRegion.setAttribute('aria-atomic', 'true');
        state.liveRegion.className = 'trivia-sr-only';
        app.appendChild(state.liveRegion);

        // Restore session from cookie/localStorage
        var stored = null;
        try { stored = localStorage.getItem(storeKey(GAME_ID)); } catch(e) {}
        if (stored) {
            try {
                var p = JSON.parse(stored);
                state.playerId   = p.id;
                state.playerName = p.name;
            } catch(e) {}
        }

        renderRegister();
        startPolling();
    }

    // -------------------------------------------------------------------------
    // Polling
    // -------------------------------------------------------------------------
    var pollTimer = null;

    function getInterval(phase) {
        return POLL_INTERVALS[phase] || POLL_INTERVALS['__default__'];
    }

    function schedulePoll(phase) {
        clearTimeout(pollTimer);
        pollTimer = setTimeout(doPoll, getInterval(phase || state.phase || '__default__'));
    }

    function startPolling() {
        doPoll();
    }

    async function doPoll() {
        try {
            var res  = await fetch(API + '/game-state' + (GAME_ID ? '?game_id=' + GAME_ID : ''), { credentials: 'same-origin' });
            var data = await res.json();
            if (!GAME_ID && data.game_id) GAME_ID = data.game_id;
            handleState(data);
            // Schedule next poll using the phase we just received
            schedulePoll(data.phase);
        } catch(e) {
            // Network hiccup — retry faster so we don't leave player stuck
            pollTimer = setTimeout(doPoll, 2000);
        }
    }

    // -------------------------------------------------------------------------
    // State machine
    // -------------------------------------------------------------------------
    function handleState(data) {
        var phase = data.phase;

        // Update player data if returned
        if (data.player) {
            state.playerId   = data.player.id;
            state.playerName = data.player.name;
        }

        // If there's no game at all
        if (phase === 'no_game') {
            if (state.phase !== 'no_game') {
                state.phase = 'no_game';
                renderMsg('No game is currently active. Please check back soon.');
            }
            return;
        }

        // Gate: if not registered and phase isn't lobby, show "game in progress"
        if ( ! state.playerId && phase !== 'lobby' && phase !== 'finished' ) {
            if (state.phase !== '__waiting__') {
                state.phase = '__waiting__';
                renderMsg('A game is in progress. You can join the next game from the lobby.');
            }
            return;
        }

        // Phase changed — re-render
        if (phase !== state.phase || (phase === 'question' && data.question && data.question.id !== state.currentQuestionId) ) {
            state.phase = phase;
            state.answered = data.player_answered || false;
            state.currentQuestionId = data.question ? data.question.id : null;

            switch (phase) {
                case 'lobby':        renderLobby(data);       break;
                case 'content':      renderContent(data);     break;
                case 'question':     renderQuestion(data);    break;
                case 'reveal':       renderReveal(data);      break;
                case 'poll_results': renderPollResults(data); break;
                case 'manual_review':renderManualReview(data);break;
                case 'explanation':  renderExplanation(data); break;
                case 'interstitial': renderInterstitial(data);break;
                case 'leaderboard':  renderLeaderboard(data); break;
                case 'tiebreaker':   renderTiebreaker(data);  break;
                case 'tb_reveal':    renderTbReveal(data);    break;
                case 'finished':     renderFinished(data);    break;
            }
        } else if (phase === 'question' || phase === 'poll_results') {
            // Same question — just update the answer count
            var countEl = document.getElementById('trivia-answer-count');
            if (countEl && data.registered_count) {
                countEl.textContent = data.answered_count + ' of ' + data.registered_count + ' players have answered';
            }
            if (!state.answered && data.player_answered) {
                state.answered = true;
                renderWaitingForHost();
            }
        }
    }

    // -------------------------------------------------------------------------
    // Screens
    // -------------------------------------------------------------------------

    function renderRegister() {
        setScreen(
            '<div class="trivia-card" role="main">' +
            '<h2 class="trivia-card__title">Join the game</h2>' +
            '<form id="trivia-reg-form" novalidate>' +
            '<div class="trivia-field">' +
            '<label for="trivia-name" class="trivia-label">Your name</label>' +
            '<input type="text" id="trivia-name" class="trivia-input" autocomplete="nickname" required aria-required="true">' +
            '<span id="trivia-name-err" class="trivia-error" role="alert"></span>' +
            '</div>' +
            '<div class="trivia-field">' +
            '<label for="trivia-email" class="trivia-label">Email address</label>' +
            '<input type="email" id="trivia-email" class="trivia-input" autocomplete="email" required aria-required="true">' +
            '<span id="trivia-email-err" class="trivia-error" role="alert"></span>' +
            '</div>' +
            '<button type="submit" class="trivia-btn trivia-btn--primary" id="trivia-reg-btn">Join game</button>' +
            '</form>' +
            '</div>'
        );

        var form = document.getElementById('trivia-reg-form');
        if (form) form.addEventListener('submit', submitRegister);
        if (state.playerId) {
            // Already registered — skip to lobby polling
        } else {
            focusHeading();
        }
    }

    function renderLobby(data) {
        if ( ! state.playerId ) {
            renderRegister();
            return;
        }
        announce('You are in the lobby. Waiting for the host to start the game.');
        setScreen(
            '<div class="trivia-card trivia-card--lobby" role="main">' +
            '<h2 class="trivia-card__title">Welcome, ' + escH(state.playerName||'') + '!</h2>' +
            '<p class="trivia-lobby-msg">Waiting for the host to start…</p>' +
            '<div class="trivia-lobby-spinner" aria-hidden="true"></div>' +
            '</div>'
        );
        focusHeading();
    }

    function renderContent(data) {
        var c = data.content;
        if ( ! c ) return;
        announce('Content page: ' + c.title);
        setScreen(
            '<div class="trivia-card trivia-card--content" role="main">' +
            '<h2 class="trivia-card__title">' + escH(c.title) + '</h2>' +
            '<div class="trivia-content-body">' + (c.body||'') + '</div>' +
            '<p class="trivia-waiting-note">Waiting for the host to continue…</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderQuestion(data) {
        var q = data.question;
        if ( ! q ) return;
        clearTimer();
        state.answered = data.player_answered || false;
        if (state.answered) { renderWaitingForHost(); return; }
        announce('New question: ' + q.question_text);

        var type = q.question_type || 'multiple_choice';
        if      (type === 'multiple_choice') renderMCQuestion(data, q);
        else if (type === 'true_false')      renderTFQuestion(data, q);
        else if (type === 'multi_select')    renderMultiSelectQuestion(data, q);
        else if (type === 'short_answer')    renderTextQuestion(data, q, false);
        else if (type === 'long_answer')     renderTextQuestion(data, q, true);
        else if (type === 'slider')          renderSliderQuestion(data, q);
        else if (type === 'poll')            renderPollQuestion(data, q);
        else                                 renderMCQuestion(data, q);
    }

    function questionShell(q, data, bodyHtml, extraClass) {
        var progress = buildProgress(data);
        var meta = {};
        try { if (q.question_meta) meta = JSON.parse(q.question_meta); } catch(e) {}
        var timerHtml = (q.question_type === 'short_answer' || q.question_type === 'long_answer') ? '' :
            '<div class="trivia-timer-wrap" aria-hidden="true">' +
            '<svg class="trivia-timer-ring" viewBox="0 0 48 48">' +
            '<circle class="trivia-timer-ring__track" cx="24" cy="24" r="20"/>' +
            '<circle class="trivia-timer-ring__fill" id="trivia-timer-arc" cx="24" cy="24" r="20"/>' +
            '</svg><span id="trivia-timer-display" class="trivia-timer-display"></span></div>' +
            '<div id="trivia-timer-sr" class="trivia-sr-only" aria-live="polite"></div>';
        var typeBadge = q.question_type && q.question_type !== 'multiple_choice'
            ? '<span class="trivia-q-type-badge trivia-q-type-badge--'+q.question_type+'">'+
              (q.question_type==='true_false'?'True / False':
               q.question_type==='multi_select'?'Select all that apply':
               q.question_type==='short_answer'?'Short Answer':
               q.question_type==='long_answer'?'Long Answer':
               q.question_type==='slider'?'Slider':
               q.question_type==='poll'?'Poll':'')+'</span>' : '';
        return '<div class="trivia-card trivia-card--question'+(extraClass?' '+extraClass:'')+'" role="main">' +
            progress + timerHtml +
            '<h2 id="trivia-q-heading" class="trivia-q-text">' + escH(q.question_text) + '</h2>' +
            typeBadge +
            '<p class="trivia-points-badge">' +
                (q.question_type==='poll' ? 'Poll — no scoring' : q.points + ' pts') +
                (q.timer_seconds && q.question_type !== 'short_answer' && q.question_type !== 'long_answer' ? ' &bull; ' + q.timer_seconds + 's' : '') +
            '</p>' +
            bodyHtml +
            '<div id="trivia-answer-count" class="trivia-answer-count" aria-live="polite"></div>' +
            '</div>';
    }

    function renderMCQuestion(data, q) {
        var opts = buildOptions(q);
        setScreen(questionShell(q, data,
            '<fieldset class="trivia-options" id="trivia-options-fs">' +
            '<legend class="trivia-sr-only">Choose your answer</legend>' + opts + '</fieldset>'
        ));
        focusHeading();
        startTimer(data.released_at, q.timer_seconds, q.id);
        document.getElementById('trivia-options-fs').addEventListener('click', function(e) {
            var btn = e.target.closest('[data-choice]');
            if (btn && !btn.disabled) submitAnswer(btn.dataset.choice, q.id);
        });
    }

    function renderTFQuestion(data, q) {
        var html = '<div class="trivia-tf-wrap" id="trivia-options-fs">' +
            '<button type="button" class="trivia-tf-btn" data-choice="a" aria-label="True">&#10003; True</button>' +
            '<button type="button" class="trivia-tf-btn trivia-tf-btn--false" data-choice="b" aria-label="False">&#10007; False</button>' +
            '</div>';
        setScreen(questionShell(q, data, html));
        focusHeading();
        startTimer(data.released_at, q.timer_seconds, q.id);
        document.querySelectorAll('.trivia-tf-btn').forEach(function(btn) {
            btn.addEventListener('click', function() {
                if (!btn.disabled) submitAnswer(btn.dataset.choice, q.id);
            });
        });
    }

    function renderMultiSelectQuestion(data, q) {
        var opts = ['a','b','c','d'].filter(function(l){return q['option_'+l];}).map(function(l){
            return '<label class="trivia-ms-opt" id="trivia-ms-'+l+'">' +
                '<input type="checkbox" class="trivia-ms-cb" value="'+l+'" aria-label="Option '+l.toUpperCase()+': '+escH(q['option_'+l])+'">' +
                '<span class="trivia-opt__letter" aria-hidden="true">'+l.toUpperCase()+'</span>' +
                '<span class="trivia-opt__text">'+escH(q['option_'+l])+'</span>' +
                '</label>';
        }).join('');
        var html = '<fieldset id="trivia-options-fs">' +
            '<legend class="trivia-sr-only">Choose all that apply</legend>' +
            opts + '</fieldset>' +
            '<button type="button" id="trivia-ms-submit" class="trivia-btn trivia-btn--primary" style="margin-top:1rem;width:100%;" disabled>Submit answers</button>';
        setScreen(questionShell(q, data, html));
        focusHeading();
        startTimer(data.released_at, q.timer_seconds, q.id);
        document.querySelectorAll('.trivia-ms-cb').forEach(function(cb) {
            cb.addEventListener('change', function() {
                var any = document.querySelectorAll('.trivia-ms-cb:checked').length > 0;
                var btn = document.getElementById('trivia-ms-submit');
                if (btn) btn.disabled = !any;
            });
        });
        var submitBtn = document.getElementById('trivia-ms-submit');
        if (submitBtn) submitBtn.addEventListener('click', function() {
            var chosen = Array.from(document.querySelectorAll('.trivia-ms-cb:checked')).map(function(cb){return cb.value;});
            submitMultiAnswer(chosen, q.id);
        });
    }

    function renderTextQuestion(data, q, isLong) {
        var html = '<div class="trivia-text-answer-wrap">' +
            (isLong
                ? '<textarea id="trivia-text-input" class="trivia-text-input" rows="4" placeholder="Type your answer here…" aria-label="Your answer"></textarea>'
                : '<input type="text" id="trivia-text-input" class="trivia-text-input" placeholder="Type your answer here…" aria-label="Your answer">') +
            '<button type="button" id="trivia-text-submit" class="trivia-btn trivia-btn--primary" style="margin-top:.75rem;width:100%;">Submit answer</button>' +
            '</div>';
        setScreen(questionShell(q, data, html));
        focusHeading();
        // Text questions: no timer ring, but still advance on timeout
        if (q.timer_seconds) startTimer(data.released_at, q.timer_seconds, q.id);
        var inp = document.getElementById('trivia-text-input');
        var btn = document.getElementById('trivia-text-submit');
        if (btn) btn.addEventListener('click', function() {
            var val = inp ? inp.value.trim() : '';
            if (!val) return;
            submitTextAnswer(val, q.id);
        });
        // Enter to submit for short answer
        if (!isLong && inp) {
            inp.addEventListener('keydown', function(e) {
                if (e.key === 'Enter') { btn && btn.click(); }
            });
        }
    }

    function renderSliderQuestion(data, q) {
        var meta = {};
        try { if (q.question_meta) meta = JSON.parse(q.question_meta); } catch(e) {}
        var min  = meta.min  ?? 0;
        var max  = meta.max  ?? 100;
        var step = meta.step ?? 1;
        var mid  = Math.round((min + max) / 2);
        var html = '<div class="trivia-slider-wrap">' +
            '<div class="trivia-slider-value-display" id="trivia-slider-val" aria-live="polite">' + mid + '</div>' +
            '<input type="range" id="trivia-slider-input" class="trivia-slider-input" ' +
                'min="'+min+'" max="'+max+'" step="'+step+'" value="'+mid+'" ' +
                'aria-label="Slider from '+min+' to '+max+'">' +
            '<div class="trivia-slider-labels"><span>'+min+'</span><span>'+max+'</span></div>' +
            '<button type="button" id="trivia-slider-submit" class="trivia-btn trivia-btn--primary" style="margin-top:1rem;width:100%;">Submit: <span id="trivia-slider-submit-val">'+mid+'</span></button>' +
            '</div>';
        setScreen(questionShell(q, data, html));
        focusHeading();
        startTimer(data.released_at, q.timer_seconds, q.id);
        var slider = document.getElementById('trivia-slider-input');
        var valEl  = document.getElementById('trivia-slider-val');
        var subVal = document.getElementById('trivia-slider-submit-val');
        if (slider) {
            slider.addEventListener('input', function() {
                if (valEl)  valEl.textContent  = slider.value;
                if (subVal) subVal.textContent = slider.value;
            });
        }
        var submitBtn = document.getElementById('trivia-slider-submit');
        if (submitBtn) submitBtn.addEventListener('click', function() {
            var val = slider ? slider.value : mid;
            submitSliderAnswer(val, q.id);
        });
    }

    function renderPollQuestion(data, q) {
        var opts = buildOptions(q);
        var html = '<p class="trivia-poll-note" aria-live="polite">Vote — results shown after everyone answers</p>' +
            '<fieldset class="trivia-options" id="trivia-options-fs">' +
            '<legend class="trivia-sr-only">Poll — choose one</legend>' + opts + '</fieldset>';
        setScreen(questionShell(q, data, html, 'trivia-card--poll'));
        focusHeading();
        startTimer(data.released_at, q.timer_seconds, q.id);
        document.getElementById('trivia-options-fs').addEventListener('click', function(e) {
            var btn = e.target.closest('[data-choice]');
            if (btn && !btn.disabled) submitAnswer(btn.dataset.choice, q.id);
        });
    }

    function renderPollResults(data) {
        var q       = data.question;
        var results = data.poll_results;
        if (!q || !results) return;
        var meta = {};
        try { if (q.question_meta) meta = JSON.parse(q.question_meta); } catch(e) {}
        var chartType = meta.chart_type || 'bar';
        announce('Poll results are in.');

        // Always show text percentages
        var textRows = results.map(function(r){
            return '<div class="trivia-poll-result-row">' +
                '<span class="trivia-poll-result-label">'+escH(r.label)+'</span>' +
                '<span class="trivia-poll-result-bar-wrap"><span class="trivia-poll-result-bar" style="width:'+r.percent+'%"></span></span>' +
                '<span class="trivia-poll-result-pct">'+r.percent+'%</span>' +
                '<span class="trivia-poll-result-count">('+r.count+')</span>' +
                '</div>';
        }).join('');

        // SVG pie chart
        var chartHtml = '';
        if (chartType === 'pie' && results.length > 0) {
            var COLORS = ['#2563eb','#059669','#f59e0b','#ef4444','#8b5cf6'];
            var total  = results.reduce(function(s,r){return s+r.count;},0);
            var slices = '';
            var cx=80, cy=80, r=70, startAngle=0;
            results.forEach(function(res,i){
                if (total===0) return;
                var slice = (res.count/total)*360;
                var end   = startAngle+slice;
                var x1=cx+r*Math.cos((startAngle-90)*Math.PI/180);
                var y1=cy+r*Math.sin((startAngle-90)*Math.PI/180);
                var x2=cx+r*Math.cos((end-90)*Math.PI/180);
                var y2=cy+r*Math.sin((end-90)*Math.PI/180);
                var large=slice>180?1:0;
                slices+='<path d="M'+cx+','+cy+' L'+x1+','+y1+' A'+r+','+r+' 0 '+large+',1 '+x2+','+y2+' Z" fill="'+COLORS[i%COLORS.length]+'" opacity=".85"/>';
                startAngle=end;
            });
            chartHtml='<svg viewBox="0 0 160 160" style="max-width:160px;display:block;margin:.75rem auto;" aria-hidden="true">'+slices+'</svg>';
        }

        setScreen(
            '<div class="trivia-card trivia-card--poll-results" role="main">' +
            buildProgress(data) +
            '<h2 class="trivia-card__title" id="trivia-poll-heading">Poll results</h2>' +
            '<p class="trivia-points-badge">' + q.question_text + '</p>' +
            chartHtml +
            '<div class="trivia-poll-results">' + textRows + '</div>' +
            '<p class="trivia-waiting-note">Waiting for the host to continue…</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderManualReview(data) {
        announce('The host is reviewing answers. Stand by.');
        setScreen(
            '<div class="trivia-card trivia-card--manual-review" role="main">' +
            '<h2 class="trivia-card__title" id="trivia-review-heading">Answers submitted!</h2>' +
            '<div class="trivia-lobby-spinner" aria-hidden="true"></div>' +
            '<p class="trivia-waiting-note">The host is reviewing responses. Your score will be updated shortly.</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderReveal(data) {
        clearTimer();
        var q = data.question;
        if ( ! q ) return;
        var rev = buildReveal(q, data);
        announce(rev.announce);

        setScreen(
            '<div class="trivia-card trivia-card--reveal" role="main">' +
            buildProgress(data) +
            '<h2 class="trivia-card__title" id="trivia-reveal-heading">Answer revealed</h2>' +
            '<p class="trivia-q-text--reveal">' + escH(q.question_text) + '</p>' +
            '<p class="trivia-reveal-result" id="trivia-reveal-result">' + rev.result + '</p>' +
            rev.html +
            '<p class="trivia-waiting-note">Waiting for the host to continue…</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderExplanation(data) {
        var q = data.question;
        if ( ! q ) return;
        announce('Explanation: ' + (q.explanation||''));
        setScreen(
            '<div class="trivia-card trivia-card--explanation" role="main">' +
            '<h2 class="trivia-card__title" id="trivia-exp-heading">Did you know?</h2>' +
            '<p class="trivia-explanation-text">' + escH(q.explanation||'') + '</p>' +
            '<p class="trivia-waiting-note">Waiting for the host…</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderInterstitial(data) {
        // Holding screen between items — host hasn't advanced yet
        announce('Waiting for the host to continue.');
        setScreen(
            '<div class="trivia-card trivia-card--interstitial" role="main">' +
            '<h2 class="trivia-card__title" id="trivia-inter-heading">Stand by…</h2>' +
            '<div class="trivia-lobby-spinner" aria-hidden="true"></div>' +
            '<p class="trivia-waiting-note">The host will move on shortly.</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderLeaderboard(data) {
        var board = data.leaderboard || [];
        announce('Leaderboard updated.');
        var myId = state.playerId;

        var rows = board.map(function(p) {
            var isMine = String(p.id) === String(myId);
            var medal  = p.rank === 1 ? '🥇' : p.rank === 2 ? '🥈' : p.rank === 3 ? '🥉' : '';
            return '<li class="trivia-lb-row' + (isMine?' trivia-lb-row--me':'') + (p.tied?' trivia-lb-row--tied':'') + '"' +
                (isMine?' aria-current="true"':'') + '>' +
                '<span class="trivia-lb-rank">' + (medal||p.rank) + '</span>' +
                '<span class="trivia-lb-name">' + escH(p.name) + (p.tied?' <span class="trivia-tied-badge" aria-label="tied">⚖</span>':'') + '</span>' +
                '<span class="trivia-lb-score">' + p.score + ' pts</span>' +
                '</li>';
        }).join('');

        setScreen(
            '<div class="trivia-card trivia-card--leaderboard" role="main">' +
            '<h2 class="trivia-card__title" id="trivia-lb-heading">Leaderboard</h2>' +
            '<ol class="trivia-leaderboard" aria-label="Current standings">' + (rows||'<li>No players yet.</li>') + '</ol>' +
            '<p class="trivia-waiting-note">Waiting for the host…</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderTiebreaker(data) {
        clearTimer();
        var q = data.question;
        if ( ! q ) return;

        if (data.is_tiebreaker_player) {
            announce('Tiebreaker! You are in sudden death. Answer quickly.');
            var opts = buildOptions(q);
            setScreen(
                '<div class="trivia-card trivia-card--tiebreaker" role="main">' +
                '<h2 class="trivia-card__title" id="trivia-tb-heading">⚡ Sudden death</h2>' +
                '<p class="trivia-tb-note">You are tied for first. First correct answer wins!</p>' +
                '<div class="trivia-timer-wrap" aria-hidden="true">' +
                '<svg class="trivia-timer-ring" viewBox="0 0 48 48">' +
                '<circle class="trivia-timer-ring__track" cx="24" cy="24" r="20"/>' +
                '<circle class="trivia-timer-ring__fill" id="trivia-timer-arc" cx="24" cy="24" r="20"/>' +
                '</svg>' +
                '<span id="trivia-timer-display" class="trivia-timer-display"></span>' +
                '</div>' +
                '<div id="trivia-timer-sr" class="trivia-sr-only" aria-live="polite"></div>' +
                '<h3 class="trivia-q-text">' + escH(q.question_text) + '</h3>' +
                '<fieldset class="trivia-options" id="trivia-options-fs">' +
                '<legend class="trivia-sr-only">Choose your answer</legend>' +
                opts +
                '</fieldset>' +
                '</div>'
            );
            focusHeading();
            startTimer(data.released_at, q.timer_seconds, q.id);
            document.getElementById('trivia-options-fs').addEventListener('click', function(e) {
                var btn = e.target.closest('[data-choice]');
                if (btn && ! btn.disabled) submitAnswer(btn.dataset.choice, q.id);
            });
        } else {
            // Spectator
            var names = (data.tiebreaker_names||[]).map(function(p){ return escH(p.name); }).join(', ');
            announce('Tiebreaker in progress between: ' + names);
            setScreen(
                '<div class="trivia-card trivia-card--tiebreaker-spectate" role="main">' +
                '<h2 class="trivia-card__title" id="trivia-tb-spec-heading">⚡ Sudden death</h2>' +
                '<p class="trivia-tb-note">Tied for first place:</p>' +
                '<p class="trivia-tb-names">' + names + '</p>' +
                '<p class="trivia-waiting-note">Watching…</p>' +
                '</div>'
            );
            focusHeading();
        }
    }

    function renderTbReveal(data) {
        clearTimer();
        var q = data.question;
        if ( ! q ) return;
        var opts = buildOptionsReveal(q, data);
        announce('Tiebreaker answer revealed.');
        setScreen(
            '<div class="trivia-card trivia-card--tb-reveal" role="main">' +
            '<h2 class="trivia-card__title" id="trivia-tbr-heading">Tiebreaker result</h2>' +
            '<p class="trivia-q-text--reveal">' + escH(q.question_text) + '</p>' +
            opts +
            '<p class="trivia-waiting-note">Waiting for host to reveal winners…</p>' +
            '</div>'
        );
        focusHeading();
    }

    function renderFinished(data) {
        clearTimer();
        var board = data.leaderboard || [];
        var myId  = state.playerId;
        var me    = board.find(function(p){ return String(p.id)===String(myId); });
        var myMsg = '';
        if (me) {
            myMsg = '<p class="trivia-final-result">You finished <strong>' + ordinal(me.rank) + '</strong> with <strong>' + me.score + ' points</strong>.' +
                (me.rank===1?' 🏆':'') + '</p>';
        }
        var rows = board.map(function(p) {
            var isMine = String(p.id)===String(myId);
            var medal  = p.rank===1?'🥇':p.rank===2?'🥈':p.rank===3?'🥉':'';
            return '<li class="trivia-lb-row'+(isMine?' trivia-lb-row--me':'')+(p.tied?' trivia-lb-row--tied':'')+'">' +
                '<span class="trivia-lb-rank">'+(medal||p.rank)+'</span>' +
                '<span class="trivia-lb-name">'+escH(p.name)+(p.tied?' <span class="trivia-tied-badge" aria-label="tied">⚖</span>':'')+'</span>' +
                '<span class="trivia-lb-score">'+p.score+' pts</span>' +
                '</li>';
        }).join('');
        announce('The game is over. Final results are in.');
        setScreen(
            '<div class="trivia-card trivia-card--finished" role="main">' +
            '<h2 class="trivia-card__title" id="trivia-fin-heading">Game over!</h2>' +
            myMsg +
            '<ol class="trivia-leaderboard" aria-label="Final standings">'+(rows||'')+'</ol>' +
            '</div>'
        );
        focusHeading();
        try { localStorage.removeItem(storeKey(GAME_ID)); localStorage.removeItem(storeKey(0)); } catch(e) {}
    }

    function renderWaitingForHost() {
        var app   = document.getElementById('trivia-app');
        var extra = app ? app.querySelector('.trivia-waiting-note') : null;
        if (extra) return; // Already showing wait note

        var fs = document.getElementById('trivia-options-fs');
        if (fs) {
            fs.querySelectorAll('[data-choice]').forEach(function(btn){ btn.disabled = true; });
            var wait = document.createElement('p');
            wait.className   = 'trivia-waiting-note';
            wait.textContent = 'Answer recorded! Waiting for the host…';
            fs.after(wait);
        }
    }

    function renderMsg(msg) {
        setScreen('<div class="trivia-card" role="main"><p class="trivia-lobby-msg">' + escH(msg) + '</p></div>');
    }

    // -------------------------------------------------------------------------
    // Timer
    // -------------------------------------------------------------------------
    function startTimer(releasedAt, seconds, questionId) {
        clearTimer();
        if ( ! releasedAt ) return;

        var deadline   = new Date(releasedAt.replace(' ', 'T') + 'Z').getTime() + seconds * 1000;
        var circumf    = 2 * Math.PI * 20; // r=20
        var announced10 = false, announced5 = false;

        function tick() {
            var now       = Date.now();
            var remaining = Math.max(0, (deadline - now) / 1000);
            var arc       = document.getElementById('trivia-timer-arc');
            var disp      = document.getElementById('trivia-timer-display');
            var srEl      = document.getElementById('trivia-timer-sr');

            if (arc)  arc.style.strokeDashoffset = circumf * (1 - remaining / seconds);
            if (disp) {
                disp.textContent = Math.ceil(remaining) + 's';
                disp.classList.toggle('trivia-timer-display--urgent', remaining <= 5);
            }

            // SR announcements
            if ( ! announced10 && remaining <= 10 && remaining > 5) {
                announced10 = true;
                if (srEl) srEl.textContent = '10 seconds remaining';
            }
            if ( ! announced5 && remaining <= 5) {
                announced5 = true;
                if (srEl) srEl.textContent = '5 seconds remaining';
            }

            if (remaining > 0) {
                state.timerHandle = requestAnimationFrame(tick);
            } else {
                if (disp) disp.textContent = '0s';
                var fs = document.getElementById('trivia-options-fs');
                if (fs) {
                    fs.querySelectorAll('[data-choice]').forEach(function(b){ b.disabled=true; });
                    var note = document.createElement('p');
                    note.className   = 'trivia-waiting-note';
                    note.textContent = 'Time\'s up! Waiting for the host…';
                    fs.after(note);
                }
            }
        }

        var arc = document.getElementById('trivia-timer-arc');
        if (arc) arc.style.strokeDasharray = circumf;
        state.timerHandle = requestAnimationFrame(tick);
    }

    function clearTimer() {
        if (state.timerHandle) {
            cancelAnimationFrame(state.timerHandle);
            state.timerHandle = null;
        }
    }

    // -------------------------------------------------------------------------
    // Registration & answer submission
    // -------------------------------------------------------------------------
    async function submitRegister(e) {
        e.preventDefault();
        var nameEl  = document.getElementById('trivia-name');
        var emailEl = document.getElementById('trivia-email');
        var nameErr = document.getElementById('trivia-name-err');
        var emailErr= document.getElementById('trivia-email-err');
        var btn     = document.getElementById('trivia-reg-btn');

        clearErrors([nameErr, emailErr]);
        nameEl.removeAttribute('aria-invalid');
        emailEl.removeAttribute('aria-invalid');

        var valid = true;
        var name  = nameEl.value.trim();
        var email = emailEl.value.trim();

        if ( ! name) {
            if (nameErr) nameErr.textContent = 'Please enter your name.';
            nameEl.setAttribute('aria-invalid','true');
            valid = false;
        }
        if ( ! email || ! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            if (emailErr) emailErr.textContent = 'Please enter a valid email address.';
            emailEl.setAttribute('aria-invalid','true');
            valid = false;
        }
        if ( ! valid) { (nameEl.getAttribute('aria-invalid') ? nameEl : emailEl).focus(); return; }

        btn.disabled    = true;
        btn.textContent = 'Joining…';

        try {
            var res  = await fetch(API + '/register', {
                method     : 'POST',
                credentials: 'same-origin',
                headers    : { 'Content-Type': 'application/json' },
                body       : JSON.stringify({ name: name, email: email, game_id: GAME_ID }),
            });
            var data = await res.json();
            if ( ! res.ok) throw new Error(data.message || 'Could not register.');
            state.playerId   = data.player_id;
            state.playerName = name;
            if (data.game_id) GAME_ID = data.game_id;
            try {
                var rec = JSON.stringify({ id: data.player_id, name: name });
                localStorage.setItem(storeKey(GAME_ID), rec);
                if (!SHORTCODE_ID) localStorage.setItem(storeKey(0), rec);
            } catch(e) {}
            // Poll will now render lobby
            await poll();
        } catch(err) {
            if (nameErr) {
                nameErr.textContent = err.message;
                nameEl.setAttribute('aria-invalid','true');
            }
            btn.disabled    = false;
            btn.textContent = 'Join game';
        }
    }

    var ANSWER_CONTROLS = '#trivia-options-fs [data-choice], .trivia-tf-btn, .trivia-ms-cb, #trivia-ms-submit, ' +
        '#trivia-text-input, #trivia-text-submit, #trivia-slider-input, #trivia-slider-submit';

    function setControlsDisabled(off) {
        document.querySelectorAll(ANSWER_CONTROLS).forEach(function(el){ el.disabled = off; });
    }

    function showAnswerError(msg) {
        var el = document.getElementById('trivia-answer-error');
        if (!el) {
            el = document.createElement('p');
            el.id = 'trivia-answer-error';
            el.className = 'trivia-error';
            el.setAttribute('role', 'alert');
            var card = document.querySelector('.trivia-card--question') || document.getElementById('trivia-app');
            if (card) card.appendChild(el);
        }
        el.textContent = msg;
    }

    // Send an answer. On a real failure the controls come back so the player can try again.
    async function postAnswer(payload) {
        setControlsDisabled(true);
        state.answered = true;
        payload.game_id = GAME_ID;
        try {
            var res  = await fetch(API + '/answer', {
                method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            var data = {};
            try { data = await res.json(); } catch (e) {}
            if (!res.ok) {
                // Too late, wrong moment or not registered: nothing to retry.
                if (res.status === 409 || res.status === 401) {
                    announce(data.message || 'Your answer could not be recorded.');
                    renderWaitingForHost();
                    return false;
                }
                throw new Error(data.message || 'Could not record your answer.');
            }
            renderWaitingForHost();
            return true;
        } catch (err) {
            state.answered = false;
            setControlsDisabled(false);
            var btn = document.getElementById('trivia-ms-submit');
            if (btn && !document.querySelectorAll('.trivia-ms-cb:checked').length) btn.disabled = true;
            showAnswerError((err && err.message ? err.message + ' ' : '') + 'Check your connection and try again.');
            return false;
        }
    }

    function submitAnswer(choice, questionId)      { return postAnswer({ choice: choice }); }
    function submitMultiAnswer(choices, questionId){ return postAnswer({ choices: choices }); }
    function submitSliderAnswer(value, questionId) { return postAnswer({ value: Number(value) }); }
    function submitTextAnswer(text, questionId)    { return postAnswer({ answer_text: text }); }

    // -------------------------------------------------------------------------
    // Option builders
    // -------------------------------------------------------------------------
    function buildOptions(q) {
        var letters = ['a','b','c','d'];
        return letters.filter(function(l){ return q['option_'+l]; }).map(function(l) {
            return '<button type="button" class="trivia-opt" data-choice="'+l+'" ' +
                'aria-label="Option '+l.toUpperCase()+': '+escH(q['option_'+l])+'">' +
                '<span class="trivia-opt__letter" aria-hidden="true">'+l.toUpperCase()+'</span>' +
                '<span class="trivia-opt__text">'+escH(q['option_'+l])+'</span>' +
                '</button>';
        }).join('');
    }

    function parseMeta(q) {
        try { return q.question_meta ? JSON.parse(q.question_meta) : {}; } catch (e) { return {}; }
    }

    function optionLabel(q, l) {
        if (q['option_' + l]) return q['option_' + l];
        if (q.question_type === 'true_false') return l === 'a' ? 'True' : (l === 'b' ? 'False' : '');
        return '';
    }

    // One row of a reveal list. State is also written out in words, not only colour.
    function revealRow(letter, text, isCorrect, note) {
        var cls = 'trivia-opt trivia-opt--reveal' + (isCorrect ? ' trivia-opt--correct' : ' trivia-opt--wrong');
        return '<li class="' + cls + '">' +
            '<span class="trivia-opt__letter" aria-hidden="true">' + letter.toUpperCase() + '</span>' +
            '<span class="trivia-opt__text">' + escH(text) +
            (isCorrect ? ' <span class="trivia-opt__icon" aria-hidden="true">✓</span>' : '') +
            (note ? ' <span class="trivia-opt__note">(' + escH(note) + ')</span>' : '') +
            '</span></li>';
    }

    function chosenLetters(pa) {
        if (!pa || !pa.choice) return [];
        return String(pa.choice).split(',').filter(Boolean);
    }

    // Choice-based questions: multiple choice, true/false and multi-select.
    function buildOptionsReveal(q, data) {
        var pa   = data && data.player_answer;
        var meta = parseMeta(q);
        var mine = chosenLetters(pa);
        var correctSet = q.question_type === 'multi_select' ? (meta.correct_options || []) : [q.correct_option];
        var rows = ['a','b','c','d'].filter(function(l){ return optionLabel(q, l); }).map(function(l) {
            var isCorrect = correctSet.indexOf(l) > -1;
            var picked    = mine.indexOf(l) > -1;
            var note = isCorrect ? (picked ? 'correct, your answer' : (q.question_type === 'multi_select' ? 'correct, you missed it' : 'correct answer'))
                                 : (picked ? 'your answer, not correct' : '');
            return revealRow(l, optionLabel(q, l), isCorrect, note);
        }).join('');
        return '<ul class="trivia-options trivia-options--reveal" aria-label="Answer options">' + rows + '</ul>';
    }

    function revealResultLine(q, pa) {
        var type = q.question_type || 'multiple_choice';
        if (!pa) return 'You did not answer this question.';
        var pts = parseInt(pa.points_awarded, 10) || 0;
        if (parseInt(pa.is_correct, 10) === 1) return 'Correct. You earned ' + pts + (pts === 1 ? ' point.' : ' points.');
        if (pts > 0) return 'Partly correct. You earned ' + pts + (pts === 1 ? ' point.' : ' points.');
        if (type === 'short_answer' || type === 'long_answer') return 'Your answer was not an exact match. The host may still mark it.';
        return 'Not correct. You earned no points.';
    }

    function buildReveal(q, data) {
        var type = q.question_type || 'multiple_choice';
        var pa   = data.player_answer;
        var meta = parseMeta(q);
        var result = revealResultLine(q, pa);
        var html = '', spoken = '';

        if (type === 'slider') {
            var tol = parseFloat(meta.tolerance) || 0;
            html = '<dl class="trivia-reveal-facts">' +
                '<dt>Correct answer</dt><dd>' + escH(meta.correct) + '</dd>' +
                '<dt>Your answer</dt><dd>' + (pa ? escH(parseFloat(pa.answer_text)) : 'No answer') + '</dd>' +
                (tol > 0 ? '<dt>Half points if within</dt><dd>' + escH(tol) + '</dd>' : '') +
                '</dl>';
            spoken = 'The correct answer was ' + meta.correct + '.';
        } else if (type === 'short_answer' || type === 'long_answer') {
            var accepted = [meta.correct_text].concat(meta.alt_answers || []).filter(Boolean);
            html = '<dl class="trivia-reveal-facts">' +
                (accepted.length ? '<dt>Accepted answer' + (accepted.length > 1 ? 's' : '') + '</dt><dd>' + accepted.map(escH).join(', ') + '</dd>' : '') +
                '<dt>Your answer</dt><dd>' + (pa ? escH(pa.answer_text) : 'No answer') + '</dd>' +
                '</dl>';
            spoken = accepted.length ? 'Accepted answer: ' + accepted[0] + '.' : '';
        } else {
            html = buildOptionsReveal(q, data);
            if (type === 'multi_select') {
                var names = (meta.correct_options || []).map(function(l){ return l.toUpperCase() + ', ' + optionLabel(q, l); });
                spoken = 'Correct answers: ' + names.join('; ') + '.';
            } else {
                spoken = 'Correct answer: ' + String(q.correct_option || '').toUpperCase() + ', ' + optionLabel(q, q.correct_option) + '.';
            }
        }
        return { html: html, result: escH(result), announce: 'Answer revealed. ' + result + ' ' + spoken };
    }

    function buildProgress(data) {
        if ( ! data.total_items) return '';
        var pos = (data.current_position || 0) + 1;
        var tot = data.total_items;
        var pct = Math.round((pos/tot)*100);
        return '<div class="trivia-progress" role="progressbar" aria-valuenow="'+pct+'" aria-valuemin="0" aria-valuemax="100" aria-label="Question '+pos+' of '+tot+'">' +
            '<div class="trivia-progress__bar" style="width:'+pct+'%"></div>' +
            '<span class="trivia-progress__label">'+pos+' / '+tot+'</span>' +
            '</div>';
    }

    // -------------------------------------------------------------------------
    // DOM helpers
    // -------------------------------------------------------------------------
    function setScreen(html) {
        var app = document.getElementById('trivia-app');
        if ( ! app) return;
        app.innerHTML = html;
        // Re-attach live region
        if (state.liveRegion) app.appendChild(state.liveRegion);
    }

    function focusHeading() {
        setTimeout(function() {
            var h = document.querySelector('#trivia-app h2, #trivia-app h3');
            if (h) {
                h.setAttribute('tabindex', '-1');
                h.focus();
            }
        }, 50);
    }

    function announce(msg) {
        if (msg === state.lastAnnounced) return;
        state.lastAnnounced = msg;
        if (state.liveRegion) {
            state.liveRegion.textContent = '';
            setTimeout(function(){ state.liveRegion.textContent = msg; }, 100);
        }
    }

    function clearErrors(els) {
        els.forEach(function(el){ if (el) el.textContent = ''; });
    }

    function escH(s) {
        return String(s||'')
            .replace(/&/g,'&amp;').replace(/</g,'&lt;')
            .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function ordinal(n) {
        var s = ['th','st','nd','rd'];
        var v = n % 100;
        return n + (s[(v-20)%10] || s[v] || s[0]);
    }

    // -------------------------------------------------------------------------
    // Init
    // -------------------------------------------------------------------------
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

}());
