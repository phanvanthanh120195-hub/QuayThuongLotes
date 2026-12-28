// The costume atlas has three dress forms at 4x puppet scale. The bones share
// a 256-unit coordinate system, with pivots at the belt, neck and shoulders.
(function () {
    'use strict';
    const { sin, cos, PI } = Math;
    const tau = 2 * PI, gold = '#ffd879', ink = '#973c28';
    const colors = [
        ['#ae2534', '#fa7861', '#ffded0'],
        ['#065968', '#23b9aa', '#cefff1'],
        ['#204385', '#79b6ee', '#f6fcff']
    ];
    const centers = [267, 769, 1265];

    // Rasterize invariant linework once at display scale. Each moving joint
    // still has its own transform, including both wrists and the fan pivot.
    function sprite(x, y, width, height, draw) {
        const canvas = document.createElement('canvas');
        canvas.width = width * 3;
        canvas.height = height * 3;
        const ctx = canvas.getContext('2d');
        ctx.scale(3, 3);
        ctx.translate(-x, -y);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        draw(ctx);
        return g => g.drawImage(canvas, x, y, width, height);
    }

    function gradient(g, x, y, u, v, stops) {
        const brush = g.createLinearGradient(x, y, u, v);
        stops.forEach((color, i) => brush.addColorStop(i / (stops.length - 1), color));
        return brush;
    }

    function paint(g, fill, edge, width = 0.7) {
        if (fill) { g.fillStyle = fill; g.fill(); }
        if (edge) { g.lineWidth = width; g.strokeStyle = edge; g.stroke(); }
    }

    function line(g, x, y, a, b, color, size) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(a, b);
        paint(g, null, color, size);
    }

    function oval(g, x, y, w, h, fill, edge) {
        g.beginPath();
        g.ellipse(x, y, w, h, 0, 0, tau);
        paint(g, fill, edge);
    }

    // Two edges follow the same moving centerline with a phase delay in the folds.
    function streamer(g, x, y, side, t, length, tint) {
        g.save();
        g.translate(x, y);
        g.scale(side * length / 120, length / 120);
        const a = 35 * sin(t), b = 27 * sin(t - 1.1), c = 40 * cos(t - 1.9);
        const silk = gradient(g, 0, 0, 111, 96, [tint[0], tint[1], tint[2], tint[1], tint[0], tint[1]]);
        g.beginPath();
        g.moveTo(-4, 0);
        g.bezierCurveTo(26, a - 48, 113, b - 34, 100, 19 + b);
        g.bezierCurveTo(88, 64 + b, 9, 72 + c, 120, 136 + c);
        g.bezierCurveTo(-15, 77 + c, 80, 54 + b, 90, 19 + b);
        g.bezierCurveTo(98, b - 20, 41, a - 39, 2, 7);
        g.closePath();
        paint(g, silk, gold);
        g.restore();
    }

    function fan(g, a, tint) {
        const arc = 0.18 + 1.24 * a;
        const paper = g.createRadialGradient(0, 0, 10, 0, 0, 51);
        paper.addColorStop(0, '#fff7d4');
        paper.addColorStop(0.63, tint[2]);
        paper.addColorStop(0.92, tint[1]);
        paper.addColorStop(1, tint[0]);
        g.save();
        g.rotate(-PI / 2);
        g.beginPath();
        g.arc(0, 0, 49, -arc, arc);
        g.arc(0, 0, 12, arc, -arc, true);
        g.closePath();
        paint(g, paper, gold, 1.1);
        for (const odd of [0, 1]) {
            g.beginPath();
            for (let i = odd; i <= 16; i += 2) {
                const angle = arc * (i / 8 - 1);
                g.moveTo(0, 0);
                g.lineTo(49 * cos(angle), 49 * sin(angle));
            }
            paint(g, null, odd ? '#bf603666' : '#ffebae', 0.85);
        }
        g.beginPath();
        for (let i = 1; i < 16; i += 2) {
            const angle = arc * (i / 8 - 1);
            const x = cos(angle), y = sin(angle);
            g.moveTo(45 * x, 45 * y);
            g.ellipse(39 * x, 39 * y, 6, arc * 1.9, angle, 0, tau);
        }
        paint(g, '#ffefd4a6', gold);
        oval(g, 0, 0, 2.5, 2.5, gold, ink);
        g.restore();
    }

    // Sleeve hangs under gravity even as elbow and wrist sweep overhead.
    function sleeve(g, joint, tint) {
        const { side, ex, ey, x, y, lag } = joint;
        const sx = side * 16, sy = 65;
        const cuff = x - 4 * side, low = Math.max(ey, y) + 42;
        const silk = gradient(g, 0, Math.min(y, sy) - 5, 0, low,
            [tint[1], tint[2], '#fff7df', tint[2], tint[1], tint[0]]);
        g.beginPath();
        g.moveTo(sx - side * 4, sy - 4);
        g.quadraticCurveTo(sx, sy - 10, ex, ey - 7);
        g.lineTo(cuff, y - 5);
        g.bezierCurveTo(cuff + lag, y + 22, x + 9 * side + lag, low - 8, ex + lag, low);
        g.bezierCurveTo(ex - 11 * side, low - 22, sx, sy + 27, sx - 4 * side, sy - 4);
        paint(g, silk, tint[0], 0.65);
        for (let i = 0; i < 3; i++) {
            g.beginPath();
            g.moveTo(sx, sy + i);
            g.quadraticCurveTo(ex, ey + 18 + i * 9, cuff, y + 1 + i * 3);
            paint(g, null, i === 0 ? '#fff9e4' : tint[1] + '99', 1.1);
        }
        g.beginPath();
        g.moveTo(cuff, y - 3);
        g.bezierCurveTo(cuff + lag, y + 27, x + side * 6 + lag, low - 12, ex + lag, low - 3);
        paint(g, null, gold, 1.7);
        oval(g, sx, sy, 6, 5.6, tint[1], gold);
        oval(g, sx, sy, 3.3, 3.3, gold, '#fff1bf');
    }

    function paintHand(g, grip) {
        g.beginPath();
        g.moveTo(-6, -3);
        g.quadraticCurveTo(-1, -3, 3, -7);
        g.quadraticCurveTo(5, -7, 3, -3);
        g.quadraticCurveTo(10, -3, 13, grip ? 0 : -6);
        g.quadraticCurveTo(11, 4, -6, 3);
        g.closePath();
        paint(g, '#ffdbbc', '#b15845', 0.65);
        line(g, -5, -4, -5, 4, gold, 2.4);
        if (grip) oval(g, 5, 0, 4.3, 3, '#ffd6b2', '#c96b45');
    }

    function hand(g, joint, grip) {
        const { x, y, side, wrist } = joint;
        g.save();
        g.translate(x, y);
        g.scale(side, 1);
        g.rotate(wrist);
        hands[Number(grip)](g);
        g.restore();
    }

    function portrait(g, atlas, costume, t, tilt) {
        const center = centers[costume];
        g.drawImage(atlas, center - 92, 215, 184, 159, -23, 53.75, 46, 39.75);
        g.save();
        g.translate(0, 54);
        g.rotate(tilt);
        g.drawImage(atlas, center - 119, 0, 238, 222, -29.75, -54, 59.5, 55.5);
        for (const side of [-1, 1]) {
            const dx = 3 * sin(t * 3 + side);
            line(g, side * 19, -26, side * 19 + dx, -5, gold, 0.8);
            oval(g, side * 19 + dx, -5, 1.25, 3.7, colors[costume][1], gold);
            g.beginPath();
            g.moveTo(side * 12, -23);
            g.quadraticCurveTo(side * 16, -13, side * 12 + dx, 0);
            paint(g, null, '#402331', 0.8);
        }
        g.restore();
    }

    function dress(g, atlas, costume) {
        const left = [2, 516, 1020][costume];
        g.drawImage(atlas, left, 360, 514, 664, (left - centers[costume]) / 4, 90, 128.5, 166);
    }

    function paintShadow(g) {
        g.save();
        g.translate(0, 249);
        g.scale(1, 0.18);
        const s = g.createRadialGradient(0, 0, 0, 0, 0, 89);
        s.addColorStop(0, '#00444482');
        s.addColorStop(1, '#14635700');
        oval(g, 0, 0, 89, 89, s);
        g.restore();
    }

    // Three mirrored couples. A shared 18 s phrase brings them into a lotus,
    // with smaller unsynchronized gestures continuing through each turn.
    const couples = [
        { x: 308, y: 632, height: 237, bloomX: 124, bloomY: 594, color: 2 },
        { x: 478, y: 699, height: 258, bloomX: 281, bloomY: 674, color: 1 },
        { x: 118, y: 746, height: 299, bloomX: 80, bloomY: 767, color: 0 }
    ];

    function dancer(g, atlas, time, pair, mirror, bloom) {
        const p = couples[pair], tint = colors[p.color];
        const t = time * tau / (14.8 + pair * 1.9 + mirror * 0.28) + pair * 1.83 + mirror * 0.11;
        const size = p.height / 256;
        const slide = sin(2 * t) * 13 * (1 - bloom);
        const x = p.x + (p.bloomX - p.x) * bloom + slide;
        const y = p.y + (p.bloomY - p.y) * bloom + 5 * cos(2 * t);
        const sway = (1 - bloom) * 0.14 * sin(t * 2) + bloom * (pair === 2 ? -0.08 : 0.13);
        const bones = [-1, 1].map(side => {
            const up = side > 0;
            const lift = 0.22 + 0.72 * sin(2 * t + side * 1.6) + 0.18 * cos(t);
            const upper = lift * (1 - bloom) + bloom * (up ? -0.75 + pair * 0.35 : -0.24);
            const lower = upper - 0.68 - 0.47 * cos(2 * t + side);
            const ex = side * (16 + 35 * cos(upper)), ey = 65 + 35 * sin(upper);
            return {
                side, ex, ey, x: ex + side * 32 * cos(lower), y: ey + 32 * sin(lower),
                wrist: lower * 0.42 + 0.39 * sin(3 * t + side), lag: 12 * sin(2 * t - 0.8 + side)
            };
        });
        g.save();
        g.translate(836 + mirror * x, y - p.height);
        g.scale(mirror * size, size);
        shadow(g);
        dress(g, atlas, p.color);
        g.translate(0, 92);
        g.rotate(sway);
        g.translate(0, -92);
        const outer = bones[1];
        if (pair === 1) streamer(g, outer.x, outer.y, 1, 2 * t, 106, colors[0]);
        else {
            g.save();
            g.translate(outer.x + 4, outer.y - 1);
            g.rotate(0.61 + outer.wrist);
            fan(g, 0.57 + 0.42 * sin(2 * t - 0.6) * (1 - bloom), pair ? tint : colors[0]);
            g.restore();
        }
        for (const bone of bones) sleeve(g, bone, tint);
        portrait(g, atlas, p.color, t, -sway * 0.52 + 0.09 * sin(t - 0.8));
        for (const bone of bones) hand(g, bone, bone === outer);
        g.restore();
    }

    function guzheng(g) {
        const wood = gradient(g, 0, 117, 0, 160, ['#7c231b', '#e5984b', '#762919', '#411519']);
        for (const side of [-1, 1]) {
            line(g, side * 69, 152, side * 78, 229, '#73221a', 9);
            line(g, side * 69, 152, side * 78, 229, gold, 1.5);
        }
        g.beginPath();
        g.moveTo(-119, 123);
        g.quadraticCurveTo(0, 117, 114, 112);
        g.lineTo(120, 145);
        g.quadraticCurveTo(100, 163, -117, 160);
        g.closePath();
        paint(g, wood, gold, 2);
        for (let j = 0; j < 10; j++) {
            const y = 125 + j * 2.7;
            line(g, -113, y, 113, y - 9, '#ffe9bc', 0.9);
            line(g, 45 + j * 3, y - 5, 47 + j * 3, y - 10, '#491010', 2);
        }
        for (let i = -3; i <= 3; i++) oval(g, i * 29, 154 - i, 3, 2, gold);
    }

    function pipa(g) {
        g.save();
        g.translate(-7, 141);
        g.rotate(0.43);
        line(g, 0, -121, 0, -28, '#572115', 13);
        for (let i = 0; i < 4; i++) line(g, 0, -119 + i * 5, i % 2 ? 15 : -15, -118 + i * 5, gold, 4);
        g.beginPath();
        g.moveTo(-6, -83);
        g.bezierCurveTo(-8, -38, -45, -31, -37, 12);
        g.bezierCurveTo(-30, 53, 30, 53, 37, 12);
        g.bezierCurveTo(45, -31, 8, -38, 6, -83);
        g.closePath();
        paint(g, gradient(g, -37, 0, 37, 0, ['#ae4c20', '#ffd88b', '#ffefbf', '#be6129']), ink, 4);
        for (let i = 0; i < 13; i++) line(g, -10, -83 + i * 6, 10, -83 + i * 6, '#763619', 1.7);
        line(g, -14, 19, 14, 19, ink, 6);
        for (let i = -3; i <= 3; i += 2) line(g, i, -103, i * 2, 21, '#fff4c0', 1.1);
        g.restore();
    }

    function drum(g) {
        for (const s of [-1, 1]) line(g, s * 51, 142, -s * 48, 244, ink, 10);
        g.beginPath();
        g.moveTo(-56, 137);
        g.quadraticCurveTo(-60, 179, -48, 196);
        g.quadraticCurveTo(0, 214, 48, 196);
        g.quadraticCurveTo(60, 179, 56, 137);
        paint(g, gradient(g, -55, 0, 55, 0, ['#7d0e19', '#ea492f', '#a5171d', '#62131d']), gold, 3);
        oval(g, 0, 137, 56, 14, '#ffdfaf', ink);
        for (let i = -5; i <= 5; i++) oval(g, i * 10, 157 - i * i * 0.28, 2, 2, gold);
        oval(g, 0, 180, 15, 15, ink, gold);
        for (let i = 0; i < 6; i++) oval(g, 7 * cos(i * PI / 3), 180 + 7 * sin(i * PI / 3), 3, 3, gold);
    }

    const shadow = sprite(-90, 231, 180, 36, paintShadow);
    const hands = [false, true].map(grip => sprite(-8, -9, 23, 17, g => paintHand(g, grip)));
    const strings = sprite(-123, 106, 246, 131, guzheng);
    const lute = sprite(-55, 14, 122, 175, pipa);
    const percussion = sprite(-60, 119, 120, 133, drum);

    function musician(g, atlas, time, kind, side, x, y, h) {
        const t = time * tau / (14 + kind * 1.4) + kind;
        const color = [2, 0, 1, 2][kind];
        const beat = sin(t * 12);
        g.save();
        g.translate(x, y - h);
        g.scale(-side * h / 256, h / 256);
        shadow(g);
        dress(g, atlas, color);
        g.translate(0, 92);
        g.rotate(sin(t * 2) * 0.042);
        g.translate(0, -92);
        portrait(g, atlas, color, t, 0.06 + 0.065 * sin(t * 3));
        const hands = [-1, 1].map(s => {
            const right = s > 0;
            let x, y, wrist;
            if (kind === 0) { // Guzheng
                x = 37 * s + 11 * sin(4 * t + s);
                y = 128 + beat * 5 * s;
                wrist = 0.43;
            } else if (kind === 1) { // Pipa
                x = right ? 29 - 3 * sin(5 * t) : -13;
                y = right ? 76 + 8 * sin(5 * t) : 138 + beat * 6;
                wrist = right ? -1.5 : 2.9;
            } else if (kind === 2) { // Bamboo flute
                x = right ? 60 : 16;
                y = 48 + x * 0.12 + 1.6 * sin(9 * t + s);
                wrist = right ? -1.5 : -2.4;
            } else {
                x = s * 40;
                y = 104 + s * beat * 15;
                wrist = 2.6;
            }
            return { side: s, ex: 43 * s, ey: kind === 2 ? 86 : 103, x, y, wrist, lag: 4 * sin(t * 4 + s) };
        });
        hands.forEach(b => sleeve(g, b, colors[color]));
        if (kind === 0) strings(g);
        if (kind === 1) lute(g);
        if (kind === 2) {
            line(g, -12, 44, 100, 57, '#7b3519', 6);
            line(g, -12, 43, 100, 56, gold, 2);
            for (let i = 1; i < 9; i++) oval(g, i * 10, 46 + i * 1.15, 1.6, 1.5, '#371014');
            line(g, 87, 56, 87 + sin(t * 3) * 5, 81, '#c51d21', 3);
        }
        if (kind === 3) {
            percussion(g);
            for (const b of hands) {
                const tip = b.y + 18 + 4 * beat * b.side;
                line(g, b.x, b.y, 13 * b.side, tip, '#84211b', 4);
                oval(g, 13 * b.side, tip, 5, 5, '#de321d', gold);
            }
        }
        hands.forEach(b => hand(g, b, kind !== 0));
        g.restore();
    }

    function perform(g, atlas, time) {
        g.save();
        g.lineCap = 'round';
        g.lineJoin = 'round';
        musician(g, atlas, time, 1, -1, 209, 614, 153);
        musician(g, atlas, time, 2, 1, 1463, 614, 153);
        musician(g, atlas, time, 0, -1, 114, 691, 175);
        musician(g, atlas, time, 3, 1, 1558, 691, 175);
        const bloom = Math.pow((1 - cos((time - 12) * tau / 18)) / 2, 3);
        for (let i = 0; i < 3; i++) {
            for (const side of [-1, 1]) dancer(g, atlas, time, i, side, bloom);
        }
        g.restore();
    }

    window.HeavenlyGate = { perform, streamer, sprite };
})();
