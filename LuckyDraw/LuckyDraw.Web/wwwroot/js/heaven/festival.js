// All positions are in the palace painting's coordinates, including the falls.
(function (gate) {
    'use strict';
    const W = 1672, H = 941, tau = Math.PI * 2;
    const { sin, cos } = Math;
    const sprites = {
        branch: [0, 42, 758, 350],
        cloud: [760, 100, 776, 264],
        lotus: [60, 430, 660, 569],
        lantern: [968, 414, 372, 606]
    };

    function ornament(g, sheet, name, x, y, width, angle = 0, side = 1) {
        const crop = sprites[name];
        g.save();
        g.translate(x, y);
        g.rotate(angle);
        g.scale(side, 1);
        g.drawImage(sheet, ...crop, -width / 2, 0, width, width * crop[3] / crop[2]);
        g.restore();
    }

    function glow(g, x, y, r, core, rim) {
        const light = g.createRadialGradient(x, y, 0, x, y, r);
        light.addColorStop(0, core);
        light.addColorStop(1, rim);
        g.fillStyle = light;
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }

    function sun(g, t) {
        g.save();
        g.translate(836, 159);
        g.globalAlpha = 0.67 + 0.16 * cos(t * 0.56);
        glow(g, 0, 0, 356, '#fffac6aa', '#ffce7200');
        g.rotate(0.06 * sin(t * 0.43));
        const rays = g.createLinearGradient(0, 0, 0, 780);
        rays.addColorStop(0, '#fffcc850');
        rays.addColorStop(1, '#ffe58c00');
        g.fillStyle = rays;
        for (let i = -6; i <= 6; i++) {
            g.beginPath();
            g.moveTo(0, 0);
            g.lineTo(217 * i, 801);
            g.lineTo(217 * i + (i % 2 ? 32 : 115), 801);
            g.fill();
        }
        g.restore();
    }

    function waterfalls(g, t) {
        g.save();
        g.lineCap = 'round';
        g.lineWidth = 2;
        for (const [x, y, width, height] of [[95, 213, 32, 91], [254, 186, 14, 211],
            [373, 312, 7, 85], [1290, 299, 9, 94], [1405, 187, 19, 181], [1560, 218, 22, 74]]) {
            for (let j = 0; j < 15; j++) {
                const a = (j * 0.637 + t * (0.58 + (j % 6) * 0.09)) % 1;
                const left = x - width / 2 + width * j / 15 + sin(6 * a + j);
                g.globalAlpha = 0.65 * sin(a * Math.PI);
                g.strokeStyle = j % 3 ? '#fffdf3' : '#9cebf5';
                g.beginPath();
                g.moveTo(left, y + a * (height - 19));
                g.lineTo(left - 1, y + a * (height - 19) + 19);
                g.stroke();
            }
        }
        g.restore();
    }

    // Flight feathers rotate around the carpal joint, lagging the upper wing.
    function wing(g, beat, back) {
        g.save();
        g.translate(0, -2);
        g.rotate(-0.65 + 0.76 * sin(beat) + (back ? -0.3 : 0));
        const white = back ? '#a2cdd8' : '#fff8df';
        g.fillStyle = white;
        g.beginPath();
        g.moveTo(9, 3);
        g.quadraticCurveTo(22, -27, 12, -38);
        g.lineTo(-11, -37);
        g.lineTo(-9, 2);
        g.fill();
        g.translate(1, -31);
        g.rotate(-0.42 + 0.48 * sin(beat - 0.65));
        feathers[Number(back)](g);
        g.restore();
    }

    const feathers = ['#fff8df', '#a2cdd8'].map(white => gate.sprite(-41, -52, 75, 67, g => {
        for (let i = 0; i < 10; i++) {
            g.save();
            g.rotate(0.53 - i * 0.165);
            g.fillStyle = i < 6 ? white : '#273b50';
            g.strokeStyle = '#7c8e95';
            g.lineWidth = 0.55;
            g.beginPath();
            g.moveTo(-5, 7);
            g.quadraticCurveTo(-8, -14, 1, -48 + i * 2);
            g.quadraticCurveTo(7, -17, 5, 6);
            g.fill();
            g.stroke();
            g.restore();
        }
    }));

    function crane(g, t, second) {
        const u = (t / 43 + (second ? 0.56 : 0.43)) % 1;
        const beat = t * (second ? 1.81 : 1.66);
        const scale = second ? 0.59 : 0.83;
        g.save();
        g.translate(-150 + u * 1990, (second ? 96 : 147) + 32 * sin(tau * u) + 6 * cos(beat));
        g.scale(scale, scale);
        g.lineCap = 'round';
        g.strokeStyle = '#2c3447';
        g.lineWidth = 1.8;
        for (const y of [2, 6]) {
            g.beginPath(); g.moveTo(-6, 0); g.lineTo(-65, y); g.stroke();
        }
        wing(g, beat - 0.22, true);
        g.beginPath();
        g.moveTo(-25, 0);
        g.bezierCurveTo(-7, -11, 8, -7, 21, -4);
        g.quadraticCurveTo(38, -3, 49, -13);
        g.quadraticCurveTo(59, -18, 60, -10);
        g.bezierCurveTo(39, -10, 35, 9, 0, 7);
        g.closePath();
        g.fillStyle = '#fff9eb'; g.fill();
        g.strokeStyle = '#7c8691'; g.lineWidth = 0.8; g.stroke();
        g.beginPath(); g.moveTo(56, -14); g.lineTo(81, -15); g.lineTo(57, -10);
        g.fillStyle = '#b66e27'; g.fill();
        g.fillStyle = '#cb271b'; g.beginPath(); g.ellipse(54, -14, 5, 2.6, -0.2, 0, tau); g.fill();
        g.beginPath(); g.moveTo(24, 0); g.quadraticCurveTo(35, 1, 55, -12);
        g.lineWidth = 3; g.strokeStyle = '#28374d'; g.stroke();
        wing(g, beat, false);
        g.restore();
    }

    function sky(g, sheet, t) {
        waterfalls(g, t);
        g.save();
        for (let i = 0; i < 7; i++) {
            const x = (i < 4 ? 0 : 1025) + 125 + (i % 4) * 150 + 34 * sin(t * 0.19 + i);
            const u = (t / (31 + i) + 0.374 * i) % 1;
            g.globalAlpha = Math.min(1, u * 6, (1 - u) * 6) * 0.82;
            ornament(g, sheet, 'lantern', x, 343 - 378 * u, 14 + i % 3 * 5, 0.19 * sin(t + i));
        }
        for (const side of [-1, 1]) {
            g.globalAlpha = 0.58;
            ornament(g, sheet, 'cloud', 836 + side * (411 + 96 * sin(t * 0.21)), 119, 273, 0, side);
            g.globalAlpha = 0.8;
            ornament(g, sheet, 'cloud', 836 + side * (382 + 73 * sin(t * 0.31)), 384, 385, 0, -side);
        }
        g.restore();
        sun(g, t);
        crane(g, t, false);
        crane(g, t, true);
    }

    function foreground(g, sheet, t) {
        for (const side of [-1, 1]) {
            const edge = side < 0 ? 0 : W;
            gate.streamer(g, edge, 54, -side, t * 0.62 + side, 169, ['#a20d21', '#ed3230', '#ff9a75']);
            ornament(g, sheet, 'lantern', edge - side * 177, 37, 62, sin(t * 0.82 + side) * 0.12);
            ornament(g, sheet, 'branch', edge - side * 119, -34, 345, side * (0.18 + 0.035 * sin(t * 0.54)), -side);
            ornament(g, sheet, 'cloud', edge - side * (94 + 75 * sin(t * 0.34)), 722, 480, side * 0.11, side);
            ornament(g, sheet, 'cloud', edge - side * (340 + 111 * sin(0.27 * t + side)), 857, 425, side * 0.04, -side);
            ornament(g, sheet, 'lotus', edge - side * 205, 799 + 6 * cos(t * 0.95 + side), 161, 0.04 * sin(t), side);
            ornament(g, sheet, 'lotus', edge - side * 327, 870 + 4 * sin(t * 0.84), 90, side * 0.24, -side);
        }
    }

    const silkPetal = gate.sprite(-10, -9, 20, 18, g => {
        g.scale(9, 9);
        g.beginPath();
        g.moveTo(-1, 0);
        g.bezierCurveTo(-0.4, -0.9, 1.2, -1, 1, 0);
        g.bezierCurveTo(1, 0.86, -0.43, 0.91, -1, 0);
        g.fillStyle = '#fb9098'; g.fill();
        g.quadraticCurveTo(0.1, 0.33, 0.99, -0.07);
        g.fillStyle = '#ffcfca'; g.fill();
    });
    function petal(g, x, y, r, angle) {
        g.save();
        g.translate(x, y);
        g.rotate(angle);
        g.scale(r / 9, r * (0.56 + 0.32 * cos(angle * 1.3)) / 9);
        silkPetal(g);
        g.restore();
    }

    function festival(canvas, sheet, atlas, plate) {
        // The palace covers every pixel. An opaque surface avoids a full
        // display-sized alpha blend when the LED controller scales the scene.
        const g = canvas.getContext('2d', { alpha: false });
        const petals = Array.from({ length: 61 }, () => ({
            x: Math.random() * W, u: Math.random(), period: 12 + Math.random() * 8, r: 3 + Math.random() * 7
        }));
        return t => {
            g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
            g.drawImage(plate, 0, 0, W, H);
            sky(g, sheet, t);
            gate.perform(g, atlas, t);
            g.save();
            g.translate(4 * sin(t * 0.41), 1.8 * cos(t * 0.34));
            foreground(g, sheet, t);
            g.restore();
            for (const p of petals) {
                const y = (p.u + t / p.period) % 1;
                const x = p.x + 64 * sin(t * 0.62 + p.u * 25) + 29 * sin(t * 1.16 + p.x);
                petal(g, x, y * (H + 48) - 24, p.r, t * 1.61 + p.x);
            }
            return g;
        };
    }

    // Preserve the horizontal troupe on portrait displays. Continue the scene
    // into the space above and below it using full-size foreground pieces.
    function portraitFrame(g, sheet, t, ratio) {
        const height = W * ratio;
        const gap = (height - W * 0.71) / 2;
        g.save();
        g.scale(1, H / height);
        for (const side of [-1, 1]) {
            const edge = side < 0 ? 0 : W;
            const drift = sin(t * 0.48 + side);
            ornament(g, sheet, 'cloud', edge - side * (364 + 92 * drift), gap - 160, 1043, 0, side);
            ornament(g, sheet, 'cloud', edge - side * (671 - 62 * drift), gap * 0.32, 733, 0, -side);
            ornament(g, sheet, 'lantern', edge - side * 310, 62, 170, 0.14 * drift);
            ornament(g, sheet, 'branch', edge - side * 200, -120, 997, side * 0.14, -side);
            for (let i = 0; i < 3; i++) {
                const x = 359 + 238 * (i % 2) + 100 * sin(t * 0.35 + i);
                ornament(g, sheet, 'cloud', edge - side * x, height - gap * (1 - i * 0.34) - 146, 1184, 0, side);
            }
            ornament(g, sheet, 'lotus', edge - side * 333, height - 421 + 26 * drift, 507, 0, side);
            ornament(g, sheet, 'lotus', edge - side * 617, height - 212 - 28 * drift, 267, 0, -side);
        }
        g.restore();
    }

    Object.assign(gate, { festival, glow, ornament, petal, portraitFrame });
})(window.HeavenlyGate);
