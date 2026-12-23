/* ========================================================================
   Ultra Graphics Mode (Beta) — автономный подключаемый модуль.
   - Единый rAF-цикл (снег, метеоры, волны, рябь, салют медалей, 3D-lerp).
   - Кэш элементов 3D-наклона + IntersectionObserver (только видимые).
   - Гироскоп с калибровкой (baseBeta/baseGamma) + автовозврат базы.
   - DPR ≤ 1 на мобилках, ≤ 1.5 на десктопе.
   - Пауза при document.hidden.
   ======================================================================== */
(function () {
    'use strict';

    /* ==================== КОНСТАНТЫ ==================== */
    var STORAGE_KEY = 'ultra_graphics_mode';

    var SPOTLIGHT_SELECTOR =
        '.card, .auth-card, .no-group-card, .no-group-wrap, .loading-card, ' +
        '.modal-content, .small-modal, .settings-modal-content, ' +
        '.transfer-modal-content, .excused-modal-content, .help-content, ' +
        '.student-card, .account-bar, .header, .stat-box, ' +
        '.auth-features, .period-panel, .summary-card';

    /* Основные крупные карточки и блоки — только они наклоняются в 3D.
       Соответствует CSS-правилу .ultra-tilting (см. ultra.css). */
    var TILT_SELECTOR =
        '.card, .auth-card, .no-group-card, .student-card, .stat-box, ' +
        '.period-panel, .summary-card, .header, .small-modal';

    var REVEAL_SELECTOR =
        '.card, .student-card, .no-group-card, .auth-features, .stat-box, ' +
        '.rank-row, .member-row, .log-row, .by-lesson-row, .period-panel';

    var MEDAL_PALETTES = {
        1: { colors: ['#fbbf24', '#f59e0b', '#fef08a', '#ffffff'], glow: '#fbbf24' },
        2: { colors: ['#38bdf8', '#f8fafc', '#93c5fd', '#67e8f9'], glow: '#93c5fd' },
        3: { colors: ['#fb923c', '#ea580c', '#fde047', '#fda4af'], glow: '#fb923c' }
    };

    var isMobileDevice = /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry/i.test(
        (typeof navigator !== 'undefined' && navigator.userAgent) || ''
    );

    /* ==================== СОСТОЯНИЕ ==================== */
    var snowCanvas = null, snowCtx = null, masterRaf = null;
    var snowFlakes = [], shockRings = [], shockSparks = [], snowImpulses = [];
    var meteors = [], ripples = [], explosionParticles = [];
    var lastT = 0, snowDpr = 1, snowW = 0, snowH = 0;
    var SPRITE_MID = null, SPRITE_BOKEH = null;
    var COLOR_SPRITES = {};
    var STREAK_SPRITES = {};
    var meteorTimer = 2.5;

    var mouseX = 0, mouseY = 0, mouseXTarget = 0, mouseYTarget = 0;

    /* Гироскоп */
    var gyroTx = 0, gyroTy = 0;
    var baseBeta = null, baseGamma = null;

    /* Aurora-параллакс */
    var auroraCurX = 0, auroraCurY = 0, auroraTargetX = 0, auroraTargetY = 0;

    var isHoverDevice = false;
    var paused = false;

    /* 3D-кэш */
    var visibleTiltSet = new Set();
    var tiltStateMap = new Map();
    var tiltIO = null;
    var mutationObserver = null;
    var hoveredTiltEl = null;
    var currentOpenCardTimer = null;

    var mouseBound = false, touchBound = false;
    var pointerBound = false, gyroBound = false;

    /* ==================== СПРАЙТЫ ==================== */
    function createRadialSprite(size, stops) {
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
            SPRITE_MID = createRadialSprite(64, [
                [0, 'rgba(255,255,255,1)'],
                [0.35, 'rgba(220,235,255,0.55)'],
                [1, 'rgba(255,255,255,0)']
            ]);
        }
        if (!SPRITE_BOKEH) {
            SPRITE_BOKEH = createRadialSprite(128, [
                [0, 'rgba(255,255,255,0.95)'],
                [0.4, 'rgba(230,240,255,0.55)'],
                [0.75, 'rgba(180,210,255,0.25)'],
                [1, 'rgba(255,255,255,0)']
            ]);
        }
    }
    function getColorSprite(hex) {
        if (COLOR_SPRITES[hex]) return COLOR_SPRITES[hex];
        var c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        var g = c.getContext('2d');
        var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grd.addColorStop(0, hex);
        grd.addColorStop(0.4, hex);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 64, 64);
        COLOR_SPRITES[hex] = c;
        return c;
    }
    function getStreakSprite(hex) {
        if (STREAK_SPRITES[hex]) return STREAK_SPRITES[hex];
        var c = document.createElement('canvas');
        c.width = 128; c.height = 16;
        var g = c.getContext('2d');
        var grd = g.createLinearGradient(0, 0, 128, 0);
        grd.addColorStop(0, 'rgba(0,0,0,0)');
        grd.addColorStop(0.55, hex);
        grd.addColorStop(1, hex);
        g.fillStyle = grd;
        g.fillRect(0, 0, 128, 16);
        STREAK_SPRITES[hex] = c;
        return c;
    }
    function ensureAllPaletteSprites() {
        for (var rank in MEDAL_PALETTES) {
            if (!Object.prototype.hasOwnProperty.call(MEDAL_PALETTES, rank)) continue;
            var colors = MEDAL_PALETTES[rank].colors;
            for (var i = 0; i < colors.length; i++) {
                getColorSprite(colors[i]);
                getStreakSprite(colors[i]);
            }
        }
    }

    /* ==================== КНОПКА-ПЕРЕКЛЮЧАТЕЛЬ ==================== */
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

    /* ==================== МОДАЛКА ПРЕДУПРЕЖДЕНИЯ ==================== */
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
                    'живое освещение фона, матовое стекло, 3D-наклон карточек, падающие звёзды и гироскоп. ' +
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

    /* ==================== ПЕРЕКЛЮЧАТЕЛЬ ==================== */
    function onToggleClick() {
        if (document.body.classList.contains('ultra-mode')) disableUltra();
        else { createWarningModal(); openWarningModal(); }
    }
    function enableUltra() {
        document.body.classList.add('ultra-mode');
        try { localStorage.setItem(STORAGE_KEY, '1'); } catch (e) {}
        createAurora();
        ensureAllPaletteSprites();
        ensureSprites();
        bindMouseTracking();
        bindTouchTracking();
        bindPointerDown();
        requestGyroscope();
        startSnow();
        setupTiltElements();
        setupScrollReveal();
        setupMutationObserver();
        startMasterLoop();
        updateButtonState();
    }
    function disableUltra() {
        document.body.classList.remove('ultra-mode');
        try { localStorage.setItem(STORAGE_KEY, '0'); } catch (e) {}
        stopMasterLoop();
        stopSnow();
        removeAurora();
        unbindMouseTracking();
        unbindTouchTracking();
        unbindPointerDown();
        unbindGyroscope();
        cleanupTiltElements();
        cleanupReveal();
        cleanupMutationObserver();
        updateButtonState();
    }

    /* ==================== AURORA ==================== */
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

    /* ==================== СНЕГ ==================== */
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
            x: Math.random() * snowW, y: Math.random() * snowH,
            phase: Math.random() * Math.PI * 2,
            offsetX: 0, offsetY: 0, impulseVx: 0, impulseVy: 0
        };
    }

    function resizeSnow() {
        if (!snowCanvas || !snowCtx) return;
        snowW = window.innerWidth;
        snowH = window.innerHeight;
        /* DPR ≤ 1 на мобилках, ≤ 1.5 на десктопе — экономия пикселей на Android */
        snowDpr = isMobileDevice ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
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
        for (i = 0; i < 9; i++) snowFlakes.push(makeFlake('near'));

        meteorTimer = 2 + Math.random() * 2;
    }

    function stopSnow() {
        if (snowCanvas) { snowCanvas.remove(); snowCanvas = null; }
        snowCtx = null;
        snowFlakes = []; shockRings = []; shockSparks = []; snowImpulses = [];
        meteors = []; ripples = []; explosionParticles = [];
        window.removeEventListener('resize', resizeSnow);
    }

    /* ==================== МАСТЕР-ЦИКЛ ==================== */
    function startMasterLoop() {
        if (masterRaf !== null) return;
        if (paused) return;
        lastT = 0;
        masterRaf = requestAnimationFrame(masterTick);
    }
    function stopMasterLoop() {
        if (masterRaf !== null) {
            cancelAnimationFrame(masterRaf);
            masterRaf = null;
        }
    }

    function masterTick(now) {
        if (paused || !snowCtx) {
            masterRaf = null;
            return;
        }
        if (!lastT) lastT = now;
        var dt = (now - lastT) / 1000;
        if (dt > 0.06) dt = 0.06;
        lastT = now;
        var fm = dt * 60;

        mouseX += (mouseXTarget - mouseX) * Math.min(1, dt * 6);
        mouseY += (mouseYTarget - mouseY) * Math.min(1, dt * 6);

        /* Aurora-lerp */
        auroraCurX += (auroraTargetX - auroraCurX) * Math.min(1, dt * 5);
        auroraCurY += (auroraTargetY - auroraCurY) * Math.min(1, dt * 5);
        var auroraEl = document.getElementById('ultraAurora');
        if (auroraEl && (Math.abs(auroraCurX) > 0.05 || Math.abs(auroraCurY) > 0.05 || auroraTargetX || auroraTargetY)) {
            auroraEl.style.setProperty('--aurora-tilt-x', auroraCurX.toFixed(1) + 'px');
            auroraEl.style.setProperty('--aurora-tilt-y', auroraCurY.toFixed(1) + 'px');
        }

        snowCtx.clearRect(0, 0, snowW, snowH);
        snowCtx.globalCompositeOperation = 'lighter';

        updateMeteors(dt);
        updateSnow(dt, fm);
        updateShockRings(dt);
        updateSparks(dt);
        updateRipples(dt);
        updateExplosionParticles(dt);

        snowCtx.globalAlpha = 1;
        snowCtx.globalCompositeOperation = 'source-over';

        updateTilt(dt);

        masterRaf = requestAnimationFrame(masterTick);
    }

    /* ==================== МЕТЕОРЫ ==================== */
    function spawnMeteor() {
        var startX = snowW * (0.5 + Math.random() * 0.6);
        var angle = Math.PI / 4 + (Math.random() - 0.5) * 0.4;
        var speed = 500 + Math.random() * 400;
        var life = 1.8 + Math.random() * 0.7;
        meteors.push({
            x: startX, y: -30,
            vx: -Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: life, maxLife: life,
            length: 120 + Math.random() * 100
        });
    }
    function updateMeteors(dt) {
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

            snowCtx.globalAlpha = mAlpha;
            var glow = getColorSprite('#ffffff');
            snowCtx.drawImage(glow, met.x - 14, met.y - 14, 28, 28);
            snowCtx.globalAlpha = 1;
        }
    }

    /* ==================== СНЕЖИНКИ ==================== */
    function updateSnow(dt, fm) {
        var mouseOffX = (mouseX - snowW / 2) / snowW;
        var mouseOffY = (mouseY - snowH / 2) / snowH;

        for (var wi = snowImpulses.length - 1; wi >= 0; wi--) {
            snowImpulses[wi].life -= dt;
            if (snowImpulses[wi].life <= 0) snowImpulses.splice(wi, 1);
        }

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
            var px = f.x + f.offsetX + swayX
                + mouseOffX * 30 * f.parallax
                + gyroTx * 40 * f.parallax;
            var py = f.y + f.offsetY
                + mouseOffY * 12 * f.parallax
                + gyroTy * 24 * f.parallax;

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
    }

    /* ==================== УДАРНАЯ ВОЛНА ==================== */
    function spawnShockwave(x, y, color) {
        shockRings.push({
            x: x, y: y, color: color,
            maxRadius: 240, life: 0.9, maxLife: 0.9
        });
        shockRings.push({
            x: x, y: y, color: '#ffffff',
            maxRadius: 160, life: 0.7, maxLife: 0.7
        });
        for (var i = 0; i < 50; i++) {
            var ang = Math.random() * Math.PI * 2;
            var sp = 80 + Math.random() * 340;
            shockSparks.push({
                x: x, y: y,
                vx: Math.cos(ang) * sp,
                vy: Math.sin(ang) * sp - 60,
                color: (Math.random() < 0.55) ? color : '#ffffff',
                size: 1.4 + Math.random() * 2.4,
                life: 0.6 + Math.random() * 0.8,
                maxLife: 1.4
            });
        }
        snowImpulses.push({
            x: x, y: y, strength: 42000,
            maxRadius: 300, life: 0.9, maxLife: 0.9
        });
    }
    function updateShockRings(dt) {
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
    }
    function updateSparks(dt) {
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
    }

    /* ==================== РЯБЬ ==================== */
    function updateRipples(dt) {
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
    }
    function onPointerDown(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var x = e.clientX, y = e.clientY;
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

    /* ==================== САЛЮТ МЕДАЛЕЙ ==================== */
    function spawnMedalExplosion(x, y, rank) {
        var pal = MEDAL_PALETTES[rank] || MEDAL_PALETTES[1];
        var cols = pal.colors;

        /* 1. Кометы (streaks) — 12 лучей */
        for (var i = 0; i < 12; i++) {
            var angle = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
            var speed = 420 + Math.random() * 260;
            var startDist = 8 + Math.random() * 12;
            explosionParticles.push({
                type: 'streak',
                x: x + Math.cos(angle) * startDist,
                y: y + Math.sin(angle) * startDist,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 1.1 + Math.random() * 0.4,
                maxLife: 1.5,
                color: cols[i % cols.length],
                width: 3 + Math.random() * 2,
                length: 60 + Math.random() * 80
            });
        }

        /* 2. Четырёхлучевые звёздочки — 22 */
        for (var i = 0; i < 22; i++) {
            var angle = Math.random() * Math.PI * 2;
            var speed = 100 + Math.random() * 320;
            explosionParticles.push({
                type: 'sparkle',
                x: x + (Math.random() - 0.5) * 30,
                y: y + (Math.random() - 0.5) * 30,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 40,
                life: 1.3 + Math.random() * 0.6,
                maxLife: 1.9,
                color: cols[Math.floor(Math.random() * cols.length)],
                size: 4 + Math.random() * 5,
                rot: Math.random() * Math.PI * 2,
                rotV: (Math.random() - 0.5) * 9
            });
        }

        /* 3. Конфетти-лепестки — 30 фонтаном вверх */
        for (var i = 0; i < 30; i++) {
            var angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
            var speed = 200 + Math.random() * 420;
            explosionParticles.push({
                type: 'confetti',
                x: x + (Math.random() - 0.5) * 20,
                y: y + (Math.random() - 0.5) * 10,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 1.8 + Math.random() * 1.2,
                maxLife: 3.0,
                color: cols[Math.floor(Math.random() * cols.length)],
                width: 5 + Math.random() * 6,
                height: 3 + Math.random() * 4,
                rot: Math.random() * Math.PI * 2,
                rotV: (Math.random() - 0.5) * 12
            });
        }

        if (explosionParticles.length > 220) {
            explosionParticles.splice(0, explosionParticles.length - 220);
        }
    }

    function updateExplosionParticles(dt) {
        for (var i = explosionParticles.length - 1; i >= 0; i--) {
            var p = explosionParticles[i];
            p.life -= dt;
            if (p.life <= 0) { explosionParticles.splice(i, 1); continue; }

            if (p.type === 'streak') {
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.vx *= 0.94;
                p.vy *= 0.94;
                var alpha = p.life / p.maxLife;
                var streakSprite = getStreakSprite(p.color);
                snowCtx.save();
                snowCtx.translate(p.x, p.y);
                snowCtx.rotate(Math.atan2(p.vy, p.vx));
                snowCtx.globalAlpha = alpha;
                snowCtx.drawImage(streakSprite, -p.length * 0.9, -p.width / 2, p.length, p.width);
                snowCtx.restore();

                var colorSprite = getColorSprite(p.color);
                var glowR = p.width * 6;
                snowCtx.globalAlpha = alpha * 0.85;
                snowCtx.drawImage(colorSprite, p.x - glowR, p.y - glowR, glowR * 2, glowR * 2);
            } else if (p.type === 'sparkle') {
                p.vy += 220 * dt;
                p.vx *= 0.97;
                p.vy *= 0.97;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.rot += p.rotV * dt;

                var alpha = p.life / p.maxLife;
                snowCtx.save();
                snowCtx.translate(p.x, p.y);
                snowCtx.rotate(p.rot);
                snowCtx.globalAlpha = alpha;
                snowCtx.fillStyle = p.color;
                snowCtx.beginPath();
                var sz = p.size;
                snowCtx.moveTo(0, -sz);
                snowCtx.lineTo(sz * 0.3, -sz * 0.3);
                snowCtx.lineTo(sz, 0);
                snowCtx.lineTo(sz * 0.3, sz * 0.3);
                snowCtx.lineTo(0, sz);
                snowCtx.lineTo(-sz * 0.3, sz * 0.3);
                snowCtx.lineTo(-sz, 0);
                snowCtx.lineTo(-sz * 0.3, -sz * 0.3);
                snowCtx.closePath();
                snowCtx.fill();
                snowCtx.restore();

                var cs = getColorSprite(p.color);
                var gr = p.size * 2.5;
                snowCtx.globalAlpha = alpha * 0.5;
                snowCtx.drawImage(cs, p.x - gr, p.y - gr, gr * 2, gr * 2);
            } else {
                p.vy += 320 * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.vx *= 0.985;
                p.vy *= 0.985;
                p.rot += p.rotV * dt;

                var alpha = Math.min(1, p.life / (p.maxLife * 0.4));
                snowCtx.save();
                snowCtx.translate(p.x, p.y);
                snowCtx.rotate(p.rot);
                snowCtx.globalAlpha = alpha * 0.95;
                snowCtx.fillStyle = p.color;
                snowCtx.fillRect(-p.width / 2, -p.height / 2, p.width, p.height);
                snowCtx.restore();
            }
        }
    }

    function onMedalClick(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var t = e.target;
        if (!t || !t.closest) return;
        var medal = t.closest('.medal-wrapper');
        if (!medal) return;

        var rank = 1;
        if (medal.classList.contains('silver')) rank = 2;
        else if (medal.classList.contains('bronze')) rank = 3;

        var pal = MEDAL_PALETTES[rank];
        medal.style.setProperty('--medal-glow', pal.glow);

        medal.classList.remove('ultra-medal-flip');
        void medal.offsetWidth;
        medal.classList.add('ultra-medal-flip');
        setTimeout(function () {
            medal.classList.remove('ultra-medal-flip');
            medal.style.removeProperty('--medal-glow');
        }, 650);

        var r = medal.getBoundingClientRect();
        var cx = r.left + r.width / 2;
        var cy = r.top + r.height / 2;

        spawnMedalExplosion(cx, cy, rank);
        spawnShockwave(cx, cy, pal.glow);
    }

    /* ==================== SPOTLIGHT ==================== */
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

    /* ==================== 3D НАКЛОН (lerp) ==================== */
    function isDropdownOpenIn(el) {
        return el.classList.contains('ultra-open-card') ||
            (el.querySelector && el.querySelector('.role-custom-select.open'));
    }

    function updateTilt(dt) {
        if (visibleTiltSet.size === 0) return;

        var lerpFactor = 1 - Math.pow(0.85, dt * 60);

        visibleTiltSet.forEach(function (el) {
            var state = tiltStateMap.get(el);
            if (!state) {
                state = { cx: 0, cy: 0, mouseTx: 0, mouseTy: 0 };
                tiltStateMap.set(el, state);
            }

            if (isDropdownOpenIn(el)) {
                if (el.classList.contains('ultra-tilting')) el.classList.remove('ultra-tilting');
                el.style.setProperty('--tilt-x', '0deg');
                el.style.setProperty('--tilt-y', '0deg');
                state.cx = 0;
                state.cy = 0;
                return;
            }

            var targetX = state.mouseTx + gyroTx;
            var targetY = state.mouseTy + gyroTy;

            state.cx += (targetX - state.cx) * lerpFactor;
            state.cy += (targetY - state.cy) * lerpFactor;

            var nearZero = Math.abs(state.cx) < 0.03 && Math.abs(state.cy) < 0.03 &&
                          Math.abs(targetX) < 0.03 && Math.abs(targetY) < 0.03;

            if (nearZero) {
                state.cx = 0;
                state.cy = 0;
                if (el.classList.contains('ultra-tilting')) {
                    el.classList.remove('ultra-tilting');
                }
                el.style.setProperty('--tilt-x', '0deg');
                el.style.setProperty('--tilt-y', '0deg');
            } else {
                if (!el.classList.contains('ultra-tilting')) {
                    el.classList.add('ultra-tilting');
                }
                el.style.setProperty('--tilt-x', state.cx.toFixed(2) + 'deg');
                el.style.setProperty('--tilt-y', state.cy.toFixed(2) + 'deg');
            }
        });
    }

    function onMouseMove(e) {
        mouseXTarget = e.clientX;
        mouseYTarget = e.clientY;
        updateSpotlight(e.target, e.clientX, e.clientY);

        if (!isHoverDevice) return;

        var card = e.target && e.target.closest ? e.target.closest(TILT_SELECTOR) : null;
        if (card) {
            if (hoveredTiltEl && hoveredTiltEl !== card) {
                var oldState = tiltStateMap.get(hoveredTiltEl);
                if (oldState) { oldState.mouseTx = 0; oldState.mouseTy = 0; }
            }
            hoveredTiltEl = card;
            var rect = card.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                var relX = (e.clientX - rect.left) / rect.width - 0.5;
                var relY = (e.clientY - rect.top) / rect.height - 0.5;
                var st = tiltStateMap.get(card);
                if (!st) { st = { cx: 0, cy: 0, mouseTx: 0, mouseTy: 0 }; tiltStateMap.set(card, st); }
                st.mouseTx = -relY * 4;
                st.mouseTy = relX * 4;
            }
        } else if (hoveredTiltEl) {
            var oldState = tiltStateMap.get(hoveredTiltEl);
            if (oldState) { oldState.mouseTx = 0; oldState.mouseTy = 0; }
            hoveredTiltEl = null;
        }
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

    function bindMouseTracking() {
        if (mouseBound) return;
        mouseBound = true;
        window.addEventListener('mousemove', onMouseMove, { passive: true });
    }
    function unbindMouseTracking() {
        if (!mouseBound) return;
        mouseBound = false;
        window.removeEventListener('mousemove', onMouseMove);
        if (hoveredTiltEl) {
            var st = tiltStateMap.get(hoveredTiltEl);
            if (st) { st.mouseTx = 0; st.mouseTy = 0; }
            hoveredTiltEl = null;
        }
    }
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

    /* ==================== ГИРОСКОП с калибровкой ==================== */
    function onDeviceOrientation(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var gamma = e.gamma || 0;
        var beta = e.beta || 0;

        /* Калибровка: запоминаем положение телефона при первом срабатывании */
        if (baseGamma === null) {
            baseGamma = gamma;
            baseBeta = beta;
        }

        /* Отклонение от базового положения */
        var deltaX = gamma - baseGamma;   /* влево-вправо */
        var deltaY = beta - baseBeta;     /* вперёд-назад */

        /* Плавный автовозврат базы, чтобы угол не залипал в краю */
        baseGamma += deltaX * 0.02;
        baseBeta += deltaY * 0.02;

        /* Нормализация в -1..1 */
        var gx = Math.max(-1, Math.min(1, deltaX / 30));
        var gy = Math.max(-1, Math.min(1, deltaY / 30));

        /* 3D-наклон карточек: 5-7° (используем 6°) */
        gyroTx = gy * -6;   /* rotateX */
        gyroTy = gx * 6;    /* rotateY */

        /* Aurora parallax */
        auroraTargetX = gx * 18;
        auroraTargetY = gy * 12;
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
                .catch(function () {});
        } else {
            window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
            gyroBound = true;
        }
    }
    function unbindGyroscope() {
        if (!gyroBound) return;
        gyroBound = false;
        window.removeEventListener('deviceorientation', onDeviceOrientation);
        gyroTx = 0; gyroTy = 0;
        baseBeta = null; baseGamma = null;
        auroraTargetX = 0; auroraTargetY = 0;
        var aurora = document.getElementById('ultraAurora');
        if (aurora) {
            aurora.style.setProperty('--aurora-tilt-x', '0px');
            aurora.style.setProperty('--aurora-tilt-y', '0px');
        }
    }

    /* ==================== TILT ELEMENTS + IntersectionObserver ==================== */
    function setupTiltElements() {
        if (tiltIO) tiltIO.disconnect();
        tiltIO = new IntersectionObserver(function (entries) {
            for (var i = 0; i < entries.length; i++) {
                var entry = entries[i];
                var el = entry.target;
                if (entry.isIntersecting) {
                    visibleTiltSet.add(el);
                    if (!tiltStateMap.has(el)) {
                        tiltStateMap.set(el, { cx: 0, cy: 0, mouseTx: 0, mouseTy: 0 });
                    }
                } else {
                    visibleTiltSet.delete(el);
                    el.style.setProperty('--tilt-x', '0deg');
                    el.style.setProperty('--tilt-y', '0deg');
                    if (el.classList.contains('ultra-tilting')) el.classList.remove('ultra-tilting');
                }
            }
        }, { rootMargin: '80px' });

        var all = document.querySelectorAll(TILT_SELECTOR);
        for (var i = 0; i < all.length; i++) tiltIO.observe(all[i]);
    }
    function cleanupTiltElements() {
        if (tiltIO) {
            tiltIO.disconnect();
            tiltIO = null;
        }
        visibleTiltSet.forEach(function (el) {
            el.classList.remove('ultra-tilting');
            el.style.setProperty('--tilt-x', '0deg');
            el.style.setProperty('--tilt-y', '0deg');
        });
        visibleTiltSet.clear();
        tiltStateMap.clear();
        hoveredTiltEl = null;
    }

    /* ==================== SCROLL REVEAL ==================== */
    var scrollRevealObserver = null;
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

    /* ==================== MUTATION OBSERVER ==================== */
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
                    if (tiltIO) {
                        if (node.matches && node.matches(TILT_SELECTOR)) tiltIO.observe(node);
                        if (node.querySelectorAll) {
                            var tl = node.querySelectorAll(TILT_SELECTOR);
                            for (var k = 0; k < tl.length; k++) tiltIO.observe(tl[k]);
                        }
                    }
                    if (node.matches && node.matches(REVEAL_SELECTOR)) observeRevealTarget(node);
                    if (node.querySelectorAll) {
                        var rl = node.querySelectorAll(REVEAL_SELECTOR);
                        for (var l = 0; l < rl.length; l++) observeRevealTarget(rl[l]);
                    }
                }
                for (var j2 = 0; j2 < m.removedNodes.length; j2++) {
                    var rnode = m.removedNodes[j2];
                    if (rnode.nodeType !== 1) continue;
                    if (tiltIO && rnode.matches && rnode.matches(TILT_SELECTOR)) {
                        tiltIO.unobserve(rnode);
                        tiltStateMap.delete(rnode);
                        visibleTiltSet.delete(rnode);
                    }
                    if (rnode.querySelectorAll && tiltIO) {
                        var rtl = rnode.querySelectorAll(TILT_SELECTOR);
                        for (var k2 = 0; k2 < rtl.length; k2++) {
                            tiltIO.unobserve(rtl[k2]);
                            tiltStateMap.delete(rtl[k2]);
                            visibleTiltSet.delete(rtl[k2]);
                        }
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

    /* ==================== FIX: подсветка карточки с открытым селектом ==================== */
    function onDocumentClickForRoleCard(e) {
        if (!document.body.classList.contains('ultra-mode')) return;
        var trig = e.target && e.target.closest ? e.target.closest('.role-custom-trigger') : null;
        if (currentOpenCardTimer) { clearTimeout(currentOpenCardTimer); currentOpenCardTimer = null; }
        currentOpenCardTimer = setTimeout(function () {
            var els = document.querySelectorAll('.ultra-open-card');
            for (var i = 0; i < els.length; i++) els[i].classList.remove('ultra-open-card');
            if (!trig) return;
            var wrap = document.querySelector('.role-custom-select.open');
            if (!wrap) return;
            var card = wrap.closest('.member-row');
            if (card) card.classList.add('ultra-open-card');
            currentOpenCardTimer = null;
        }, 0);
    }

    /* ==================== ВИДИМОСТЬ ВКЛАДКИ ==================== */
    function onVisibilityChange() {
        if (document.hidden) {
            paused = true;
        } else {
            paused = false;
            startMasterLoop();
        }
    }

    /* ==================== ИНИЦИАЛИЗАЦИЯ ==================== */
    function init() {
        createToggleButton();
        createWarningModal();

        isHoverDevice = window.matchMedia &&
            window.matchMedia('(hover: hover) and (pointer: fine)').matches;

        document.addEventListener('click', onMedalClick, true);
        document.addEventListener('click', onDocumentClickForRoleCard, true);
        document.addEventListener('visibilitychange', onVisibilityChange);
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') closeWarningModal();
        });

        var saved = '0';
        try { saved = localStorage.getItem(STORAGE_KEY) || '0'; } catch (e) {}

        if (saved === '1') {
            document.body.classList.add('ultra-mode');
            createAurora();
            ensureAllPaletteSprites();
            ensureSprites();
            bindMouseTracking();
            bindTouchTracking();
            bindPointerDown();
            requestGyroscope();
            startSnow();
            setupTiltElements();
            setupScrollReveal();
            setupMutationObserver();
            startMasterLoop();
            updateButtonState();
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();