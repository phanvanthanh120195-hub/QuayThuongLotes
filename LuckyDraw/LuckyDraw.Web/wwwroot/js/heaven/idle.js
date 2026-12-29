(function (art) {
    'use strict';
    const W = 1672, H = 941, IDLE = 10000, RETURN = 1.8;
    const { sin, cos, random } = Math;
    const clamp = x => Math.max(0, Math.min(1, x));
    function smooth(a, b, value) {
        const u = clamp((value - a) / (b - a));
        return u * u * (3 - 2 * u);
    }

    function position(seconds) {
        return {
            dissolve: clamp(seconds / 2),
            // The first beam and the music start with the dissolve at 10 s.
            gate: clamp(seconds / 4),
            open: smooth(4, 8, seconds),
            travel: smooth(8, 12, seconds)
        };
    }

    // Allocate the full return time to the phases actually reached.
    function retreat(start, seconds) {
        const u = seconds / RETURN;
        const through = start.travel > 0 ? 0.32 * Math.sqrt(start.travel) : 0;
        const shut = through + (start.open > 0 ? (0.63 - through) * Math.sqrt(start.open) : 0);
        return {
            travel: through ? start.travel * (1 - smooth(0, through, u)) : 0,
            open: start.open ? start.open * (1 - smooth(through, shut, u)) : 0,
            gate: start.gate * (1 - smooth(shut, 0.88, u)),
            dissolve: start.dissolve * (1 - smooth(start.gate ? shut + 0.1 : 0, 1, u))
        };
    }

    // A soft, irregular wipe replaces the *actual* stage pixels. Sampling the
    // preset captures ornaments and mascots even when baked into a single JPEG.
    function veil(canvas) {
        const g = canvas.getContext('2d');
        const w = canvas.width, h = canvas.height;
        const pixels = g.createImageData(w, h), delay = new Float32Array(w * h);
        for (let i = 0; i < delay.length; i++) {
            const x = i % w / w - 0.5, y = Math.floor(i / w) / h - 0.5;
            const falloff = 1 - Math.hypot(x, y) * 1.4;
            const clouds = sin(28 * x + cos(y * 35)) * cos(16 * y - 3 * sin(x * 21));
            delay[i] = 0.04 + 0.24 * falloff + 0.24 * random() + 0.12 * clouds;
            pixels.data[i * 4] = 103 + 71 * falloff + 3 * clouds;
            pixels.data[i * 4 + 1] = 5 + 13 * falloff;
            pixels.data[i * 4 + 2] = 23 + 20 * falloff;
        }
        let last = -1;
        return amount => {
            if (last === amount) return;
            last = amount;
            for (let i = 0; i < delay.length; i++) {
                pixels.data[i * 4 + 3] = 255 * smooth(delay[i], delay[i] + 0.34, amount);
            }
            g.putImageData(pixels, 0, 0);
        };
    }

    function grains(image, stage) {
        const sample = document.createElement('canvas');
        sample.width = 480; sample.height = 270;
        const g = sample.getContext('2d', { willReadFrequently: true });
        const points = [];
        const add = (x, y) => points.push({ x: x * W, y: y * H, phase: random(), drift: 140 * random() - 70 });
        if (image && image.complete && image.naturalWidth) {
            const ratio = Math.max(innerWidth / image.naturalWidth, innerHeight / image.naturalHeight);
            const w = stage ? image.naturalWidth * ratio * 480 / innerWidth : 480;
            const h = stage ? image.naturalHeight * ratio * 270 / innerHeight : 270;
            g.drawImage(image, (480 - w) / 2, (270 - h) / 2, w, h);
            const data = g.getImageData(0, 0, 480, 270).data;
            for (let i = 0; i < 480 * 270; i++) {
                if (data[i * 4 + 1] > 90 && random() < 0.17) add((i % 480) / 480, Math.floor(i / 480) / 270);
            }
            // Keep the density uniform across the whole image, including the bottom.
            if (points.length > 3000) {
                for (let i = 0; i < 3000; i++) {
                    const j = i + Math.floor(random() * (points.length - i));
                    [points[i], points[j]] = [points[j], points[i]];
                }
                points.length = 3000;
            }
        }
        if (stage) {
            const items = document.querySelectorAll('#logo, .title-banner, .prize-badge, .slots, .pill, .corner, .start-btn, .prize-name, .split-kicker');
            for (const item of items) {
                const b = item.getBoundingClientRect();
                if (!b.width || !b.height) continue;
                const count = Math.min(440, 50 + 2300 * b.width * b.height / innerWidth / innerHeight);
                for (let i = 0; i < count; i++) {
                    add((b.left + b.width * random()) / innerWidth, (b.top + b.height * random()) / innerHeight);
                }
            }
        }
        while (points.length < 2600) add(random(), random());
        return points;
    }

    function dust(g, spark, points, amount, scatter) {
        if (amount <= 0 || amount >= 1) return;
        for (const p of points) {
            const life = clamp((amount - p.phase * 0.32) / 0.68);
            if (life <= 0 || life >= 1) continue;
            const a = smooth(0, 1, life);
            const k = scatter ? 1 + a * 0.22 : 1 - a;
            const shine = sin(life * Math.PI);
            const x = W / 2 + (p.x - W / 2) * k + p.drift * shine;
            const y = H / 2 + (p.y - H / 2) * k - shine * (61 + p.drift);
            const size = (7 + 7 * p.phase) * shine;
            g.drawImage(spark, x - size / 2, y - size / 2, size, size);
        }
    }

    // Traced in the same coordinates as the embossed lines on the gate.
    const outlines = [
        [0.04, 0.51, 1030, 'M836 942V279H354V941'],
        [0.13, 0.77, 1710, 'M826 928V292H368V928H826'],
        [0.19, 0.78, 1680, 'M817 918V300H378V918H817'],
        [0.13, 0.69, 1440, 'M836 273H316Q170 271 160 175 M836 168H219Q15 158 52 34Q69 1 93 26Q44 27 81 77Q221 155 313 63H836'],
        [0.28, 0.79, 1390, 'M836 86H317Q260 144 116 118M344 278V935M247 935V281'],
        [0.31, 0.84, 542, 'M694 480Q730 514 753 503Q780 556 790 571Q773 636 695 659Q610 629 603 566Q642 496 694 480Z'],
        [0.32, 0.86, 380, 'M694 588a57 57 0 1 1 -1 0'],
        [0.36, 0.95, 715, 'M244 850C239 608 348 611 292 514Q276 550 256 520Q278 519 292 542Q327 499 331 514Q329 548 292 542M384 887Q452 911 460 813Q499 919 542 880Q501 916 462 873Q441 927 384 887']
    ].map(([a, b, length, d]) => ({ a, b, length, path: new Path2D(d) }));

    function trace(g, progress) {
        if (progress <= 0 || progress >= 1) return;
        g.save();
        g.globalAlpha = smooth(0, 0.16, progress) * (1 - smooth(0.7, 1, progress));
        g.shadowColor = '#ffae2f';
        g.shadowBlur = 12;
        g.strokeStyle = '#fff5a9';
        g.lineWidth = 2.1;
        for (let side = 0; side < 2; side++) {
            for (const { a, b, length, path } of outlines) {
                if (progress < a) continue;
                g.setLineDash([length * smooth(a, b, progress), length * 2]);
                g.stroke(path);
            }
            g.translate(W, 0); g.scale(-1, 1);
        }
        g.restore();
        g.save();
        const rise = smooth(0, 0.23, progress);
        const flare = 1 - smooth(0.32, 1, progress);
        g.globalAlpha = flare;
        const beam = g.createLinearGradient(766, 0, 906, 0);
        beam.addColorStop(0, '#ff790000');
        beam.addColorStop(0.48, '#ffcd5393');
        beam.addColorStop(0.5, '#fffad3');
        beam.addColorStop(0.52, '#ffcd5393');
        beam.addColorStop(1, '#ff790000');
        g.fillStyle = beam;
        g.fillRect(766, H * (1 - rise) / 2, 140, H * rise);
        art.glow(g, W / 2, H / 2, 230 * rise, '#fff5cc', '#ffb62900');
        g.restore();
    }

    function portal(g, sheet, sparks, open, travel, clock) {
        if (open <= 0 || travel >= 1) return;
        const strength = smooth(0, 0.32, open) * (1 - smooth(0.65, 1, travel));
        g.save();
        g.globalAlpha = strength;
        art.glow(g, 836, 550, 260 + open * 455, '#fff9d9a1', '#ffc66100');
        g.translate(836, 490);
        for (let i = 0; i < 16; i++) {
            g.rotate(Math.PI / 8 + 0.008 * sin(clock * 0.8));
            const light = g.createLinearGradient(0, 0, 776, 0);
            light.addColorStop(0, '#fffde432');
            light.addColorStop(1, '#ffce5600');
            g.fillStyle = light;
            g.beginPath(); g.moveTo(0, 0); g.lineTo(776, 32 + i % 3 * 42); g.lineTo(776, -36); g.fill();
        }
        g.restore();
        g.save();
        for (const side of [-1, 1]) {
            g.globalAlpha = strength * 0.92;
            ornamentCloud(321, 623, 1);
            ornamentCloud(542, 706, -1);
            function ornamentCloud(width, y, dir) {
                const x = W / 2 + side * (84 + open * (width - 128) + travel * 530);
                art.ornament(g, sheet, 'cloud', x, y + 23 * cos(clock + side) + travel * 91,
                    width * (1 + travel), -0.08 * side, dir * side);
            }
        }
        for (const p of sparks) {
            const u = (p.phase + clock / 4.8) % 1;
            g.globalAlpha = strength * sin(Math.PI * u);
            const x = 836 + (p.x - 836) * u * u * 1.3, y = 540 + (p.y - 470) * u;
            if (p.phase < 0.22) art.petal(g, x, y, 16 * u, p.x + clock * 2);
            else g.drawImage(p.image, x, y, 36 * u, 36 * u);
        }
        g.restore();
    }

    function renderer(root) {
        const part = name => root.querySelector('.hg-' + name);
        const gate = part('gate'), frame = part('frame'), world = part('world');
        const left = part('left'), right = part('right'), sheet = part('decor');
        const light = part('light'), scene = part('festival');
        const g = light.getContext('2d');
        const paintVeil = veil(part('veil'));
        const festival = art.festival(scene, sheet, part('costumes'), part('plate'));
        const gold = document.createElement('canvas');
        gold.width = gold.height = 32;
        const glitter = gold.getContext('2d');
        art.glow(glitter, 16, 16, 16, '#ffbd3f9c', '#ffbf4300');
        art.glow(glitter, 16, 16, 6, '#fffedd', '#fff7a800');
        const sparks = Array.from({ length: 138 }, () => ({
            x: random() * W, y: random() * H, phase: random(), image: gold
        }));
        const back = new Image();
        let fromStage, fromGate;
        let slowFrames = 0, last = 0;

        function preloadBackground() {
            const host = document.querySelector('.bg-img');
            const image = host.style.backgroundImage !== 'none' && host.style.backgroundImage
                || getComputedStyle(host.parentNode).backgroundImage;
            const url = /url\(["']?([^"')]+)/.exec(image);
            if (url && new URL(url[1], document.baseURI).origin === location.origin) back.src = url[1];
            else back.removeAttribute('src');
        }

        function resize() {
            const dpr = window.devicePixelRatio || 1;
            const width = Math.min(3840, Math.round(innerWidth * dpr));
            scene.width = Math.max(1024, Math.min(width, Math.ceil(215 * innerHeight * dpr / 100)));
            scene.height = Math.round(scene.width * H / W);
            light.width = Math.max(1024, Math.min(1920, width));
            light.height = Math.round(light.width * H / W);
            slowFrames = 0;
        }

        function prepare() {
            root.style.setProperty('--hg-wood', 'url("' + frame.src + '")');
            root.style.setProperty('--hg-sky', 'url("' + part('plate').src + '")');
            fromGate = grains(frame, false);
            preloadBackground();
            const backgroundChange = new MutationObserver(preloadBackground);
            backgroundChange.observe(document.querySelector('.bg-img'), { attributes: true, attributeFilter: ['style'] });
        }

        function start() {
            resize();
            last = 0;
            fromStage = grains(back, true);
            root.hidden = false;
        }

        function twinkle(ctx, clock, alpha, ratio) {
            for (const s of sparks) {
                const y = (s.y + H - (clock * (6 + s.phase * 13)) % H) % H;
                const size = 14 + 8 * sin(s.x + clock * 2);
                ctx.globalAlpha = alpha * clamp(Math.min(y, H - y) / 50);
                ctx.drawImage(gold, s.x + 20 * sin(clock * 0.4 + s.x), y, size, size * H / (W * ratio));
            }
            ctx.globalAlpha = 1;
        }

        function paint(p, clock, leaving) {
            const { dissolve, gate: draw, open, travel } = p;
            const ratio = innerHeight / innerWidth;
            const settled = travel === 1;
            const singleLayer = settled && ratio <= 0.75 && ratio >= 9 / 21;
            paintVeil(dissolve);
            document.body.classList.toggle('heaven-covered', dissolve === 1);
            if (world.hidden !== (draw < 1)) world.hidden = draw < 1;
            if (gate.hidden !== (!draw || settled)) gate.hidden = !draw || settled;
            if (light.hidden !== singleLayer) light.hidden = singleLayer;
            if (!world.hidden) {
                // The plate and actors share a plane. The doorway is closer to
                // the camera, so its projected size grows much faster.
                const push = smooth(0, 0.48, travel);
                const scale = 0.736 + 0.264 * push;
                world.style.transform = push === 1 ? 'none' :
                    'translateY(' + (13.8 * (1 - push)) + '%) scale(' + scale + ')';
                // Preserve choreography on slower display controllers by
                // reducing the render target as far as the original painting.
                if (last && clock - last > 0.023) slowFrames += Math.min(4, (clock - last) * 50);
                else slowFrames = Math.max(0, slowFrames - 0.5);
                if (slowFrames > 42 && scene.width > W) {
                    scene.width = Math.max(W, Math.round(scene.width * 0.75));
                    scene.height = Math.round(scene.width * H / W);
                    slowFrames = 0;
                }
                last = clock;
                const ctx = festival(clock);
                // Once inside the gate there is no need to composite another
                // screen-sized transparent surface just for the fireflies.
                if (singleLayer) {
                    twinkle(ctx, clock, 1, ratio);
                    return;
                }
            }
            if (!gate.hidden) {
                const zoom = 1 + travel * 1.72;
                const width = innerWidth * zoom / W, height = innerHeight * zoom / H;
                gate.style.transform = 'translate(-50%,-50%) scale(' + width + ',' + height + ')';
                const radius = draw * 188;
                gate.style.maskImage = draw < 1 ? 'radial-gradient(ellipse closest-side, black '
                    + Math.max(0, radius - 45) + '%, transparent ' + (radius + 43) + '%)' : '';
                gate.style.opacity = smooth(0, 0.85, draw);
                gate.style.setProperty('--hg-shade', String(smooth(0, 0.8, open)));
                left.style.transform = 'rotateY(' + (open * 111) + 'deg)';
                right.style.transform = 'rotateY(' + (-open * 111) + 'deg)';
            }
            g.setTransform(light.width / W, 0, 0, light.height / H, 0, 0);
            g.clearRect(0, 0, W, H);
            if (ratio > 0.8 && travel > 0.28) {
                g.globalAlpha = smooth(0.28, 1, travel) * smooth(0.8, 1.25, ratio);
                art.portraitFrame(g, sheet, clock, ratio);
                g.globalAlpha = 1;
            }
            if (!draw || !leaving) dust(g, gold, fromStage, dissolve, false);
            if (leaving) dust(g, gold, fromGate, 1 - draw, true);
            else trace(g, draw);
            portal(g, sheet, sparks, open, travel, clock);
            twinkle(g, clock, dissolve, ratio);
        }

        return { prepare, start, paint, resize };
    }

    function install(allowed, restore, setMusicLevel) {
        const root = document.getElementById('heaven');
        const render = renderer(root);
        const keys = new Set(), wakeKeys = new Set(), pointers = new Set();
        let timer, frame, started, leaving, before, ready = false;
        let active = false, deadline = performance.now() + IDLE;

        function arm() {
            clearTimeout(timer);
            if (ready && !active && !document.hidden) timer = setTimeout(activate, Math.max(0, deadline - performance.now()));
        }

        function reset() {
            deadline = performance.now() + IDLE;
            arm();
        }

        function finish() {
            cancelAnimationFrame(frame);
            active = false;
            root.hidden = true;
            document.body.classList.remove('heaven-covered');
            setMusicLevel(0);
            restore();
            reset();
        }

        function animate(now) {
            if (!allowed()) { finish(); return; }
            try {
                const elapsed = Math.max(0, now - started) / 1000;
                const back = Math.max(0, now - leaving) / 1000;
                if (before && back >= RETURN) { finish(); return; }
                if (before) setMusicLevel(1 - smooth(0, RETURN, back));
                render.paint(before ? retreat(before, back) : position(elapsed), elapsed, !!before);
                frame = requestAnimationFrame(animate);
            } catch (error) {
                ready = false;
                finish();
                console.error('Heavenly Gate', error);
            }
        }

        function canStart() {
            const focus = document.activeElement;
            return ready && !keys.size && !pointers.size && allowed()
                && !(focus && focus.offsetParent && focus.matches('input, textarea, select, [contenteditable="true"]'));
        }

        function activate() {
            if (performance.now() < deadline) { arm(); return; }
            if (!canStart()) { reset(); return; }
            try {
                active = true;
                before = null;
                started = performance.now();
                setMusicLevel(1);
                render.start();
                animate(performance.now());
            } catch (error) {
                ready = false;
                finish();
                console.error('Heavenly Gate', error);
            }
        }

        // Capture at window before the stage shortcuts, including the USB
        // middle/back/forward buttons. Never pass a wake gesture to the draw.
        function input(event) {
            const key = event.code || event.key;
            const down = event.type === 'keydown';
            const held = wakeKeys.has(key);
            if (down) keys.add(key);
            if (down && active) wakeKeys.add(key);
            if (event.type === 'keyup') {
                keys.delete(key);
                wakeKeys.delete(key);
            }
            if (event.type === 'pointerdown') pointers.add(event.pointerId);
            if (event.type === 'pointerup' || event.type === 'pointercancel') pointers.delete(event.pointerId);
            if (!active) {
                reset();
                if (!held) return;
            }
            if (event.cancelable) event.preventDefault();
            event.stopImmediatePropagation();
            if (active && !before) {
                leaving = performance.now();
                before = position((leaving - started) / 1000);
            }
        }
        const events = ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'pointercancel',
            'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'keydown', 'keyup',
            'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'fullscreenchange'];
        for (const type of events) window.addEventListener(type, input, { capture: true, passive: false });
        window.addEventListener('resize', () => { if (active) render.resize(); });
        window.addEventListener('blur', () => { keys.clear(); wakeKeys.clear(); pointers.clear(); });
        document.addEventListener('visibilitychange', () => {
            if (active) finish();
            else reset();
        });
        Promise.all(Array.from(root.querySelectorAll('img'), image => image.decode())).then(() => {
            render.prepare();
            ready = true;
            arm();
        }).catch(error => console.error('Heavenly Gate artwork', error));
        return { get handlesIdle() { return active || canStart(); } };
    }

    art.install = install;
})(window.HeavenlyGate);
