/* ========================================================================
   Ultra Graphics Mode (Beta) — автономный подключаемый модуль.
   - Кнопка-переключатель + модалка предупреждения (создаются в DOM).
   - Aurora-фон + параллакс от гироскопа.
   - Многослойный боко-снег + метеоры (падающие звёзды) + рипли + искры.
   - Spotlight (мышь + тач) + 3D-наклон карточек.
   - Ударная волна отталкивания снега при клике по медалям.
   - Плавное появление карточек при скролле.
   ======================================================================== */
(function () {
    'use strict';

    var STORAGE_KEY = 'ultra_graphics_mode';

    /* === Снег и его слои === */
    var snowCanvas = null;
    var snowCtx = null;
    var snowRaf = null;
    var snowFlakes = [];
    var snowDpr = 1;
    var snowW = 0, snowH = 0;
    var lastT = 0;
    var SPRITE_MID = null;
    var SPRITE_BOKEH = null;

    /* === Ударные волны / искры / импульсы снега / метеоры / рипли === */
    var shockRings = [];
    var shockSparks = [];
    var snowImpulses = [];
    var meteors = [];
    var ripples = [];
    var meteorTimer = 2.5;

    /* === Мышь / тач / гироскоп === */
    var mouseBound = false;
    var touchBound = false;
    var pointerBound = false;
    var gyroBound = false;
    var mouseX = 0, mouseY = 0;
    var mouseXTarget = 0, mouseYTarget = 0;
    var gyroGamma = 0;   // -1..1 (лево-право)
    var gyroBeta = 0;    // -1..1 (вперёд-назад)
    var isHoverDevice = false;

    /* === Tilt / reveal === */
    var currentTiltedCard = null;
    var scrollRevealObserver = null;
    var mutationObserver = null;

    /* === Селекторы === */
    var SPOTLIGHT_SELECTOR =
        '.card, .auth-card, .no-group-card, .no-group-wrap, .loading-card, ' +
        '.modal-content, .small-modal, .settings-modal-content, ' +
        '.transfer-modal-content, .excused-modal-content, .help-content, ' +
        '.student-card, .account-bar, .header, .stat-box, ' +
        '.auth-features, .period-panel, .summary-card';

    var TILT_SELECTOR =
        '.card, .auth-card, .no-group-card, .no-group-wrap, .loading-card, ' +
        '.student-card, .stat-box, .auth-features, .period-panel, .summary-card, ' +
        '.account-bar, .header, ' +
        '.btn-primary, .btn-secondary, .action-btn, .top-btn, .settings-btn';

    var REVEAL_SELECTOR =
        '.card, .student-card, .no-group-card, .auth-features, .stat-box, ' +
        '.rank-row, .member-row, .log-row, .by-lesson-row, .period-panel';

    /* ================================================================
       СПРАЙТЫ БОКЕ-СНЕЖИНОК
       ================================================================ */
    function createSprite(size, stops) {
        var c = document.createElement('canvas');
        c.width = size; c.height = size;
        var ctx = c.getContext('2d');
        var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        return c;
    }
    function ensureSprites() {
        if (!SPRITE_MID) {
            SPRITE_MID = createSprite(64, [
                [0,    'rgba(255,255,255,1)'],
                [0.35, 'rgba(220,235,255,0.55)'],
                [1,    'rgba(255,255,255,0)']
            ]);
        }
        if (!SPRITE_BOKEH) {
            SPRITE_BOKEH = createSprite(128, [
                [0,    'rgba(255,255,255,0.95)'],
                [0.4,  'rgba(230,240,255,0.55)'],
                [0.75, 'rgba(180,210,255,0.25)'],
                [1,    'rgba(255,255,255,0)']
            ]);
        }
    }

    /* ================================================================
       КНОПКА-ПЕРЕКЛЮЧАТЕЛЬ
       ================================================================ */
    function createToggleButton() {
        if (document.getElementById('ultraToggle')) return;
        var btn = document.createElement('button');
        btn.id = 'ultraToggle';
        btn.className = 'ultra-toggle';
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Переключить Ultra Graphics Mode');
        btn.innerHTML =
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" ' +
                'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                '<path d="M12 2 L14.5 8.5 L21 11 L14.5 13.5 L12 20 L9.5 13.5 L3 11 L9.5 8.5 Z"/>' +
                '<circle cx="19" cy="5" r="1.2" fill="currentColor" stroke="none"/>' +
                '<circle cx="5" cy="18" r="1" fill="currentColor" stroke="none"/>' +
            '</svg>' +
            '<span class="ultra-toggle-text">Ultra (Beta)</span>';
        btn.addEventListener('click', onToggleClick);
        document.body.appendChild(btn);
        updateButtonState();
    }
    function updateButtonState() {
        var btn = document.getElementById('ultraToggle');
        if (!btn) return;
        var active = document.body.classList.contains('ultra-mode');
        btn.classList.toggle('active', active);
        var text = btn.querySelector('.ultra-toggle-text');
        if (text) text.textContent = active ? 'Ultra: ВКЛ' : 'Ultra (Beta)';
    }

    /* ================================================================
       МОДАЛКА ПРЕДУПРЕЖДЕНИЯ
       ================================================================ */
    function createWarningModal() {
        if (document.getElementById('ultraModal')) return;
        var modal = document.createElement('div');
        modal.id = 'ultraModal';
        modal.className = 'ultra-modal-overlay';
        modal.innerHTML =
            '<div class="ultra-modal" role="dialog" aria-modal="true" aria-labelledby="ultraModalTitle">' +
                '<div class="ultra-modal-icon">' +
                    '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" ' +
                        'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
                        '<path d="M12 2 L14.5 8.5 L21 11 L14.5 13.5 L12 20 L9.5 13.5 L3 11 L9.5 8.5 Z"/>' +
                    '</svg>' +
                '</div>' +
                '<h2 class="ultra-modal-title" id="ultraModalTitle">Включить режим Ultra Graphics (Beta)?</h2>' +
                '<p class="ultra-modal-text">Активируется многослойный объёмный снег с размытием глубины, ' +
                    'живое освещение фона, матовое стекло, падающие звёзды, реакция на гироскоп и повышенная плавность анимаций. ' +
                    'На слабых устройствах возможна повышенная нагрузка на батарею и FPS.</p>' +
                '<div class="ultra-modal-actions">' +
                    '<button type="button" class="ultra-btn ultra-btn-primary" id="ultraModalEnable">Включить Ultra-режим</button>' +
                    '<button type="button" class="ultra-btn ultra-btn-secondary" id="ultraModalCancel">Отмена</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(modal);

        modal.addEventListener('click', function (e) { if (e.target === modal) closeWarningModal(); });
        modal.querySelector('#ultraModalEnable').addEventListener('click', function () {
            closeWarningModal();
            enableUltra();
        });
        modal.querySelector('#ultraModalCancel').addEventListener('click', closeWarningModal);
    }
    function openWarningModal() {
        var m = document.getElementById('ultraModal');
        if (m) m.classList.add('open');
    }
    function closeWarningModal() {
        var m = document.getElementById('ultraModal');
        if (m) m.classList.remove('open');
    }

    /* ================================================================
       ПЕРЕКЛЮЧАТЕЛЬ
       ================================================================ */
    function onToggleClick() {
        if (document.body.classList.contains('ultra-mode')) disableUltra();
        else { createWarningModal(); openWarningModal(); }
    }
    function enableUltra() {
        document.body.classList.add('ultra-mode');
        try { localStorage.setItem(STORAGE_KEY, '1'); } catch (e) {}
        createAurora();
        bindMouseTracking();
        bindTouchTracking();
        bindPointerDown();
        requestGyroscope();
        startSnow();
        setupScrollReveal();
        setupMutationObserver();
        updateButtonState();
    }
    function disableUltra() {
        document.body.classList.remove('ultra-mode');
        try { localStorage.setItem(STORAGE_KEY, '0'); } catch (e) {}
        stopSnow();
        removeAurora();
        unbindMouseTracking();
        unbindTouchTracking();
        unbindPointerDown();
        unbindGyroscope();
        cleanupReveal();
        cleanupMutationObserver();
        if (currentTiltedCard) {
            clearTilt(currentTiltedCard);
            currentTiltedCard = null;
        }
        updateButtonState();
    }

    /* ================================================================
       AURORA-ФОН
       ================================================================ */
    function createAurora() {
        if (document.getElementById('ultraAurora')) return;
        var aurora = document.createElement('div');
        aurora.id = 'ultraAurora';
        aurora.className = 'ultra-aurora';
        aurora.innerHTML =
            '<div class="ultra-aurora-blob b1"></div>' +
            '<div class="ultra-aurora-blob b2"></div>' +
            '<div class="ultra-aurora-blob b3"></div>';
        document.body.appendChild(aurora);
    }
    function removeAurora() {
        var a = document.getElementById('ultraAurora');
        if (a) a.remove();
    }

    /* ================================================================
       СНЕГ
       ================================================================ */
    function makeFlake(layer) {
        var r, speed, opacity, swayAmp, swayFreq, parallax;
        if (layer === 'far') {
            r = 0.5 + Math.random() * 0.5;
            speed = 14 + Math.random() * 20;
            opacity = 0.35 + Math.random() * 0.35;
            swayAmp = 0.3 + Math.random() * 0.7;
            swayFreq = 0.4 + Math.random() * 0.6;
            parallax = 0.15;
        } else if (layer === 'mid') {
            r = 1.5 + Math.random() * 1.0;
            speed = 24 + Math.random() * 30;
            opacity = 0.5 + Math.random() * 0.35;
            swayAmp = 0.6 + Math.random() * 1.0;
            swayFreq = 0.5 + Math.random() * 0.8;
            parallax = 0.4;
        } else {
            r = 4.5 + Math.random() * 3.5;
            speed = 40 + Math.random() * 50;
            opacity = 0.16 + Math.random() * 0.16;
            swayAmp = 1.0 + Math.random() * 1.5;
            swayFreq = 0.3 + Math.random() * 0.5;
            parallax = 1.0;
        }
        return {
            layer: layer, r: r, speed: speed, opacity: opacity,
            swayAmp: swayAmp, swayFreq: swayFreq, parallax: parallax,
            x: Math.random() * snowW,
            y: Math.random() * snowH,
            phase: Math.random() * Math.PI * 2,
            offsetX: 0, offsetY: 0,
            impulseVx: 0, impulseVy: 0
        };
    }

    function resizeSnow() {
        if (!snowCanvas || !snowCtx) return;
        snowW = window.innerWidth;
        snowH = window.innerHeight;
        snowDpr = Math.min(window.devicePixelRatio || 1, 2);
        snowCanvas.width = Math.floor(snowW * snowDpr);
        snowCanvas.height = Math.floor(snowH * snowDpr);
        snowCanvas.style.width = snowW + 'px';
        snowCanvas.style.height = snowH + 'px';
        snowCtx.setTransform(snowDpr, 0, 0, snowDpr, 0, 0);
        if (mouseXTarget === 0 && mouseYTarget === 0) {
            mouseX = mouseXTarget = snowW / 2;
            mouseY = mouseYTarget = snowH / 2;
        }
    }

    function startSnow() {
        if (snowCanvas) return;
        ensureSprites();
        snowCanvas = document.createElement('canvas');
        snowCanvas.id = 'ultraSnow';
        snowCanvas.className = 'ultra-snow';
        document.body.appendChild(snowCanvas);
        snowCtx = snowCanvas.getContext('2d');
        resizeSnow();
        window.addEventListener('resize', resizeSnow);

        snowFlakes = [];
        var i;
        for (i = 0; i < 55; i++) snowFlakes.push(makeFlake('far'));
        for (i = 0; i < 28; i++) snowFlakes.push(makeFlake('mid'));
        for (i = 0; i < 9;  i++) snowFlakes.push(makeFlake('near'));

        meteorTimer = 2 + Math.random() * 2;
        lastT = 0;
        snowRaf = requestAnimationFrame(snowTick);
    }

    function stopSnow() {
        if (snowRaf) { cancelAnimationFrame(snowRaf); snowRaf = null; }
        if (snowCanvas) { snowCanvas.remove(); snowCanvas = null; }
        snowCtx = null;
        snowFlakes = [];
        shockRings = [];
        shockSparks = [];
        snowImpulses = [];
        meteors = [];
        ripples = [];
        window.removeEventListener('resize', resizeSnow);
    }

    function spawnMeteor() {
        var startX = snowW * (0.5 + Math.random() * 0.6);
        var startY = -30;
        var angle = Math.PI / 4 + (Math.random() - 0.5) * 0.4; // ~45° ± 12°
        var speed = 500 + Math.random() * 400;
        var life = 1.8 + Math.random() * 0.7;
        meteors.push({
            x: startX, y: startY,
            vx: -Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: life, maxLife: life,
            length: 120 + Math.random() * 100
        });
    }

    function snowTick(now) {
        if (!snowCtx) { snowRaf = null; return; }
        if (!lastT) lastT = now;
        var dt = (now - lastT) / 1000;
        if (dt > 0.06) dt = 0.06;
        lastT = now;
        var fm = dt * 60;

        /* Мышь для параллакса */
        mouseX += (mouseXTarget - mouseX) * Math.min(1, dt * 6);
        mouseY += (mouseYTarget - mouseY) * Math.min(1, dt * 6);
        var mouseOffX = (mouseX - snowW / 2) / snowW;
        var mouseOffY = (mouseY - snowH / 2) / snowH;

        snowCtx.clearRect(0, 0, snowW, snowH);
        snowCtx.globalCompositeOperation = 'lighter';

        /* Impulse lifetime */
        for (var wi = snowImpulses.length - 1; wi >= 0; wi--) {
            snowImpulses[wi].life -= dt;
            if (snowImpulses[wi].life <= 0) snowImpulses.splice(wi, 1);
        }

        /* === МЕТЕОРЫ === */
        meteorTimer -= dt;
        if (meteorTimer <= 0) {
            spawnMeteor();
            meteorTimer = 3 + Math.random() * 2.5;
        }
        for (var mi = meteors.length - 1; mi >= 0; mi--) {
            var met = meteors[mi];
            met.x += met.vx * dt;
            met.y += met.vy * dt;
            met.life -= dt;
            if (met.life <= 0 || met.x < -120 || met.y > snowH + 120) {
                meteors.splice(mi, 1);
                continue;
            }
            var mAlpha = Math.min(1, met.life / (met.maxLife * 0.3));
            var speedMag = Math.hypot(met.vx, met.vy) || 1;
            var tailLen = met.length * (met.life / met.maxLife);
            var tailX = met.x - (met.vx / speedMag) * tailLen;
            var tailY = met.y - (met.vy / speedMag) * tailLen;

            var grad = snowCtx.createLinearGradient(met.x, met.y, tailX, tailY);
            grad.addColorStop(0, 'rgba(255,255,255,' + mAlpha.toFixed(2) + ')');
            grad.addColorStop(0.3, 'rgba(147,197,253,' + (mAlpha * 0.6).toFixed(2) + ')');
            grad.addColorStop(1, 'rgba(147,197,253,0)');
            snowCtx.strokeStyle = grad;
            snowCtx.lineWidth = 2;
            snowCtx.lineCap = 'round';
            snowCtx.beginPath();
            snowCtx.moveTo(met.x, met.y);
            snowCtx.lineTo(tailX, tailY);
            snowCtx.stroke();

            snowCtx.fillStyle = 'rgba(255,255,255,' + mAlpha.toFixed(2) + ')';
            snowCtx.beginPath();
            snowCtx.arc(met.x, met.y, 2.2, 0, Math.PI * 2);
            snowCtx.fill();

            var glowGrad = snowCtx.createRadialGradient(met.x, met.y, 0, met.x, met.y, 14);
            glowGrad.addColorStop(0, 'rgba(147,197,253,' + (mAlpha * 0.55).toFixed(2) + ')');
            glowGrad.addColorStop(1, 'rgba(147,197,253,0)');
            snowCtx.fillStyle = glowGrad;
            snowCtx.beginPath();
            snowCtx.arc(met.x, met.y, 14, 0, Math.PI * 2);
            snowCtx.fill();
        }

        /* === СНЕЖИНКИ === */
        for (var i = 0; i < snowFlakes.length; i++) {
            var f = snowFlakes[i];
            f.y += f.speed * dt;
            f.phase += f.swayFreq * dt;

            if (snowImpulses.length > 0) {
                var fx = f.x + f.offsetX;
                var fy = f.y + f.offsetY;
                for (var j = 0; j < snowImpulses.length; j++) {
                    var imp = snowImpulses[j];
                    var dx = fx - imp.x;
                    var dy = fy - imp.y;
                    var d2 = dx * dx + dy * dy;
                    if (d2 > imp.maxRadius * imp.maxRadius || d2 < 1) continue;
                    var d = Math.sqrt(d2);
                    var falloff = 1 - d / imp.maxRadius;
                    var force = imp.strength * (imp.life / imp.maxLife) * falloff / (d2 + 300);
                    if (force > 18) force = 18;
                    f.impulseVx += (dx / d) * force * fm;
                    f.impulseVy += (dy / d) * force * fm;
                }
            }

            f.impulseVx *= 0.93;
            f.impulseVy *= 0.93;
            f.offsetX += f.impulseVx * fm;
            f.offsetY += f.impulseVy * fm;
            f.offsetX *= 0.97;
            f.offsetY *= 0.97;

            var swayX = Math.sin(f.phase) * f.swayAmp;
            /* Параллакс: мышь + гироскоп (на мобильном) */
            var px = f.x + f.offsetX + swayX
                + mouseOffX * 30 * f.parallax
                + gyroGamma * 40 * f.parallax;
            var py = f.y + f.offsetY
                + mouseOffY * 12 * f.parallax
                + gyroBeta * 24 * f.parallax;

            var alpha = f.opacity;
            var distBottom = snowH - py;
            if (distBottom < 80) alpha *= Math.max(0, distBottom / 80);

            if (alpha > 0.01) {
                if (f.layer === 'far') {
                    snowCtx.globalAlpha = alpha;
                    snowCtx.fillStyle = '#ffffff';
                    snowCtx.beginPath();
                    snowCtx.arc(px, py, f.r, 0, Math.PI * 2);
                    snowCtx.fill();
                } else if (f.layer === 'mid') {
                    var ms = f.r * 3.2;
                    snowCtx.globalAlpha = alpha * 0.95;
                    snowCtx.drawImage(SPRITE_MID, px - ms, py - ms, ms * 2, ms * 2);
                } else {
                    var bs = f.r * 1.8;
                    snowCtx.globalAlpha = alpha * 0.9;
                    snowCtx.drawImage(SPRITE_BOKEH, px - bs, py - bs, bs * 2, bs * 2);
                }
            }

            if (f.y > snowH + 24) {
                f.y = -24;
                f.x = Math.random() * snowW;
                f.phase = Math.random() * Math.PI * 2;
                f.offsetX = 0; f.offsetY = 0;
                f.impulseVx = 0; f.impulseVy = 0;
            }
        }

        /* === КОЛЬЦА УДАРНЫХ ВОЛН (от медалей) === */
        for (var ri = shockRings.length - 1; ri >= 0; ri--) {
            var r = shockRings[ri];
            r.life -= dt;
            if (r.life <= 0) { shockRings.splice(ri, 1); continue; }
            var p = 1 - r.life / r.maxLife;
            var rad = r.maxRadius * Math.sqrt(p);
            snowCtx.beginPath();
            snowCtx.arc(r.x, r.y, rad, 0, Math.PI * 2);
            snowCtx.strokeStyle = r.color;
            snowCtx.globalAlpha = (r.life / r.maxLife) * 0.9;
            snowCtx.lineWidth = Math.max(1, 8 * (1 - p));
            snowCtx.stroke();
        }

        /* === ИСКРЫ (от медалей) === */
        for (var si = shockSparks.length - 1; si >= 0; si--) {
            var s = shockSparks[si];
            s.life -= dt;
            if (s.life <= 0) { shockSparks.splice(si, 1); continue; }
            s.vy += 420 * dt;
            s.vx *= 0.965;
            s.vy *= 0.965;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            snowCtx.globalAlpha = Math.max(0, s.life / s.maxLife);
            snowCtx.fillStyle = s.color;
            snowCtx.beginPath();
            snowCtx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
            snowCtx.fill();
        }

        /* === РИПЛИ (от кликов/тапов) === */
        for (var rp = ripples.length - 1; rp >= 0; rp--) {
            var rip = ripples[rp];
            rip.life -= dt;
            if (rip.life <= 0) { ripples.splice(rp, 1); continue; }
            var pr = 1 - rip.life / rip.maxLife;
            var rrad = rip.maxR * pr;
            var rAlpha = (rip.life / rip.maxLife) * 0.75;
            snowCtx.strokeStyle = 'rgba(59,130,246,' + rAlpha.toFixed(3) + ')';
            snowCtx.lineWidth = 2 * (1 - pr * 0.5);
            snowCtx.beginPath();
            snowCtx.arc(rip.x, rip.y, rrad, 0, Math.PI * 2);
            snowCtx.stroke();
        }

        snowCtx.globalAlpha = 1;
        snowCtx.globalCompositeOperation = 'source-over';
        snowRaf = requestAnimationFrame(snowTick);
    }

    /* ================================================================
       УДАРНАЯ ВОЛНА ОТ МЕДАЛИ
       ================================================================ */
    function spawnShockwave(x, y, color) {
        shockRings.push({
            x: x, y: y, color: color, radius: 0,
            maxRadius: 220, life: 0.85, maxLife: 0.85
        });
        for (var i = 0; i < 44; i++) {
            var ang = Math.random() * Math.PI * 2;
            var sp = 80 + Math.random() * 320;
            shockSparks.push({
                x: x, y: y,
                vx: Math.cos(ang) * sp,
                vy: Math.sin(ang) * sp - 60,
                color: (Math.random() < 0.55) ? color : '#ffffff',
                size: 1.4 + Math.random() * 2.2,
                life: 0.6 + Math.random() * 0.7,
                maxLife: 1.3
            });
        }
        snowImpulses.push({
            x: x, y: y, strength: 40000,
            maxRadius: 280, life: 0.9, maxLife: 0.9
        });
    }

    function onMedalClick(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var t = e.target;
        if (!t || !t.closest) return;
        var medal = t.closest('.medal-wrapper');
        if (!medal) return;
        var color = '#fbbf24';
        if (medal.classList.contains('silver')) color = '#e2e8f0';
        else if (medal.classList.contains('bronze')) color = '#f59e0b';
        var r = medal.getBoundingClientRect();
        spawnShockwave(r.left + r.width / 2, r.top + r.height / 2, color);
    }

    /* ================================================================
       SPOTLIGHT (мышь + тач)
       ================================================================ */
    function clearSpotlightActive() {
        var els = document.querySelectorAll('.ultra-spotlight-active');
        for (var i = 0; i < els.length; i++) els[i].classList.remove('ultra-spotlight-active');
    }

    function updateSpotlight(target, cx, cy) {
        if (!target || !target.closest) return;
        var card = target.closest(SPOTLIGHT_SELECTOR);
        if (!card) { clearSpotlightActive(); return; }
        var rect = card.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        var x = ((cx - rect.left) / rect.width) * 100;
        var y = ((cy - rect.top) / rect.height) * 100;
        card.style.setProperty('--mouse-x', x.toFixed(2) + '%');
        card.style.setProperty('--mouse-y', y.toFixed(2) + '%');
        card.classList.add('ultra-spotlight-active');
        var act = document.querySelectorAll('.ultra-spotlight-active');
        for (var i = 0; i < act.length; i++) {
            if (act[i] !== card) act[i].classList.remove('ultra-spotlight-active');
        }
    }

    /* ================================================================
       TILT (магнитный 3D-наклон на десктопе)
       ================================================================ */
    function applyTilt(card, clientX, clientY) {
        var rect = card.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        var relX = (clientX - rect.left) / rect.width - 0.5;  // -0.5..0.5
        var relY = (clientY - rect.top) / rect.height - 0.5;
        var maxTilt = 2;
        var tiltY = relX * maxTilt * 2;   // rotateY по горизонтали
        var tiltX = -relY * maxTilt * 2;  // rotateX по вертикали
        card.style.setProperty('--tilt-x', tiltX.toFixed(2) + 'deg');
        card.style.setProperty('--tilt-y', tiltY.toFixed(2) + 'deg');
    }
    function clearTilt(card) {
        if (!card) return;
        card.style.setProperty('--tilt-x', '0deg');
        card.style.setProperty('--tilt-y', '0deg');
    }

    function onMouseMove(e) {
        mouseXTarget = e.clientX;
        mouseYTarget = e.clientY;
        updateSpotlight(e.target, e.clientX, e.clientY);

        if (isHoverDevice) {
            var card = e.target && e.target.closest ? e.target.closest(TILT_SELECTOR) : null;
            if (card) {
                applyTilt(card, e.clientX, e.clientY);
                if (currentTiltedCard !== card) {
                    if (currentTiltedCard) clearTilt(currentTiltedCard);
                    currentTiltedCard = card;
                }
            } else if (currentTiltedCard) {
                clearTilt(currentTiltedCard);
                currentTiltedCard = null;
            }
        }
    }
    function bindMouseTracking() {
        if (mouseBound) return;
        mouseBound = true;
        window.addEventListener('mousemove', onMouseMove, { passive: true });
    }
    function unbindMouseTracking() {
        if (!mouseBound) return;
        mouseBound = false;
        window.removeEventListener('mousemove', onMouseMove);
    }

    function onTouchStart(e) {
        if (!e.touches || e.touches.length === 0) return;
        var t = e.touches[0];
        mouseXTarget = t.clientX;
        mouseYTarget = t.clientY;
        var target = document.elementFromPoint(t.clientX, t.clientY);
        if (target) updateSpotlight(target, t.clientX, t.clientY);
    }
    function onTouchMove(e) {
        if (!e.touches || e.touches.length === 0) return;
        var t = e.touches[0];
        mouseXTarget = t.clientX;
        mouseYTarget = t.clientY;
        var target = document.elementFromPoint(t.clientX, t.clientY);
        if (target) updateSpotlight(target, t.clientX, t.clientY);
    }
    function onTouchEnd() { clearSpotlightActive(); }
    function bindTouchTracking() {
        if (touchBound) return;
        touchBound = true;
        window.addEventListener('touchstart', onTouchStart, { passive: true });
        window.addEventListener('touchmove', onTouchMove, { passive: true });
        window.addEventListener('touchend', onTouchEnd, { passive: true });
        window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    }
    function unbindTouchTracking() {
        if (!touchBound) return;
        touchBound = false;
        window.removeEventListener('touchstart', onTouchStart);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
        clearSpotlightActive();
    }

    /* ================================================================
       РИПЛИ ПРИ CLICK/POINTERDOWN
       ================================================================ */
    function onPointerDown(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var x = e.clientX;
        var y = e.clientY;
        if (typeof x !== 'number' || typeof y !== 'number') return;
        ripples.push({ x: x, y: y, maxR: 90, life: 0.5, maxLife: 0.5 });
        snowImpulses.push({
            x: x, y: y, strength: 3000,
            maxRadius: 120, life: 0.25, maxLife: 0.25
        });
        if (ripples.length > 12) ripples.splice(0, ripples.length - 12);
    }
    function bindPointerDown() {
        if (pointerBound) return;
        pointerBound = true;
        window.addEventListener('pointerdown', onPointerDown, { passive: true });
    }
    function unbindPointerDown() {
        if (!pointerBound) return;
        pointerBound = false;
        window.removeEventListener('pointerdown', onPointerDown);
    }

    /* ================================================================
       ГИРОСКОП (deviceorientation)
       ================================================================ */
    function onDeviceOrientation(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var gamma = e.gamma || 0;   // -90..90, лево-право
        var beta = e.beta || 0;     // -180..180, вперёд-назад
        gyroGamma = Math.max(-1, Math.min(1, gamma / 45));
        gyroBeta = Math.max(-1, Math.min(1, (beta - 45) / 45));

        var aurora = document.getElementById('ultraAurora');
        if (aurora) {
            aurora.style.setProperty('--aurora-tilt-x', (gyroGamma * 24).toFixed(1) + 'px');
            aurora.style.setProperty('--aurora-tilt-y', (gyroBeta * 16).toFixed(1) + 'px');
        }
    }
    function requestGyroscope() {
        if (gyroBound) return;
        if (typeof DeviceOrientationEvent === 'undefined') return;
        if (typeof DeviceOrientationEvent.requestPermission === 'function') {
            DeviceOrientationEvent.requestPermission()
                .then(function (state) {
                    if (state === 'granted') {
                        window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
                        gyroBound = true;
                    }
                })
                .catch(function () { /* permission denied */ });
        } else {
            window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
            gyroBound = true;
        }
    }
    function unbindGyroscope() {
        if (!gyroBound) return;
        gyroBound = false;
        window.removeEventListener('deviceorientation', onDeviceOrientation);
        gyroGamma = 0; gyroBeta = 0;
        var aurora = document.getElementById('ultraAurora');
        if (aurora) {
            aurora.style.setProperty('--aurora-tilt-x', '0px');
            aurora.style.setProperty('--aurora-tilt-y', '0px');
        }
    }

    /* ================================================================
       SCROLL REVEAL (IntersectionObserver)
       ================================================================ */
    function setupScrollReveal() {
        if (scrollRevealObserver) return;
        if (!('IntersectionObserver' in window)) return;
        scrollRevealObserver = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
                var entry = entries[i];
                if (entry.isIntersecting) {
                    entry.target.classList.add('ultra-revealed');
                    scrollRevealObserver.unobserve(entry.target);
                }
            }
        }, { threshold: 0.01, rootMargin: '0px 0px -40px 0px' });

        var targets = document.querySelectorAll(REVEAL_SELECTOR);
        for (var i = 0; i < targets.length; i++) observeRevealTarget(targets[i]);
    }

    function observeRevealTarget(el) {
        if (!scrollRevealObserver || !el) return;
        if (el.classList.contains('ultra-revealed')) return;
        if (el.dataset.ultraRevealInit) return;
        /* Если элемент уже в viewport — сразу показываем */
        var rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight && rect.bottom > 0) {
            el.classList.add('ultra-revealed');
            el.dataset.ultraRevealInit = '1';
            return;
        }
        el.classList.add('ultra-reveal-init');
        el.dataset.ultraRevealInit = '1';
        scrollRevealObserver.observe(el);
    }

    function cleanupReveal() {
        if (scrollRevealObserver) {
            scrollRevealObserver.disconnect();
            scrollRevealObserver = null;
        }
        var inits = document.querySelectorAll('.ultra-reveal-init');
        for (var i = 0; i < inits.length; i++) {
            inits[i].classList.remove('ultra-reveal-init', 'ultra-revealed');
            delete inits[i].dataset.ultraRevealInit;
        }
    }

    /* Наблюдение за динамически добавляемыми элементами */
    function setupMutationObserver() {
        if (mutationObserver) return;
        if (!('MutationObserver' in window)) return;
        mutationObserver = new MutationObserver(function (mutations) {
            if (!document.body.classList.contains('ultra-mode')) return;
            for (var i = 0; i < mutations.length; i++) {
                var m = mutations[i];
                for (var j = 0; j < m.addedNodes.length; j++) {
                    var node = m.addedNodes[j];
                    if (node.nodeType !== 1) continue;
                    if (node.matches && node.matches(REVEAL_SELECTOR)) observeRevealTarget(node);
                    if (node.querySelectorAll) {
                        var children = node.querySelectorAll(REVEAL_SELECTOR);
                        for (var k = 0; k < children.length; k++) observeRevealTarget(children[k]);
                    }
                }
            }
        });
        mutationObserver.observe(document.body, { childList: true, subtree: true });
    }
    function cleanupMutationObserver() {
        if (mutationObserver) {
            mutationObserver.disconnect();
            mutationObserver = null;
        }
    }

    /* ================================================================
       FIX: подсветка активной карточки с открытым селектом ролей
       ================================================================ */
    function onDocumentClickForRoleCard(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var trig = e.target && e.target.closest ? e.target.closest('.role-custom-trigger') : null;
        setTimeout(function () {
            var els = document.querySelectorAll('.ultra-open-card');
            for (var i = 0; i < els.length; i++) els[i].classList.remove('ultra-open-card');
            if (!trig) return;
            var wrap = document.querySelector('.role-custom-select.open');
            if (!wrap) return;
            var card = wrap.closest('.member-row');
            if (card) card.classList.add('ultra-open-card');
        }, 0);
    }

    /* ================================================================
       ИНИЦИАЛИЗАЦИЯ
       ================================================================ */
    function init() {
        createToggleButton();
        createWarningModal();

        isHoverDevice = window.matchMedia &&
            window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        document.addEventListener('click', onMedalClick, true);
        document.addEventListener('click', onDocumentClickForRoleCard, true);
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') closeWarningModal();
        });

        var saved = '0';
        try { saved = localStorage.getItem(STORAGE_KEY) || '0'; } catch (e) {}
        if (saved === '1') {
            document.body.classList.add('ultra-mode');
            createAurora();
            bindMouseTracking();
            bindTouchTracking();
            bindPointerDown();
            requestGyroscope();
            startSnow();
            setupScrollReveal();
            setupMutationObserver();
            updateButtonState();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();