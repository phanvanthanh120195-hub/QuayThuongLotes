// LuckyDraw – màn chiếu.
// Kết quả do server quyết định (POST /api/draw) ngay khi bấm Bắt đầu; trang chỉ diễn hiệu ứng rồi dừng đúng mã đã quay.
// Không viết cứng chữ hiển thị ở đây: mọi chữ lấy từ window.LD.i18n do server render theo ngôn ngữ.
(function () {
    'use strict';

    var LD = window.LD;
    var $ = function (s) { return document.querySelector(s); };
    var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
    function T(key) {
        var s = LD.i18n[key] || key, args = arguments;
        return s.replace(/\{(\d)\}/g, function (_, i) { var v = args[+i + 1]; return v == null ? '' : v; });
    }
    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }
    /**
     * Phím Bắt đầu / Dừng: Space hoặc Enter (kể cả nút bấm USB to giả lập phím Space).
     * Xét cả e.code (phím vật lý): khi bộ gõ tiếng Hoa / tiếng Việt của Windows đang bật,
     * trình duyệt báo e.key = "Process" (keyCode 229) thay vì " ", nhưng e.code vẫn là "Space".
     */
    function isStartKey(e) {
        return e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter'
            || e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter'
            || e.keyCode === 32 || e.keyCode === 13;
    }
    var lastStartKey = 0;

    var store = {
        get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
        set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ } }
    };

    var state = {
        ev: null,
        prizes: [],
        idx: 0,
        results: [],
        phase: 'idle',          // idle | spinning | stopping | congrats
        req: null,
        pendingDraw: null,      // { prizeId, requestId } lượt quay gửi chưa chắc thành công (lỗi mạng)
        lastRes: null,
        freshBatch: null,
        lastShown: null,      // người đang hiện ở màn "Kết quả vừa quay" (null = không mở)
        autoTimer: 0,
        spinRaf: 0,
        slotCount: 1,
        viewPrizeId: null,      // tab đang xem trong bảng "Danh sách trúng giải"
        needRefresh: false,
        needReload: false,
        allDone: null,          // tất cả giải đã đủ người? (null = chưa tải lần nào)
        honorPending: false,    // vừa xong hết giải → chờ về màn chính để tự mở vinh danh
        honorTimer: 0
    };

    // ------------------------------------------------------------------ API
    var stageRequests = 0;
    function api(url, opts) {
        opts = opts || {};
        var init = { method: opts.method || 'GET', headers: { Accept: 'application/json' }, credentials: 'same-origin' };
        if (opts.body !== undefined) {
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(opts.body);
        }
        if (init.method !== 'GET') init.headers.RequestVerificationToken = LD.token;
        // opts.timeout: quá thời gian thì huỷ, coi như lỗi mạng
        var ctl = opts.timeout && window.AbortController ? new AbortController() : null, tm = 0;
        if (ctl) { init.signal = ctl.signal; tm = setTimeout(function () { ctl.abort(); }, opts.timeout); }
        function netErr() {
            clearTimeout(tm);
            var err = new Error(T('networkError'));
            err.network = true;     // không tới được máy chủ (rớt mạng / quá thời gian)
            throw err;
        }
        var stageRequest = url !== '/api/health';
        if (stageRequest) stageRequests++;
        return fetch(url, init).then(function (r) {
            return r.text().then(function (t) {
                clearTimeout(tm);
                var data = null;
                try { data = t ? JSON.parse(t) : null; } catch (e) { /* không phải JSON */ }
                if (!r.ok) {
                    var msg = (data && data.message) || (r.status === 401 || r.status === 403 ? T('sessionExpired') : T('networkError'));
                    var err = new Error(msg);
                    err.status = r.status;
                    throw err;
                }
                return data;
            }, netErr);
        }, netErr).finally(function () {
            if (stageRequest) stageRequests--;
        });
    }

    /** Lỗi tạm thời đáng thử lại: rớt mạng tới máy chủ, hoặc máy chủ không tới được database (503). */
    function isTransient(e) {
        return !!(e && (e.network || e.status === 502 || e.status === 503 || e.status === 504));
    }

    // ------------------------------------------------------------------ Trạng thái kết nối
    // Hỏi /api/health định kỳ (10 giây; khi đang lỗi thì 3 giây). Mất kết nối → hiện dải đỏ ở trên cùng;
    // có lại → báo xanh vài giây rồi tải lại dữ liệu cho khớp.
    var Conn = {
        ok: true,
        timer: 0,
        hideTimer: 0,
        start: function () {
            var self = this;
            window.addEventListener('online', function () { self.check(); });
            window.addEventListener('offline', function () { self.set(false, 'server'); });
            this.check();
        },
        check: function () {
            var self = this;
            clearTimeout(this.timer);
            api('/api/health', { timeout: 6000 }).then(function () {
                self.set(true);
            }, function (e) {
                self.set(false, e.network ? 'server' : 'db');
            }).then(function () {
                clearTimeout(self.timer);
                self.timer = setTimeout(function () { self.check(); }, self.ok ? 10000 : 3000);
            });
        },
        /** kind: 'server' | 'db' | 'retry' (đang thử quay lại) */
        set: function (ok, kind) {
            var box = $('#connStatus'), was = this.ok;
            this.ok = ok;
            if (!box) return;
            clearTimeout(this.hideTimer);
            if (!ok) {
                box.textContent = T(kind === 'db' ? 'connDb' : kind === 'retry' ? 'connRetry' : 'connServer');
                box.className = 'conn-status bad';
                box.hidden = false;
                if (was) { clearTimeout(this.timer); this.timer = setTimeout(this.check.bind(this), 3000); }
                return;
            }
            if (was) { box.hidden = true; return; }
            box.textContent = T('connBack');
            box.className = 'conn-status good';
            box.hidden = false;
            this.hideTimer = setTimeout(function () { box.hidden = true; }, 3000);
            if (!state.ev) return;
            if (state.phase === 'idle') refreshData(false); else state.needRefresh = true;
        }
    };

    /** Mã lượt quay (UUID v4). Không dùng crypto.randomUUID vì nó cần HTTPS, còn màn chiếu hay mở qua http://IP-LAN. */
    function newRequestId() {
        var b = new Uint8Array(16);
        window.crypto.getRandomValues(b);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
        return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
    }

    var DRAW_RETRY_MS = 60000;   // thử lại tối đa 60 giây trong lúc các ô vẫn quay
    /**
     * Gửi lệnh quay; gặp lỗi mạng thì tự thử lại với CÙNG mã lượt quay.
     * Server thấy mã đã ghi → trả lại đúng kết quả cũ, nên không bao giờ quay trùng.
     * Bỏ cuộc thì vẫn giữ mã (state.pendingDraw): bấm quay lại cùng giải sẽ dùng lại mã đó.
     */
    function drawWithRetry(prizeId) {
        var pd = state.pendingDraw;
        if (!pd || pd.prizeId !== prizeId) pd = state.pendingDraw = { prizeId: prizeId, requestId: newRequestId() };
        var body = { prizeId: prizeId, requestId: pd.requestId }, t0 = Date.now(), n = 0;
        return new Promise(function (resolve, reject) {
            (function attempt() {
                api('/api/draw', { method: 'POST', body: body, timeout: 20000 }).then(function (res) {
                    if (state.pendingDraw === pd) state.pendingDraw = null;
                    if (n > 0) Conn.check();
                    resolve(res);
                }, function (e) {
                    if (!isTransient(e)) { if (state.pendingDraw === pd) state.pendingDraw = null; reject(e); return; }
                    if (Date.now() - t0 > DRAW_RETRY_MS) { reject(e); return; }
                    n++;
                    Conn.set(false, 'retry');
                    setTimeout(attempt, Math.min(5000, 1000 * n));
                });
            })();
        });
    }

    // ------------------------------------------------------------------ Chữ theo ngôn ngữ trong theme_json
    function loc(t) {
        if (!t) return '';
        var c = LD.culture;
        if (c === 'zh-TW') return t.zhTW || t.vi || '';
        if (c === 'zh-CN') return t.zhCN || t.zhTW || t.vi || '';
        if (c.indexOf('en') === 0) return t.en || t.vi || '';
        return t.vi + "(" + t.zhCN +")" || '';
    }
    var fontVar = function (f) { return '"' + String(f || 'Anton').replace(/"/g, '') + '"'; };

    /** Năm âm lịch (can chi): lấy năm ghi trong tên sự kiện ("… 2027"), không có thì lấy năm của ngày sự kiện. */
    function lunarYear(ev) {
        var m = /(?:^|\D)((?:19|20)\d\d)(?!\d)/.exec(ev.name || '') || /(\d{4})\s*$/.exec(ev.date || '');
        if (!m) return '';
        var can = (+m[1] - 4) % 10, chi = (+m[1] - 4) % 12, c = LD.culture || 'vi-VN';
        if (/^zh/.test(c)) return '甲乙丙丁戊己庚辛壬癸'.charAt(can) + '子丑寅卯辰巳午未申酉戌亥'.charAt(chi) + '年';
        if (/^en/.test(c)) return 'Year of the ' + ['Rat', 'Ox', 'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Goat', 'Monkey', 'Rooster', 'Dog', 'Pig'][chi];
        return 'Năm ' + ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'][can] + ' ' +
            ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'][chi];
    }

    function applyTheme() {
        var ev = state.ev, t = ev.theme, p = ev.preset, root = document.documentElement.style, body = document.body;
        root.setProperty('--bg', p.bg);
        root.setProperty('--accent', p.accent);
        body.classList.toggle('light', !!p.light);
        root.setProperty('--title-font', fontVar(t.titleFont));
        root.setProperty('--title-color', t.titleColor || p.accent);
        root.setProperty('--title-size', String(t.titleSize || 64));
        root.setProperty('--digit-font', fontVar(t.digitBox && t.digitBox.fontFamily));
        root.setProperty('--digit-radius', ((t.digitBox && t.digitBox.radius) || 0) + '%');
        root.setProperty('--bg-blur', (t.backgroundBlur || 0) + 'px');
        root.setProperty('--bg-dim', t.backgroundPath ? String((t.backgroundDim || 0) / 100) : '0');
        $('.bg-img').style.backgroundImage = t.backgroundPath ? 'url("' + encodeURI(t.backgroundPath) + '")' : 'none';
        // Mây đung đưa / dê chớp mắt – chỉ với ảnh nền có sẵn của chủ đề (ảnh tải lên thì tắt)
        if (window.BgScene) BgScene.apply(t.backgroundPath ? null : p.bg);
        var logo = $('#logo');
        if (t.logoPath) { logo.src = t.logoPath; logo.hidden = false; } else { logo.hidden = true; }
        // Màn chiếu không còn bảng danh sách trúng giải → luôn bố cục 1 cột (cài đặt vị trí bảng không còn tác dụng)
        body.classList.remove('pos-bottom', 'pos-left', 'pos-right');
        body.classList.add('pos-bottom');
        applyCursor(t.cursor, t.cursorSize);
        if (window.CursorFx) CursorFx.setButtonSparkler(!t.startButton || t.startButton.sparkler !== false);
        // Tắt tự ẩn thì thanh công cụ và nút góc luôn hiện rõ, kể cả khi toàn màn hình.
        body.classList.toggle('no-dim', !t.dimOnIdle);
        if (!t.dimOnIdle) body.classList.remove('btn-idle');
        $('#btnStart').classList.remove('s1', 's2', 's3', 's4', 's5', 's6');
        $('#btnStart').classList.add('s' + ((t.startButton && t.startButton.style) || 2));
        $('#eventTitle').textContent = ev.name;
        $('#eventTitle').setAttribute('data-text', ev.name);   // lớp mặt chữ vàng của tiêu đề 3D (::after)
        // dòng phụ tiếng Trung (trống = ẩn); bố cục Hai khung thêm năm âm lịch: "2027年尾牙 · Năm Đinh Mùi"
        $('#eventTitleZh').textContent = (LD.layout === 'split' ? [ev.nameZh, lunarYear(ev)] : [ev.nameZh]).filter(Boolean).join(' · ');
        body.classList.toggle('no-title-banner', t.titleBanner === false);
        // Cấu hình riêng bố cục Hai khung (Admin › Giao diện › Bố cục)
        var sp = (t.layouts && t.layouts.split) || {};
        root.setProperty('--split-left', Math.min(50, Math.max(25, sp.leftWidth || 36)) + '%');
        body.classList.toggle('split-no-progress', sp.showProgress === false);   // bảng hiệu đỏ viền vàng sau tiêu đề
        // Hiệu ứng ảnh giải (Admin › Giao diện › Bố cục Hai khung): CSS đọc class, pháo hoa do ImageFx bắn
        body.classList.toggle('img-rays', !!sp.imageRays);
        body.classList.toggle('img-motion', !!sp.imageMotion);
        body.classList.toggle('img-fx-always', !!sp.imageFxAlways);
        ImageFx.enabled = LD.layout === 'split' && !!sp.imageFireworks;
        body.classList.toggle('img-lights', !!sp.imageLights);
        body.classList.toggle('img-orbit', !!sp.imageOrbit);
        ImageLights.set(LD.layout === 'split' && !!sp.imageLights);
        ImageFx.always = !!sp.imageFxAlways;
        ImageFx.sync();
        document.title = ev.name + ' · LuckyDraw';
        StageFx.setSpeed(t.fireworksSpeed || 100);
        // Admin › Giao diện › Mật độ pháo hoa khi quay: 0 (mặc định) = lúc quay giống lúc chờ, không che dãy số
        if (StageFx.setSpinDensity) StageFx.setSpinDensity(t.spinFireworksDensity || 0);
        StageFx.setAmbient(t.stageEffect);
        poke();   // áp dụng tùy chọn tự ẩn ngay khi cập nhật giao diện
    }

    // ------------------------------------------------------------------ Dữ liệu
    function cur() { return state.prizes[state.idx] || null; }
    /** Tên giải đầy đủ: giải con kèm tên nhóm – "Giải 7 · Xe máy điện". */
    function fullName(p) { return p ? (p.groupName ? p.groupName + ' · ' + p.name : p.name) : ''; }
    /** Tên tiếng Trung đầy đủ (kèm nhóm), null khi không có. */
    function fullNameZh(p) {
        if (!p || !p.nameZh) return p && p.groupNameZh ? p.groupNameZh : null;
        return p.groupNameZh ? p.groupNameZh + ' · ' + p.nameZh : p.nameZh;
    }
    /** Phần thưởng: của giải con, chưa nhập thì dùng phần thưởng chính của nhóm. */
    // Dòng dưới ảnh: giải thường = phần thưởng; giải con = tên giải con (vd. "Đồng hồ thông minh…") – tên nhóm ở tiêu đề
    function rewardOf(p) { return p ? (p.groupName ? (p.reward || p.name) : (p.reward || p.groupReward || '')) : ''; }
    function rewardZhOf(p) { return p ? (p.groupName && !p.reward ? p.nameZh : p.rewardZh) : null; }

    function loadAll() {
        return api('/api/view/event').then(function (ev) {
            if (state.ev && state.ev.eventId !== ev.eventId) { location.reload(); return; }
            // Admin đổi bố cục màn chiếu → khung HTML khác hẳn (Views/Home/Layouts/{key}) → tải lại trang
            // (đang xem trước bằng /?layout=… thì giữ nguyên bố cục xem trước)
            if (!LD.layoutPreview && ((ev.theme && ev.theme.layout) || 'classic') !== (LD.layout || 'classic')) { location.reload(); return; }
            state.ev = ev;
            applyTheme();
            Sound.configure(ev.sound);
            return refreshData(true);
        }).catch(function (e) {
            if (e.status === 404) location.reload(); else toast(e.message, true);
        });
    }

    function refreshData(rebuild) {
        var keepId = cur() ? cur().prizeId : null;
        return Promise.all([api('/api/view/prizes'), api('/api/view/results')]).then(function (r) {
            state.prizes = r[0] || [];
            state.results = r[1] || [];
            var i = keepId == null ? -1 : state.prizes.findIndex(function (p) { return p.prizeId === keepId; });
            if (i < 0) {
                i = state.prizes.findIndex(function (p) { return p.remaining > 0; });
                if (i < 0) i = Math.max(0, state.prizes.length - 1);
                rebuild = true;
            }
            var prizeChanged = i !== state.idx;
            state.idx = i;
            var viewOk = state.prizes.some(function (p) { return p.prizeId === state.viewPrizeId; });
            if (prizeChanged || !viewOk) state.viewPrizeId = cur() ? cur().prizeId : null;
            var want = wantedSlots();
            if (rebuild || prizeChanged || (state.lastRes == null && want !== state.slotCount)) buildSlots(want);
            renderAll();
            if (!$('#sumModal').hidden) {
                var scroller = $('#sumRows').closest('.dm-table'), top = scroller ? scroller.scrollTop : 0;
                renderSummary();
                if (scroller) scroller.scrollTop = top;   // giữ chỗ đang xem
            }
            Sound.update();
            trackAllDone();
        }).catch(function (e) { toast(e.message, true); });
    }

    function wantedSlots() {
        var p = cur();
        if (!p) return 1;
        return Math.max(1, p.remaining > 0 ? p.nextTake : p.drawPerTurn);
    }

    // ------------------------------------------------------------------ Ô quay số
    function padCode(code) {
        var len = state.ev.codeLength;
        code = String(code || '').toUpperCase();
        return code.length >= len ? code.slice(code.length - len) : new Array(len - code.length + 1).join(' ') + code;
    }

    function digitStyle() {
        var s = state.ev && state.ev.theme.digitBox && state.ev.theme.digitBox.style;
        return s === 'gold' || s === 'drum' ? s : 'glass';
    }

    // Số dãy ô trên mỗi hàng: 2–4 người → 2 cột (4 người = 2 hàng × 2), nhiều hơn thì gần vuông
    function slotCols(n) {
        if (n <= 1) return 1;
        if (LD.layout === 'split') return n <= 4 ? 1 : 2;      // Hai khung: khung phải hẹp → xếp hàng dọc
        if (n <= 4) return 2;
        return Math.min(n, Math.round(Math.sqrt(n * 1.8)));
    }

    function sizeSlots() {
        var n = state.slotCount, len = state.ev ? state.ev.codeLength : 4;
        var side = document.body.classList.contains('pos-bottom') ? 0 : 0.27;
        var classic = LD.layout === 'classic' && digitStyle() !== 'drum';
        // Chiều rộng cho hàng ô: tối đa 90% màn hình (Cổ điển + bảng kết quả ở dưới: 96%),
        // và không vượt khung chứa ô số của bố cục (vd. khung phải)
        var availW = window.innerWidth * ((classic && !side ? 0.96 : 0.9) - side), host = $('#slots') && $('#slots').parentElement;
        if (host) {
            var hs = getComputedStyle(host);
            availW = Math.min(availW, host.clientWidth - parseFloat(hs.paddingLeft) - parseFloat(hs.paddingRight));
        }
        var cols = slotCols(n);
        var drum = digitStyle() === 'drum';                  // trống 3D: ô rộng hơn + khung vàng dày
        var extra = drum ? 1 : n === 1 ? 0 : 0.75;           // khung + khoảng cách giữa các dãy ô
        var per = drum ? 1.16 : 1.1, cap = n === 1 ? 180 : 150;
        if (classic) {
            // Cổ điển (classic.css): ô hẹp 0,9 + khoảng cách 0,08 ô ≈ 0,98 mỗi ô; khung dãy + hở giữa cột ≈ 0,6 ô
            per = 0.98;
            if (n > 1) extra = 0.6;
            // 1 người: ô không quá to (trước 180); nhiều người (xếp 2 cột, 16 ô/hàng): cho phép cao tới 170
            cap = n === 1 ? 140 : 170;
        }
        if (LD.layout === 'split') {                         // Hai khung: mỗi dãy có dải nền
            // Ô tự giãn ngang lấp đầy khung (split.css) → per chỉ giới hạn chiều cao: ô không cao hơn bề ngang của nó
            // (1 ô + khoảng cách 0,16 ô ≈ 1,14)
            if (!drum) per = 1.14;
            if (!drum) extra = cols > 1 ? 0.75 : 0.32;
            cap = 220;
        }
        var wBox = availW / (cols * (len * per + extra));
        var hi = Math.floor(Math.max(22, Math.min(wBox, cap))), lo = 22;
        // Vùng phải vừa màn hình: bố cục đánh dấu bằng data-fit-root, mặc định là .stage-main
        var rootStyle = document.documentElement.style,
            main = document.querySelector('[data-fit-root]') || document.querySelector('.stage-main');
        var pill = document.querySelector('.pill');
        // Mép trên thanh công cụ → CSS bố cục dừng khung trên thanh này (vd. Hai khung)
        if (pill && pill.offsetHeight) rootStyle.setProperty('--pill-top', pill.getBoundingClientRect().top + 'px');
        function fits(b) {
            rootStyle.setProperty('--box', b + 'px');
            if (!main) return true;
            if (main.scrollHeight > main.clientHeight + 1) return false;
            // khung chứa ô số (vd. khung phải) cũng không được tràn, kẻo nút lấn vào lề dưới của khung
            if (host && host.scrollHeight > host.clientHeight + 1) return false;
            // Thanh công cụ .pill cố định ở đáy (nằm ngoài luồng) → nội dung không được lấn xuống dưới mép trên của nó
            // (cửa sổ chưa toàn màn hình thì chiều cao ít, dễ bị đè)
            if (!pill || !pill.offsetHeight) return true;
            var limit = pill.getBoundingClientRect().top - 6, bottom = 0;
            for (var c = main.firstElementChild; c; c = c.nextElementSibling) {
                // bỏ qua phần tử ẩn (vd. dòng cảnh báo #warn chỉ giữ chỗ) – khi nó hiện, renderAll gọi lại sizeSlots
                if (c === pill || !c.offsetHeight || getComputedStyle(c).visibility === 'hidden') continue;
                bottom = Math.max(bottom, c.getBoundingClientRect().bottom);
            }
            return bottom <= limit;
        }
        // Tìm cỡ ô LỚN NHẤT mà toàn bộ khu chính vẫn vừa màn hình (bảng kết quả có chiều cao cố định)
        var top = hi;
        function best() {
            var h = top, l = lo;
            if (fits(h)) return h;
            while (h - l > 1) {
                var mid = (l + h) >> 1;
                if (fits(mid)) l = mid; else h = mid;
            }
            fits(l);
            return l;
        }
        // Cổ điển: ảnh giải to (classic.css) tranh chiều cao với ô số. Giải nhiều người (2 hàng ô) mà ô bị chiều cao
        // ép nhỏ hơn hẳn cỡ bề ngang cho phép → thu nhỏ ảnh từng bước (tối thiểu 90px) cho tới khi ô đạt cỡ bề ngang.
        var badge = classic && document.querySelector('.prize-badge');
        if (badge) badge.style.removeProperty('--badge');
        // Lúc đo tắt hiệu ứng dịch / phóng to (nút đang lún khi nhấn chuột, ô đang loé khi vừa dừng – stage.css):
        // vài px lòi ra ngoài khung làm mọi cỡ ô đều "tràn" → ô bị co về cỡ nhỏ nhất
        document.body.classList.add('fit-measuring');
        try {
            var b = best();
            if (badge && b < top * 0.92) {
                var size = badge.getBoundingClientRect().height;
                while (b < top * 0.92 && size > 90) {
                    size = Math.max(90, Math.round(size * 0.85));
                    badge.style.setProperty('--badge', size + 'px');
                    b = best();
                }
            }
        } finally {
            document.body.classList.remove('fit-measuring');
        }
    }

    function buildSlots(n) {
        state.slotCount = n;
        state.lastRes = null;
        var wrap = $('#slots'), len = state.ev.codeLength;
        var ph = (state.ev.theme.digitBox && state.ev.theme.digitBox.placeholder) || '?';
        wrap.innerHTML = '';
        state.drum = digitStyle() === 'drum';
        wrap.className = 'slots ' + digitStyle();
        var cols = slotCols(n), row = null;
        for (var s = 0; s < n; s++) {
            // Mỗi hàng 1 .slot-row (cố định số cột, hàng thiếu vẫn căn giữa)
            if (s % cols === 0) row = wrap.appendChild(el('div', 'slot-row'));
            var slot = el('div', 'slot' + (n > 1 ? ' multi' : ''));
            for (var i = 0; i < len; i++) {
                var b = el('div', 'box');
                b.dataset.pos = i;
                var r = el('span', 'reel');
                if (state.drum) {                            // trống 3D: 5 tấm số (2 trên, giữa, 2 dưới)
                    for (var k = 0; k < 5; k++) r.appendChild(el('i', null, k === 2 ? ph : ''));
                    drumPlace(r, 0);
                } else {
                    r.appendChild(el('i', null, ph));
                    r.appendChild(el('i'));
                }
                b.appendChild(r);
                slot.appendChild(b);
            }
            row.appendChild(slot);
        }
        sizeSlots();
    }

    // ------------------------------------------------------------------ Cuộn ô số (kiểu vòng quay dọc)
    // 1) Đang quay: mọi ô cuộn ĐỒNG BỘ qua dãy ký tự A→Z rồi 0→9, ký tự mới trồi lên từ dưới.
    // 2) Bấm dừng: các ô tách nhịp (vị trí + tốc độ ngẫu nhiên).
    // 3) Dừng lần lượt từ trái sang phải: mỗi cột hãm lại, nảy nhẹ đúng vào ký tự trúng rồi loé sáng.
    var REEL_SPEED = 18;      // ký tự / giây khi quay đồng bộ
    var LAND_MS = 560;        // thời gian một ô hãm lại
    var reel = { seq: ['0'], pos: 0, speed: 0, start: 0, last: 0 };

    function reelSeq() {
        var set = {};
        (state.ev.codeChars || []).forEach(function (s) {
            for (var i = 0; i < s.length; i++) if (s.charAt(i) !== ' ') set[s.charAt(i)] = 1;
        });
        var arr = Object.keys(set);
        if (!arr.length) arr = '0123456789'.split('');
        function rank(c) { return /[A-Z]/.test(c) ? 0 : /[0-9]/.test(c) ? 1 : 2; }
        return arr.sort(function (a, b) { return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0); });
    }

    // Trống 3D: đặt 5 tấm quanh trục. Tấm k (0..4, giữa = 2) nghiêng (k-2-frac)*36° → frac tăng thì số trôi lên,
    // số kế tiếp trồi từ dưới (giống dải cuộn phẳng). Tấm quay ra sau (>90°) tự ẩn nhờ backface-visibility.
    var DRUM_STEP = 36;
    function drumPlace(r, frac) {
        for (var k = 0; k < r.children.length; k++)
            r.children[k].style.transform = 'rotateX(' + (-(k - 2 - frac) * DRUM_STEP).toFixed(2) + 'deg) translateZ(var(--r))';
    }

    function boxStatic(b, ch) {
        var r = b.firstChild;
        if (state.drum) {
            for (var k = 0; k < r.children.length; k++) r.children[k].textContent = k === 2 && ch !== ' ' ? ch : '';
            drumPlace(r, 0);
            b.shownIdx = null;
            return;
        }
        r.style.transform = '';
        r.children[0].textContent = ch === ' ' ? '' : ch;
        r.children[1].textContent = '';
        b.shownIdx = null;
    }

    function boxRender(b, pos) {
        var seq = reel.seq, n = seq.length, i = Math.floor(pos), idx = ((i % n) + n) % n;
        var r = b.firstChild;
        if (state.drum) {
            if (b.shownIdx !== idx) {
                b.shownIdx = idx;
                for (var k = 0; k < r.children.length; k++) r.children[k].textContent = seq[(((idx + k - 2) % n) + n) % n];
            }
            drumPlace(r, pos - i);
            return;
        }
        if (b.shownIdx !== idx) {
            b.shownIdx = idx;
            r.children[0].textContent = seq[idx];
            r.children[1].textContent = seq[(idx + 1) % n];
        }
        r.style.transform = 'translateY(' + (-(pos - i) * 100).toFixed(2) + '%)';
    }

    function easeOutBack(u) { var c1 = 1.4, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); }

    function startSpin() {
        reel.seq = reelSeq();
        reel.pos = Math.random() * reel.seq.length;
        reel.speed = 0;
        reel.start = reel.last = performance.now();
        $$('#slots .box').forEach(function (b) {
            b.classList.remove('locked', 'blank', 'hit');
            b.classList.add('spin');
            b.locked = false;
            b.rs = null;
            b.shownIdx = null;
        });
        $('#slots').classList.remove('done');
        cancelAnimationFrame(state.spinRaf);
        state.spinRaf = requestAnimationFrame(reelFrame);
    }

    function reelFrame(t) {
        var dt = Math.min(0.05, (t - reel.last) / 1000);
        reel.last = t;
        reel.speed = REEL_SPEED * Math.min(1, 0.25 + (t - reel.start) / 700);   // tăng tốc trong 0,7 giây đầu
        reel.pos += reel.speed * dt;
        $$('#slots .box.spin').forEach(function (b) {
            var rs = b.rs;
            if (!rs) { boxRender(b, reel.pos); return; }
            if (rs.land) {
                var u = (t - rs.land.t0) / LAND_MS;
                if (u >= 1) { finishLand(b, rs.land.k); return; }
                rs.pos = rs.land.p0 + (rs.land.k - rs.land.p0) * easeOutBack(Math.max(0, u));
            } else {
                rs.pos += rs.speed * dt;
            }
            boxRender(b, rs.pos);
        });
        state.spinRaf = requestAnimationFrame(reelFrame);
    }

    /** Tách nhịp: mỗi ô có vị trí và tốc độ riêng. */
    function desync() {
        var n = reel.seq.length;
        $$('#slots .box.spin').forEach(function (b) {
            b.rs = { pos: reel.pos + 1 + Math.random() * (n - 1), speed: REEL_SPEED * (1.05 + Math.random() * 0.45) };
        });
    }

    /** Bắt đầu hãm một ô vào ký tự ch. */
    function land(b, ch) {
        if (!b.rs) b.rs = { pos: reel.pos, speed: REEL_SPEED };
        var t = reel.seq.indexOf(ch);
        if (ch === ' ' || t < 0) {               // ô đệm trống / ký tự lạ: hiện ngay
            boxStatic(b, ch);
            b.classList.remove('spin');
            b.classList.add('locked');
            b.classList.toggle('blank', ch === ' ');
            b.locked = true;
            b.rs = null;
            return;
        }
        var n = reel.seq.length, p0 = b.rs.pos;
        var k = Math.floor(p0 + 2);              // trượt thêm ít nhất 2 ký tự rồi mới dừng
        while (((k % n) + n) % n !== t) k++;
        b.rs.land = { p0: p0, k: k, t0: performance.now() };
    }

    function finishLand(b, k) {
        boxRender(b, k);
        b.rs = null;
        b.locked = true;
        b.classList.remove('spin');
        b.classList.add('locked', 'hit');
        setTimeout(function () { b.classList.remove('hit'); }, 650);
    }

    // Dừng lần lượt từng cột ô từ trái sang phải trong khoảng "thời gian dừng"
    function lockAll(winners, durationMs) {
        return new Promise(function (resolve) {
            var slots = $$('#slots .slot'), len = state.ev.codeLength;
            var codes = winners.map(function (w) { return padCode(w.code); });
            var per = durationMs / len;
            desync();
            for (var i = 0; i < len; i++) {
                (function (i) {
                    setTimeout(function () {
                        slots.forEach(function (slot, si) {
                            var b = slot.children[i];
                            if (b) land(b, codes[si] ? codes[si].charAt(i) : ' ');
                        });
                        setTimeout(function () {
                            if (i === 0) Sound.loop('spin', false);   // cột đầu (chữ V) chốt số → tắt nhạc "Khi đang quay"
                            Sound.sfx('land', 0.6);
                        }, LAND_MS * 0.55);
                    }, per * (i + 1) - LAND_MS * 0.5);
                })(i);
            }
            setTimeout(function () {
                cancelAnimationFrame(state.spinRaf);
                // Chốt chắc chắn mọi ô (phòng khi tab bị ẩn làm khung hình chậm)
                slots.forEach(function (slot, si) {
                    Array.prototype.forEach.call(slot.children, function (b, i) {
                        if (b.locked) return;
                        var ch = codes[si] ? codes[si].charAt(i) : ' ';
                        boxStatic(b, ch);
                        b.classList.remove('spin');
                        b.classList.add('locked');
                        b.classList.toggle('blank', ch === ' ');
                        b.locked = true;
                    });
                });
                resolve();
            }, per * len + LAND_MS * 0.5 + 420);
        });
    }

    // ------------------------------------------------------------------ Quay
    function onStart() {
        if (state.phase === 'congrats') { closeCongrats(); return; }
        if (!LD.canDraw) return;
        var p = cur();
        if (!p) return;
        if (state.phase === 'spinning') { if (p.drawType !== 2) doStop(); return; }
        if (state.phase !== 'idle') return;
        if (p.remaining <= 0) { goNextUnfinished(); return; }

        state.phase = 'spinning';
        state.freshBatch = null;
        Sound.sfx('click');
        Sound.duck(true);
        Sound.holdBg();                                   // quay → tạm dừng nhạc nền
        Sound.loop('spin', true);
        buildSlots(p.nextTake);
        startSpin();
        StageFx.spin(state.ev.theme.spinEffect !== 'none');
        renderAll();

        state.req = drawWithRetry(p.prizeId);
        state.req.catch(function (e) {
            abortSpin();
            toast(isTransient(e) ? T('drawFailed') : e.message, true);
            refreshData(true);
        });
        if (p.drawType === 2) state.autoTimer = setTimeout(doStop, Math.max(1, p.spinSeconds) * 1000);
    }

    function abortSpin() {
        cancelAnimationFrame(state.spinRaf);
        StageFx.spin(false);
        clearTimeout(state.autoTimer);
        Sound.loop('spin', false);
        Sound.stopSfx('stopping');
        Sound.duck(false);
        Sound.resumeBgLater(BG_RESUME_MS);
        state.phase = 'idle';
        buildSlots(wantedSlots());
        renderAll();
    }

    function doStop() {
        if (state.phase !== 'spinning') return;
        state.phase = 'stopping';
        clearTimeout(state.autoTimer);
        Sound.sfx('stopping', 0.8);
        renderButton();
        var p = cur();
        state.req.then(function (res) {
            if (res.winners.length !== $$('#slots .slot').length) { buildSlots(res.winners.length); startSpin(); }
            return lockAll(res.winners, Math.max(800, (p ? p.stopSeconds : 2) * 1000)).then(function () { reveal(res); });
        }, function () { /* lỗi đã xử lý ở onStart */ });
    }

    function reveal(res) {
        Sound.loop('spin', false);
        Sound.stopSfx('stopping');
        StageFx.spin(false);
        state.phase = 'congrats';
        state.lastRes = res;
        state.freshBatch = res.batchId;
        state.viewPrizeId = cur() ? cur().prizeId : null;
        $('#slots').classList.add('done');
        Sound.sfx('reveal');
        StageFx.burst(state.ev.theme.congratsEffect || 'confetti');
        renderButton();
        setTimeout(function () {
            if (state.phase !== 'congrats') return;
            showCongrats(res);
            Sound.sfx('congrats');
        }, 650);
        refreshData(false);
    }

    // Sau khi quay xong: màn chúc mừng toàn màn hình với nút Xác nhận / Bỏ qua
    function showCongrats(res) {
        showLastFull(res.winners, 'draw');
    }

    /** Ảnh tròn của một người; không có ảnh → chữ cái đầu của tên. */
    function photoEl(w, cls) {
        var box = el('div', cls);
        if (w.photo) {
            var img = document.createElement('img');
            img.src = w.photo;
            img.alt = '';
            box.appendChild(img);
        } else {
            box.classList.add('ph');
            var parts = (w.name || '').trim().split(/\s+/);
            box.textContent = (parts[parts.length - 1] || '?').charAt(0);
        }
        return box;
    }

    function closeCongrats() {
        $('#congrats').hidden = true;
        state.lastShown = null;
        state.phase = 'idle';
        Sound.stopSfx('congrats');
        Sound.duck(false);
        if (Sound.hold) Sound.resumeBgLater(BG_RESUME_MS);   // bấm Xác nhận (đóng màn chúc mừng) + 6 giây không quay tiếp → nhạc nền nhỏ rồi to dần
        if (state.needReload) { state.needReload = false; loadAll(); }
        else { state.needRefresh = false; refreshData(false); }
        renderAll();
    }

    function goNextUnfinished() {
        var n = state.prizes.length;
        for (var k = 1; k <= n; k++) {
            var j = (state.idx + k) % n;
            if (state.prizes[j].remaining > 0) { selectPrize(j); return; }
        }
    }

    function selectPrize(i) {
        if (state.phase !== 'idle' || i < 0 || i >= state.prizes.length) return;
        state.idx = i;
        state.viewPrizeId = state.prizes[i].prizeId;
        state.freshBatch = null;
        buildSlots(wantedSlots());
        renderAll();
        Sound.update();
    }

    // ------------------------------------------------------------------ Vắng mặt – quay lại
    /** "Bỏ qua" ở màn chúc mừng: xác nhận → huỷ kết quả + đánh dấu vắng mặt → quay người khác. */
    function skipWinner(w) {
        confirmAbsent(w).then(function (ok) {
            if (!ok) return;
            closeCongrats();
            api('/api/results/' + w.resultId + '/absent', { method: 'POST' }).then(function () {
                toast(T('absentDone'));
                state.freshBatch = null;
                return refreshData(true);
            }).catch(function (e) { toast(e.message, true); refreshData(true); });
        });
    }

    /**
     * Đồng bộ màn "Kết quả vừa quay" với server (sau khi huỷ ở đây hoặc ở màn chiếu khác – ResultChanged):
     * chỉ giữ những người còn kết quả. Không tải lại "lượt mới nhất" vì huỷ hết người thì lượt mới nhất là lượt trước đó.
     */
    function syncLast() {
        if (!state.lastShown) return Promise.resolve();
        return api('/api/view/results').then(function (all) {
            if (!state.lastShown) return;
            var alive = {};
            (all || []).forEach(function (r) { alive[r.resultId] = true; });
            var left = state.lastShown.filter(function (w) { return alive[w.resultId]; });
            if (!left.length) { closeCongrats(); return; }
            if (left.length !== state.lastShown.length) {
                state.lastShown = left;
                showLastFull(left, 'last');
            }
            state.needRefresh = true;
        }).catch(function (e) { toast(e.message, true); });
    }

    // ------------------------------------------------------------------ Popup xác nhận vắng mặt (thay cho window.confirm)
    var cfm = { resolve: null, last: null };
    function confirmAbsent(person) {
        var box = $('#confirmModal'), info = $('#cfmPerson');
        info.innerHTML = '';
        info.appendChild(photoEl(person, 'cfm-photo'));
        var txt = el('div', 'cfm-who');
        txt.appendChild(el('div', 'cfm-code', person.code));
        txt.appendChild(el('div', 'cfm-name', person.name));
        if (person.department) txt.appendChild(el('div', 'cfm-sub', person.department));
        info.appendChild(txt);
        if (cfm.resolve) cfm.resolve(false);
        cfm.last = document.activeElement;
        box.hidden = false;
        setTimeout(function () { box.querySelector('[data-cfm="no"]').focus(); }, 30);
        return new Promise(function (resolve) { cfm.resolve = resolve; });
    }
    function closeConfirm(ok) {
        var box = $('#confirmModal');
        if (box.hidden) return;
        box.hidden = true;
        var r = cfm.resolve;
        cfm.resolve = null;
        if (cfm.last && cfm.last.focus) try { cfm.last.focus(); } catch (e) { /* bỏ qua */ }
        if (r) r(ok);
    }

    function markAbsent(r) {
        if (state.phase !== 'idle') return;
        confirmAbsent(r).then(function (ok) { if (ok) doMarkAbsent(r); });
    }

    function doMarkAbsent(r) {
        api('/api/results/' + r.resultId + '/absent', { method: 'POST' }).then(function () {
            toast(T('absentDone'));
            state.freshBatch = null;
            return refreshData(true);
        }).catch(function (e) { toast(e.message, true); refreshData(true); });
    }

    // ------------------------------------------------------------------ Pháo hoa nhỏ quanh ảnh giải (bố cục Hai khung)
    var ImageFx = {
        enabled: false,
        always: false,
        timer: 0,
        active: function () {
            if (!this.enabled || document.hidden || Honor.open) return false;
            var drawing = state.phase === 'spinning' || state.phase === 'stopping';
            return this.always ? state.phase !== 'congrats' : drawing;
        },
        sync: function () {
            var on = this.active();
            if (on && !this.timer) this.tick();
            else if (!on && this.timer) { clearTimeout(this.timer); this.timer = 0; }
        },
        tick: function () {
            var self = this;
            this.timer = 0;
            if (!this.active()) return;
            var box = document.querySelector('.split-image');
            if (box && !document.body.classList.contains('heaven-covered') && getComputedStyle(box).visibility === 'visible') {
                // Điểm nổ ngẫu nhiên quanh viền khung ảnh (lấn ra ngoài / vào trong một chút)
                var r = box.getBoundingClientRect(), side = Math.floor(Math.random() * 4), t = Math.random(), pad = 0.08;
                var x = side === 0 ? r.left + r.width * (pad * (Math.random() * 2 - 1))
                    : side === 1 ? r.right + r.width * (pad * (Math.random() * 2 - 1)) : r.left + r.width * t;
                var y = side === 2 ? r.top + r.height * (pad * (Math.random() * 2 - 1))
                    : side === 3 ? r.bottom + r.height * (pad * (Math.random() * 2 - 1)) : r.top + r.height * t;
                if (r.width > 0) StageFx.burstAt(x, y);
            }
            var drawing = state.phase === 'spinning' || state.phase === 'stopping';
            this.timer = setTimeout(function () { self.tick(); }, drawing ? 240 + Math.random() * 300 : 900 + Math.random() * 900);
        }
    };
    document.addEventListener('visibilitychange', function () { ImageFx.sync(); });

    // ------------------------------------------------------------------ Dải đèn nháy quanh khung ảnh giải (bố cục Hai khung)
    // Đặt bóng đèn nối tiếp nhau chạy vòng quanh viền (trên → phải → dưới → trái); CSS cho sáng lần lượt (nhóm k0/k1/k2) thành vòng chạy.
    var ImageLights = {
        on: false,
        box: null,
        wrap: null,
        ro: null,
        raf: 0,
        set: function (on) {
            this.on = on;
            var box = document.querySelector('.split-image');
            if (!on || !box) { if (this.wrap) this.wrap.remove(); this.wrap = null; if (this.ro) this.ro.disconnect(); return; }
            if (!this.wrap || this.box !== box) {
                if (this.wrap) this.wrap.remove();
                this.box = box;
                this.wrap = el('div', 'split-lights');
                this.wrap.setAttribute('aria-hidden', 'true');
                box.appendChild(this.wrap);
                var self = this;
                if (window.ResizeObserver) {
                    if (this.ro) this.ro.disconnect();
                    this.ro = new ResizeObserver(function () { cancelAnimationFrame(self.raf); self.raf = requestAnimationFrame(function () { self.build(); }); });
                    this.ro.observe(box);
                }
            }
            this.build();
        },
        build: function () {
            if (!this.on || !this.wrap) return;
            var w = this.box.clientWidth, h = this.box.clientHeight;
            if (w < 40 || h < 40) return;
            var size = Math.max(7, Math.min(14, Math.round(Math.min(w, h) / 32))), inset = size, gap = size * 2.3;
            var x0 = inset, y0 = inset, x1 = w - inset, y1 = h - inset, frag = document.createDocumentFragment(), n = 0;
            function side(ax, ay, bx, by) {
                var len = Math.hypot(bx - ax, by - ay), count = Math.max(1, Math.round(len / gap));
                for (var i = 0; i < count; i++) {
                    var b = document.createElement('i'), t = i / count;
                    b.className = 'k' + (n++ % 3);
                    b.style.left = (ax + (bx - ax) * t) + 'px';
                    b.style.top = (ay + (by - ay) * t) + 'px';
                    frag.appendChild(b);
                }
            }
            side(x0, y0, x1, y0);   // trên: trái → phải
            side(x1, y0, x1, y1);   // phải: trên → dưới
            side(x1, y1, x0, y1);   // dưới: phải → trái
            side(x0, y1, x0, y0);   // trái: dưới → trên
            this.wrap.style.setProperty('--bulb', size + 'px');
            this.wrap.innerHTML = '';
            this.wrap.appendChild(frag);
        }
    };

    // ------------------------------------------------------------------ Hiển thị
    function renderAll() {
        renderPrize();
        renderButton();
        renderResults();
        if (state.ev) sizeSlots();   // bảng kết quả đổi chiều cao → tính lại cỡ ô cho vừa màn hình
    }

    // Chi tiết tuỳ chọn của bố cục (Hai khung…): phần tử nào không có trong bố cục thì bỏ qua
    function renderLayoutExtras(p) {
        function set(id, text) { var e = document.getElementById(id); if (e) e.textContent = text || ''; }
        var vi = (LD.culture || '').indexOf('vi') === 0;   // chữ Trung ghi thêm sau chữ Việt (đang tiếng Trung thì không lặp)
        set('prizeKicker', p ? T('nowDrawing') + (vi ? '(奖品正在抽取中)' : '') + ' · ' + (state.idx + 1) + '/' + state.prizes.length : '');
        // Tiêu đề: tên giải (giải con thì tên nhóm) + tiếng Trung; dưới ảnh: phần thưởng / tên giải con + tiếng Trung
        set('prizeNameZh', p ? (p.groupName ? p.groupNameZh : p.nameZh) : null);
        set('prizeRewardZh', rewardZhOf(p));   // tiếng Trung của dòng dưới ảnh (vd. 电动摩托车), trống = ẩn
        var barTxt = document.getElementById('prizeBarTxt');
        if (barTxt) {
            barTxt.textContent = '';
            if (p) {
                // "8 / 10 suất": số đã trao to và sáng hơn phần còn lại
                var txt = T('prizeBarTxt', p.won, p.quantity), won = String(p.won), at = txt.indexOf(won);
                if (at < 0) barTxt.textContent = txt;
                else {
                    barTxt.appendChild(document.createTextNode(txt.slice(0, at)));
                    barTxt.appendChild(el('em', null, won));
                    barTxt.appendChild(document.createTextNode(txt.slice(at + won.length)));
                }
            }
        }
        // Giải con chỉ ghi tên nhóm ("Quay giải bảy(七等奖)") – tên giải con đã hiện ngay bên cạnh
        var head = p ? (p.groupName || p.name) : '', headZh = p ? (p.groupName ? p.groupNameZh : p.nameZh) : null;
        if (head && vi) head = head.charAt(0).toLowerCase() + head.slice(1);
        set('drawHead', p ? T('drawHead', head + (headZh ? '(' + headZh + ')' : '')) : '');   // "Quay giải đặc biệt(特别奖)"
        var bar = document.getElementById('prizeBar');
        if (bar) bar.style.width = (p && p.quantity ? Math.min(100, p.won / p.quantity * 100) : 0) + '%';
        // Tổng số suất, cùng hàng với dòng "Quay …": giải thường = số suất của giải;
        // giải nhóm (vd. Giải 7 → xe 1, xe 2) = cộng số suất của mọi giải con trong nhóm
        var totalQty = 0;
        if (p && p.groupId) state.prizes.forEach(function (x) { if (x.groupId === p.groupId) totalQty += x.quantity; });
        else if (p) totalQty = p.quantity;
        // Con số in to (thẻ <b>) giữa câu "Tổng số giải: 3 suất(总奖数)"
        var totalEl = document.getElementById('groupTotal');
        if (totalEl) {
            totalEl.textContent = '';
            if (p) {
                var tTxt = T('groupTotal', totalQty), tNum = String(totalQty), tAt = tTxt.indexOf(tNum);
                if (tAt < 0) totalEl.textContent = tTxt;
                else {
                    totalEl.appendChild(document.createTextNode(tTxt.slice(0, tAt)));
                    totalEl.appendChild(el('b', null, tNum));
                    totalEl.appendChild(document.createTextNode(tTxt.slice(tAt + tNum.length)));
                }
            }
        }
    }

    function renderPrize() {
        var p = cur(), idle = state.phase === 'idle';
        $('#prev').disabled = !idle || state.idx <= 0;
        $('#next').disabled = !idle || state.idx >= state.prizes.length - 1;
        var img = $('#prizeImg'), medal = $('#medal');
        if (!p) {
            $('#prizeName').textContent = T('noPrizes');
            $('#prizeName').removeAttribute('data-full');
            $('#prizeReward').textContent = '';
            renderLayoutExtras(null);
            img.hidden = true;
            medal.hidden = true;
            $('#progressTxt').textContent = '';
            $('#warn').style.visibility = 'hidden';
            return;
        }
        // Mọi giải cùng kiểu: tiêu đề = tên giải (giải con: tên nhóm, vd. "Giải tám"); tên giải con hiện dưới ảnh như phần thưởng
        var pn = $('#prizeName');
        pn.textContent = p.groupName || p.name;
        pn.setAttribute('data-full', fullName(p));
        $('#prizeReward').textContent = rewardOf(p);         // phần thưởng thật (vd. Xe máy Wave)
        renderLayoutExtras(p);
        // Có ảnh phần thưởng thì hiện ảnh, không thì hiện huy hiệu ghi số suất của giải
        if (p.imagePath) { img.src = p.imagePath; img.hidden = false; medal.hidden = true; }
        else { img.hidden = true; medal.hidden = false; $('#medalNum').textContent = p.quantity; }
        $('#progressTxt').textContent = T('progress', p.won, p.quantity);
        // Giữ chỗ cố định cho dòng cảnh báo (ẩn bằng visibility) để bố cục không nhảy khi nó hiện / ẩn
        var warn = $('#warn');
        warn.style.visibility = (p.remaining > 0 && p.eligible < p.nextTake) ? 'visible' : 'hidden';
        warn.textContent = T('notEnough', p.eligible);
    }

    // Con trỏ chuột theo theme. [điểm bấm x, y, đuôi file] – khớp ThemeOptions.Cursors (ThemeController.cs)
    var CURSORS = { gold: [3, 2], wand: [5, 5], blossom: [16, 16], lantern: [16, 1], coin: [16, 16], rose: [3, 2], scepter: [15, 15],
        dragon: [20, 20, 'png'] };
    var cursorToken = 0;
    function applyCursor(key, sizePct) {
        var root = document.documentElement.style, h = CURSORS[key || 'gold'], k = (sizePct || 100) / 100, token = ++cursorToken;
        // hiệu ứng động kèm con trỏ: đũa thần → tia pháo bông, quyền trượng → hào quang, rồng → rồng vờn ngọc (to theo cỡ con trỏ)
        if (window.CursorFx) CursorFx.setMode({ wand: 'wand', scepter: 'halo', dragon: 'dragon' }[key] || null, k);
        if (!h) {                                          // 'system': con trỏ mặc định của máy
            root.setProperty('--cur-default', 'default');
            root.setProperty('--cur-pointer', 'pointer');
            return;
        }
        var u = '/images/cursor/' + (key || 'gold'), ext = '.' + (h[2] || 'svg') + '?v=3';   // ?v= đổi khi sửa ảnh con trỏ → trình duyệt tải ảnh mới
        function set(a, b, f) {
            var hs = ' ' + Math.round(h[0] * f) + ' ' + Math.round(h[1] * f);
            root.setProperty('--cur-default', "url('" + a + "')" + hs + ', default');
            root.setProperty('--cur-pointer', "url('" + b + "')" + hs + ', pointer');
        }
        set(u + ext, u + '-hover' + ext, 1);               // cỡ gốc trước, phóng to xong thì thay
        if (Math.abs(k - 1) < 0.01) return;
        // Trình duyệt không phóng to ảnh con trỏ bằng CSS → vẽ lại ảnh ở cỡ mới ra PNG (data URL). Tối đa 128px (giới hạn của Chrome).
        function scaled(src, cb) {
            var im = new Image();
            im.onload = function () {
                var f = Math.min(k, 128 / Math.max(im.naturalWidth, im.naturalHeight)),
                    c = document.createElement('canvas'), g = c.getContext('2d');
                c.width = Math.round(im.naturalWidth * f); c.height = Math.round(im.naturalHeight * f);
                g.imageSmoothingQuality = 'high';
                g.drawImage(im, 0, 0, c.width, c.height);
                cb(c.toDataURL('image/png'), f);
            };
            im.src = src;
        }
        scaled(u + ext, function (a, f) {
            scaled(u + '-hover' + ext, function (b) { if (token === cursorToken) set(a, b, f); });
        });
    }

    function renderButton() {
        var b = $('#btnStart'), p = cur();
        document.body.classList.toggle('drawing', state.phase === 'spinning' || state.phase === 'stopping');
        ImageFx.sync();
        b.classList.remove('stop');
        if (!LD.canDraw) { b.hidden = true; return; }
        b.hidden = false;
        b.disabled = false;
        var a = T('start');
        var label = loc(state.ev && state.ev.theme.startButton && state.ev.theme.startButton.label) || T('start');
        switch (state.phase) {
            case 'spinning':
                if (p && p.drawType !== 2) { b.textContent = T('stop'); b.classList.add('stop'); }
                else { b.textContent = T('drawing'); b.disabled = true; }
                break;
            case 'stopping':
                b.textContent = T('drawing');
                b.disabled = true;
                break;
            case 'congrats':
                b.textContent = T('continue');
                break;
            default:
                if (!p) { b.textContent = label; b.disabled = true; }
                else if (p.remaining > 0) b.textContent = label;
                else if (state.prizes.some(function (x) { return x.remaining > 0; })) b.textContent = T('nextPrize');
                else { b.textContent = T('allDone'); b.disabled = true; }
        }
    }

    // Bảng "Danh sách trúng giải": mỗi giải 1 tab, STT theo thứ tự trúng (người trúng đầu tiên là 1)
    function renderResults() {
        var tabs = $('#resultTabs'), body = $('#resultsBody');
        if (!tabs || !body) return;          // màn chiếu không còn bảng danh sách trúng giải (xem Kết quả tổng / Kết quả vừa quay)
        tabs.innerHTML = '';
        state.prizes.forEach(function (p) {
            var t = el('button', 'tab' + (p.prizeId === state.viewPrizeId ? ' active' : ''), fullName(p));
            t.type = 'button';
            t.setAttribute('role', 'tab');
            t.appendChild(el('span', 'n', p.won + '/' + p.quantity));
            t.addEventListener('click', function () {
                if (state.phase !== 'idle') return;
                var curName = ($('#prizeName') && $('#prizeName').getAttribute('data-full') || '').trim();
                var curIdx = state.prizes.findIndex(function (x) { return fullName(x).trim() === curName; });
                var targetIdx = state.prizes.findIndex(function (x) { return x.prizeId === p.prizeId; });

                if (curIdx !== -1 && targetIdx !== -1 && curIdx !== targetIdx) {
                    var diff = targetIdx - curIdx;
                    var navBtn = diff > 0 ? $('#next') : $('#prev');
                    if (navBtn) {
                        for (var s = 0; s < Math.abs(diff); s++) {
                            navBtn.click();
                        }
                    }
                }
                state.viewPrizeId = p.prizeId;
                renderResults();
            });
            tabs.appendChild(t);
        });
        var active = tabs.querySelector('.tab.active');
        if (active) tabs.scrollLeft = Math.max(0, active.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2);

        var rows = state.results.filter(function (r) { return r.prizeId === state.viewPrizeId; }).reverse();
        var canAct = LD.canDraw && state.phase === 'idle';
        var cols = LD.canDraw ? 5 : 4;
        body.innerHTML = '';
        if (!rows.length) {
            var tr0 = el('tr', 'empty'), td0 = el('td', null, T('noResults'));
            td0.colSpan = cols;
            tr0.appendChild(td0);
            body.appendChild(tr0);
            return;
        }
        rows.forEach(function (r, i) {
            var tr = el('tr', r.batchId === state.freshBatch ? 'fresh' : '');
            tr.appendChild(el('td', 'stt', i + 1));
            tr.appendChild(el('td', 'code', r.code));
            tr.appendChild(el('td', null, r.name));
            tr.appendChild(el('td', null, r.department || ''));
            if (LD.canDraw) {
                var td = el('td');
                if (canAct) {
                    var btn = el('button', 'absent-btn', T('absent'));
                    btn.type = 'button';
                    btn.title = T('absentTitle');
                    btn.addEventListener('click', function () { markAbsent(r); });
                    td.appendChild(btn);
                }
                tr.appendChild(td);
            }
            body.appendChild(tr);
        });
        // Cuộn khung bảng (không cuộn cả trang) tới dòng người vừa trúng
        var wrap = body.closest('.table-wrap'), fresh = body.querySelector('tr.fresh');
        if (wrap && fresh) wrap.scrollTop = Math.max(0, fresh.offsetTop - 40);
    }

    // ------------------------------------------------------------------ Bảng thông tin giải thưởng (chỉ xem)
    function openPrizes() {
        var body = $('#prizeRows'), qty = 0, won = 0, count = 0, seen = {};
        body.innerHTML = '';
        // Giải nhóm (vd. Giải 7) hiện 1 dòng chính có số thứ tự + tổng số lượng / đã quay của các giải con;
        // các giải con thụt vào ngay dưới, không đánh số, theo thứ tự quay trong nhóm.
        state.prizes.slice().reverse().forEach(function (p) {
            if (!p.groupId) {
                count++;
                body.appendChild(prizeRow(p, count, false));
                qty += p.quantity;
                won += p.won;
                return;
            }
            if (seen[p.groupId]) return;
            seen[p.groupId] = true;
            var kids = state.prizes.filter(function (x) { return x.groupId === p.groupId; });
            var g = {
                name: p.groupName, nameZh: p.groupNameZh, reward: p.groupReward, imagePath: null,
                quantity: 0, won: 0, remaining: 0, drawPerTurn: null
            };
            kids.forEach(function (k) { g.quantity += k.quantity; g.won += k.won; g.remaining += k.remaining; });
            count++;
            body.appendChild(prizeRow(g, count, false));
            kids.forEach(function (k, j) {
                var r = prizeRow(k, null, true);
                if (j === kids.length - 1) r.className += ' dm-child-last';   // vạch nối dừng ở giải con cuối (hình └)
                body.appendChild(r);
            });
            qty += g.quantity;
            won += g.won;
        });
        if (!state.prizes.length) {
            var tr = el('tr'), td = el('td', 'dm-empty-cell', T('noPrizes'));
            td.colSpan = 6;
            tr.appendChild(td);
            body.appendChild(tr);
        }
        $('#prizeTotal').innerHTML = '';
        $('#prizeTotal').appendChild(boldText(T('prizeTotal', '\u0001' + qty + '\u0001', '\u0001' + count + '\u0001', '\u0001' + won + '\u0001')));
        $('#prizeModal').hidden = false;
    }

    /** Một dòng trong bảng thông tin giải. num = số thứ tự (null với giải con), child = giải con thụt vào. */
    function prizeRow(p, num, child) {
        var tr = el('tr', child ? 'dm-child' : (p.drawPerTurn == null ? 'dm-group-row' : null));
        if (p.prizeId && cur() && cur().prizeId === p.prizeId) tr.className += ' current';
        var n = el('td', 'c');
        if (num != null) n.appendChild(el('span', 'dm-num', String(num)));
        tr.appendChild(n);

        var name = el('td'), wrap = el('div', 'dm-prize');
        if (p.imagePath) {
            var img = document.createElement('img');
            img.src = p.imagePath;
            img.alt = '';
            wrap.appendChild(img);
        } else {
            wrap.appendChild(el('span', 'dm-medal', String(p.quantity)));
        }
        var txt = el('div', 'dm-prize-text');
        // Kèm tiếng Trung trong ngoặc: "Giải nhất (一等奖)" – người xem đang chọn tiếng Trung thì server trả null
        var nm = txt.appendChild(el('b', null, p.name));
        if (p.nameZh) nm.appendChild(el('span', 'dm-zh', ' (' + p.nameZh + ')'));
        if (p.reward) {                                                     // vd. "20 triệu tiền mặt"
            var rw = txt.appendChild(el('span', 'dm-reward', p.reward));
            if (p.rewardZh) rw.appendChild(el('span', 'dm-zh', ' (' + p.rewardZh + ')'));
        }
        wrap.appendChild(txt);
        name.appendChild(wrap);
        tr.appendChild(name);

        tr.appendChild(el('td', 'c dm-strong', String(p.quantity)));
        tr.appendChild(el('td', 'c', p.drawPerTurn == null ? '—' : String(p.drawPerTurn)));

        var prog = el('td'), bar = el('div', 'dm-progress');
        var fill = el('i');
        fill.style.width = (p.quantity ? Math.min(100, p.won * 100 / p.quantity) : 0) + '%';
        bar.appendChild(fill);
        prog.appendChild(el('span', 'dm-prog-txt', p.won + ' / ' + p.quantity));
        prog.appendChild(bar);
        tr.appendChild(prog);

        var rem = el('td', 'c');
        rem.appendChild(p.remaining > 0 ? el('span', 'dm-code', String(p.remaining)) : el('span', 'dm-tag done', T('doneTag')));
        tr.appendChild(rem);
        return tr;
    }

    /** Chuỗi có số được bao bởi \u0001 → in đậm phần số. */
    function boldText(str) {
        var frag = document.createDocumentFragment();
        str.split('\u0001').forEach(function (part, i) {
            frag.appendChild(i % 2 ? el('b', null, part) : document.createTextNode(part));
        });
        return frag;
    }

    // ------------------------------------------------------------------ "Kết quả tổng": bảng kết quả quay số
    function openSummary() {
        var sel = $('#sumPrize'), keep = sel.value;
        sel.innerHTML = '';
        var all = el('option');
        all.value = '';
        all.appendChild(el('span', 'dm-select-name', T('allPrizes')));
        sel.appendChild(all);
        state.prizes.forEach(function (p) {
            var o = el('option');
            o.value = String(p.prizeId);
            o.appendChild(el('span', 'dm-select-name', fullName(p)));
            o.appendChild(el('span', 'dm-select-count', ' ' + p.won + '/' + p.quantity));
            sel.appendChild(o);
        });
        sel.value = keep && state.prizes.some(function (p) { return String(p.prizeId) === keep; }) ? keep : '';
        renderSummary();
        $('#sumModal').hidden = false;
    }

    // Bỏ dấu tiếng Việt + chữ thường để tìm không dấu ("nguyen van a" khớp "Nguyễn Văn A")
    function fold(s) {
        return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
    }

    // Màu riêng của từng giải theo thứ tự giải (sáng, nổi trên nền đỏ sẫm; không dùng đỏ để khỏi lẫn với nền / "Vắng mặt")
    var PRIZE_COLORS = ['#ffd86b', '#67e8f9', '#86efac', '#c4b5fd', '#fdba74', '#f9a8d4', '#93c5fd', '#bef264', '#5eead4', '#e2e8f0', '#fde047', '#a5b4fc'];
    function prizeColor(prizeId) {
        var i = state.prizes.findIndex(function (p) { return p.prizeId === prizeId; });
        return PRIZE_COLORS[(i < 0 ? 0 : i) % PRIZE_COLORS.length];
    }

    function renderSummary() {
        var sel = $('#sumPrize'), q = fold(($('#sumSearch').value || '').trim()), pid = sel.value;
        sel.title = sel.selectedOptions.length ? sel.selectedOptions[0].textContent : '';
        var prizeCount = {};
        state.results.forEach(function (r) { prizeCount[r.prizeId] = 1; });
        $('#sumTotal').innerHTML = '';
        $('#sumTotal').appendChild(boldText(T('sumTotal', '\u0001' + state.results.length + '\u0001', '\u0001' + Object.keys(prizeCount).length + '\u0001')));

        var total = state.results.length, body = $('#sumRows'), shown = 0;
        body.innerHTML = '';
        state.results.forEach(function (r, i) {               // mới nhất trước, STT giảm dần như thứ tự quay
            if (pid && String(r.prizeId) !== pid) return;
            if (q && fold([r.code, r.name, r.department, r.prizeName].join(' ')).indexOf(q) < 0) return;
            shown++;
            var tr = el('tr');
            var n = el('td', 'c');
            n.appendChild(el('span', 'dm-num', String(total - i)));
            tr.appendChild(n);
            var who = el('td'), w = el('div', 'dm-person');
            w.appendChild(photoEl(r, 'dm-photo'));
            w.appendChild(el('b', null, r.name + (r.fullNameZh != null ? "(" + r.fullNameZh + ")" : "")));
            who.appendChild(w);
            tr.appendChild(who);
            tr.appendChild(el('td')).appendChild(el('span', 'dm-code', r.code));
            tr.appendChild(el('td', 'dm-dept', r.department + (r.departmentNameZhCn != null ? "(" + r.departmentNameZhCn + ")" : '') || ''));
            var tag = el('span', 'dm-tag prize', r.prizeName);   // chỉ tên tiếng Việt (vd. "Giải năm · Máy giặt") cho gọn cột
            tag.style.setProperty('--tag', prizeColor(r.prizeId));   // mỗi giải một màu cho dễ phân biệt
            tr.appendChild(el('td')).appendChild(tag);
            if (LD.canDraw) {
                var act = el('td', 'c');
                if (state.phase === 'idle') {
                    var ab = el('button', 'absent-btn', T('absent'));
                    ab.type = 'button';
                    ab.title = T('absentTitle');
                    ab.addEventListener('click', function () { markAbsent(r); });
                    act.appendChild(ab);
                }
                tr.appendChild(act);
            }
            body.appendChild(tr);
        });
        $('#sumEmpty').hidden = shown > 0;
    }

    // ------------------------------------------------------------------ "Kết quả vừa quay": màn chúc mừng toàn màn hình
    function openLast() {
        if (state.phase !== 'idle') return;
        api('/api/view/results/last').then(function (winners) {
            if (!winners || !winners.length) { toast(T('noLast')); return; }
            state.phase = 'congrats';
            state.lastShown = winners;
            showLastFull(winners, 'last');
            renderButton();
        }).catch(function (e) { toast(e.message, true); });
    }

    /**
     * mode 'draw': ngay sau lượt quay – [Xác nhận] giữ kết quả, [Bỏ qua] huỷ kết quả (người vắng mặt) để quay người khác.
     * mode 'last': mở lại từ nút "Kết quả vừa quay" – [Xem tất cả] [Đóng].
     */
    function appendPrizeRewardLines(box, className, name, zh) {
        var reward = el('span', className);
        reward.appendChild(el('span', 'prize-reward-line', name));
        if (zh && zh !== name) {
            var translation = el('span', 'prize-reward-line', zh);
            translation.lang = 'zh';
            reward.appendChild(translation);
        }
        box.appendChild(reward);
    }

    function fitPrizeRewardLines(box) {
        if (!box) return;
        var text = document.createRange();
        box.querySelectorAll('.prize-reward-line').forEach(function (line) {
            line.style.removeProperty('font-size');
            var available = line.getBoundingClientRect().width;
            text.selectNodeContents(line);
            var natural = text.getBoundingClientRect().width;
            if (available > 0 && natural > available) {
                var size = parseFloat(getComputedStyle(line).fontSize);
                line.style.fontSize = (size * (available - 1) / natural) + 'px';
            }
        });
    }

    // Màn chúc mừng: tên hạng giải ở trên, tên phần thưởng và bản dịch ở hai dòng riêng bên dưới.
    function cgPrizeEl(w) {
        var box = el('div', 'cgf-prize'), name = w.prizeName || '', zh = w.prizeNameZhCn;
        var p = state.prizes.filter(function (x) { return x.prizeId === w.prizeId; })[0];
        var cut = p && p.groupName && name.indexOf(p.groupName + ' · ') === 0 ? p.groupName.length : -1;
        if (cut < 0) {
            var line1 = name + (zh != null ? '(' + zh + ')' : '');
            if (!p || !p.reward) { box.textContent = line1; return box; }
            box.appendChild(el('span', 'cgf-prize-group', line1));
            appendPrizeRewardLines(box, 'cgf-prize-sub', p.reward, p.rewardZh);
            return box;
        }
        box.appendChild(el('span', 'cgf-prize-group', p.groupName + (p.groupNameZh ? '(' + p.groupNameZh + ')' : '')));
        appendPrizeRewardLines(box, 'cgf-prize-sub', name.slice(cut + 3), p.nameZh || zh);
        return box;
    }

    function showLastFull(winners, mode) {
        var box = $('#congrats'), wrap = el('div', 'cgf');
        var bgImg = $('.bg-img').style.backgroundImage;
        box.style.background = bgImg && bgImg !== 'none' ? bgImg + ' center / cover no-repeat, var(--bg)' : '';
        var hello = loc(state.ev.theme.congratsTitle) || T('congrats');
        if (winners.length === 1) {
            // 1 người trúng: đặt trong khung vàng kiểu khung tranh (hoạ tiết 4 góc, ánh kim chạy, băng "Chúc mừng")
            var w = winners[0], fr = el('div', 'cgf-frame');
            ['tl', 'tr', 'bl', 'br'].forEach(function (k) { fr.appendChild(el('span', 'cf-corner ' + k)); });
            fr.appendChild(el('span', 'cf-shine'));
            fr.appendChild(el('div', 'cgf-hello cf-ribbon', hello));
            if (w.photo) fr.appendChild(photoEl(w, 'cgf-photo'));
            fr.appendChild(el('div', 'cgf-code', w.code));
            fr.appendChild(el('div', 'cgf-name', w.name + (w.fullNameZh != null ? "(" + w.fullNameZh + ")" : "")));
            if (w.department) fr.appendChild(el('div', 'cgf-pos', w.department + (w.departmentNameZhCn != null ? "(" + w.departmentNameZhCn +")" : "")));
            fr.appendChild(el('div', 'cgf-won', T('wonLabel')));
            fr.appendChild(cgPrizeEl(w));
            wrap.appendChild(fr);
        } else {
            // Nhiều người: "Chúc mừng / Đã trúng / tên giải" đặt sát đầu màn hình, chữ to; lưới thẻ nằm giữa phần còn lại
            wrap.className = 'cgf multi' + (winners.length > 8 ? ' dense' : '');
            var head = el('div', 'cgf-head');
            head.appendChild(el('div', 'cgf-hello', hello));
            head.appendChild(el('div', 'cgf-won', T('wonLabel')));
            head.appendChild(cgPrizeEl(winners[0]));
            wrap.appendChild(head);
            var grid = el('div', 'cgf-grid' + (winners.length > 8 ? ' dense' : '')), anyPhoto = winners.some(function (x) { return !!x.photo; });
            winners.forEach(function (x, i) {
                var c = el('div', 'cgf-card');
                c.style.animationDelay = Math.min(i * 70, 2000) + 'ms';
                c.style.setProperty('--len', String(Math.max(4, String(x.code || '').length)));   // co chữ mã theo độ dài
                if (anyPhoto) c.appendChild(photoEl(x, 'cgf-mini-photo'));
                c.appendChild(el('div', 'cgf-code', x.code));
                c.appendChild(el('div', 'cgf-name', x.name + (x.fullNameZh != null ? "(" + x.fullNameZh + ")" : "")));
                if (x.department) c.appendChild(el('div', 'cgf-pos', x.department + (x.departmentNameZhCn != null ? "(" + x.departmentNameZhCn + ")" : "")));
                grid.appendChild(c);
            });
            wrap.appendChild(grid);
        }
        var actions = el('div', 'cgf-actions');
        function action(label, cls, fn) {
            var b = el('button', 'cgf-btn ' + cls, label);
            b.type = 'button';
            b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
            actions.appendChild(b);
        }
        if (mode === 'draw') {
            action(T('confirm'), 'gold', closeCongrats);
            // Bỏ qua chỉ cho MC/Admin và chỉ khi lượt này có 1 người (nhiều người thì huỷ từng người ở bảng kết quả)
            if (LD.canDraw && winners.length === 1) action(T('skip'), 'ghost', function () { skipWinner(winners[0]); });
        } else {
            // "Kết quả vừa quay": chỉ xem lại – không có nút Vắng mặt (đánh dấu vắng mặt ở bảng "Danh sách trúng giải")
            action(T('viewAll'), 'ghost', function () { closeCongrats(); openSummary(); });
            action(T('close'), 'gold', closeCongrats);
        }
        box.innerHTML = '';
        box.className = 'congrats full' + (winners.length > 1 ? ' multi' : '');
        box.classList.toggle('last-results', mode === 'last');
        box.appendChild(wrap);
        box.appendChild(actions);
        box.hidden = false;
        fitPrizeRewardLines(box);
    }

    var toastTimer = 0;
    function toast(msg, isErr) {
        var t = $('#toast');
        t.textContent = msg;
        t.className = 'toast' + (isErr ? ' err' : '');
        t.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.hidden = true; }, isErr ? 6000 : 3500);
    }

    // ------------------------------------------------------------------ Âm thanh
    var GATE_TRACK = '/mp3/NhacBackGround.m4a';
    var BG_RESUME_MS = 6000, BG_FADE_MS = 4000;   // nhạc nền phát lại sau 6 giây, to dần từ nhỏ lên trong 4 giây
    var Sound = {
        fade: 1,             // hệ số âm lượng nhạc nền khi đang to dần (0 → 1)
        fadeRaf: 0,
        cfg: null,
        muted: store.get('ld-muted') === '1',
        unlocked: false,
        ducked: false,
        bg: new Audio(),
        gateLevel: 0,
        current: null,
        pi: 0,
        loops: {},
        configure: function (cfg) {
            this.cfg = cfg || { mode: 'none', volume: 70, playlist: [], prizeTracks: {}, effects: {} };
            // Tải trước các hiệu ứng (file ngắn) để lần phát đầu không bị trễ
            this.preloaded = [];
            for (var k in this.cfg.effects) {
                var pa = new Audio();
                pa.preload = 'auto';
                pa.src = this.cfg.effects[k];
                this.preloaded.push(pa);
            }
            this.pi = 0;
            this.current = undefined;
            this.update();
            this.renderButton();
        },
        base: function () { return this.muted || !this.cfg ? 0 : Math.max(0, Math.min(1, this.cfg.volume / 100)); },
        isGateTrack: function () { return !!screensaver && this.current === GATE_TRACK; },
        canPlayBg: function () {
            return this.current && !this.muted && !this.hold && (!this.isGateTrack() || this.gateLevel > 0);
        },
        setGateLevel: function (level) {
            var starting = !this.gateLevel && level > 0;
            this.gateLevel = level;
            if (!this.isGateTrack()) return;
            if (!level) {
                this.bg.pause();
                this.bg.currentTime = 0;
            } else if (starting) this.play();
            else this.applyVolume();
        },
        applyVolume: function () {
            var v = this.base();
            var level = this.isGateTrack() ? this.gateLevel : this.fade;
            this.bg.volume = v * (this.ducked && this.cfg && this.cfg.duckOnSpin ? 0.25 : 1) * level;
            for (var k in this.loops) this.loops[k].volume = v;
        },
        pickSrc: function () {
            var c = this.cfg, p = cur();
            if (!c || c.mode === 'none') return null;
            // Nhạc nền chung của sự kiện: dùng khi giải chưa có nhạc riêng / danh sách phát trống
            var main = c.main || null;
            // Máy chủ đang chạy có thể vẫn trả về đường dẫn mặc định cũ trước khi khởi động lại.
            if (main === '/mp3/nhacnen.mp3') main = GATE_TRACK;
            if (c.mode === 'perPrize') { this.bg.loop = true; return (p && (c.prizeTracks[String(p.prizeId)] || (p.groupId && c.prizeTracks[String(p.groupId)]))) || main; }   // giải con chưa chọn nhạc → nhạc của nhóm
            if (!c.playlist.length) { this.bg.loop = true; return main; }
            this.bg.loop = c.playlist.length === 1;
            return c.playlist[this.pi % c.playlist.length];
        },
        update: function () {
            var src = this.pickSrc();
            if (src !== this.current) {
                this.current = src;
                if (src) {
                    this.bg.preload = 'auto';
                    this.bg.src = src;
                    this.play();
                }
                else { this.bg.pause(); this.bg.removeAttribute('src'); }
            }
            $('#soundHint').hidden = !(src && !this.unlocked && !this.muted);
        },
        // Tạm dừng nhạc nền khi quay; quay xong hẹn giờ phát tiếp (đúng chỗ đang dừng). Quay tiếp trước khi hết giờ → huỷ hẹn.
        hold: false,
        resumeTimer: 0,
        holdBg: function () {
            clearTimeout(this.resumeTimer);
            this.hold = true;
            cancelAnimationFrame(this.fadeRaf);
            this.fade = 1;
            if (!this.bg.paused) this.bg.pause();
        },
        resumeBgLater: function (ms) {
            var self = this;
            clearTimeout(this.resumeTimer);
            this.resumeTimer = setTimeout(function () {
                self.hold = false;
                if (self.canPlayBg() && self.unlocked) { self.fade = 0.05; self.play(); self.fadeIn(BG_FADE_MS); }
            }, ms);
        },
        /** Nhạc nền to dần từ rất nhỏ lên âm lượng cài đặt trong ms (dùng khi phát lại sau lượt quay) */
        fadeIn: function (ms) {
            var self = this, t0 = performance.now();
            cancelAnimationFrame(this.fadeRaf);
            (function step(now) {
                var k = Math.min(1, ((now || performance.now()) - t0) / ms);
                self.fade = 0.05 + 0.95 * k * k;          // đầu nhỏ, lên dần, cuối nhanh hơn – tai nghe đều hơn
                self.applyVolume();
                if (k < 1) self.fadeRaf = requestAnimationFrame(step);
            })();
        },
        play: function () {
            if (!this.canPlayBg()) return;
            var self = this;
            this.applyVolume();
            var pr = this.bg.play();
            if (pr && pr.then) pr.then(function () {
                self.unlocked = true;
                $('#soundHint').hidden = true;
            }, function (error) {
                if (error.name === 'NotAllowedError' && !self.muted) $('#soundHint').hidden = false;
            });
        },
        next: function () {
            var c = this.cfg;
            if (!c || c.mode !== 'single' || c.playlist.length < 2) return;
            if (c.playlistEnd === 'shuffle') {
                var n;
                do { n = (Math.random() * c.playlist.length) | 0; } while (n === this.pi % c.playlist.length);
                this.pi = n;
            } else this.pi++;
            this.update();
        },
        unlock: function () {
            if (this.unlocked) return;
            this.unlocked = true;
            if (this.current && !this.muted) this.play();
            $('#soundHint').hidden = true;
        },
        last: {},
        sfx: function (name, vol) {
            var src = this.cfg && this.cfg.effects[name];
            if (!src || this.muted || !this.unlocked) return;
            var a = new Audio(src);
            a.volume = this.base() * (vol || 1);
            this.last[name] = a;   // giữ lại để dừng được (vd. tiếng reo hò khi đóng màn chúc mừng)
            var pr = a.play();
            if (pr && pr.catch) pr.catch(function () { });
        },
        /** Dừng hiệu ứng đang phát, giảm dần âm lượng cho êm. */
        stopSfx: function (name) {
            var a = this.last[name];
            delete this.last[name];
            if (!a || a.paused) return;
            var t = setInterval(function () {
                if (a.volume <= 0.06) { clearInterval(t); a.pause(); return; }
                a.volume = Math.max(0, a.volume - 0.06);
            }, 30);
        },
        loop: function (name, on) {
            var a = this.loops[name];
            if (!on) { if (a) { a.pause(); delete this.loops[name]; } return; }
            var src = this.cfg && this.cfg.effects[name];
            if (!src || this.muted || !this.unlocked || a) return;
            a = new Audio(src);
            a.loop = true;
            a.volume = this.base();
            this.loops[name] = a;
            var pr = a.play();
            if (pr && pr.catch) pr.catch(function () { });
        },
        duck: function (on) { this.ducked = on; this.applyVolume(); },
        toggle: function () {
            this.muted = !this.muted;
            store.set('ld-muted', this.muted ? '1' : '0');
            if (this.muted) {
                this.bg.pause();
                for (var k in this.loops) this.loops[k].pause();
                for (var n in this.last) this.last[n].pause();
                this.loops = {};
                this.last = {};
            }
            else { this.unlock(); if (this.current) this.play(); }
            this.applyVolume();
            this.renderButton();
            this.update();
        },
        renderButton: function () {
            var b = $('#btnSound');
            b.title = this.muted ? T('soundOn') : T('soundOff');
            $('#icoSoundOn').style.display = this.muted ? 'none' : '';
            $('#icoSoundOff').style.display = this.muted ? '' : 'none';
        }
    };
    Sound.bg.addEventListener('ended', function () { Sound.next(); });

    // ------------------------------------------------------------------ Vinh danh cuối chương trình
    // Mở bằng tay lúc nào cũng được (nút Vinh danh / phím V): hiện những người đã trúng tới lúc đó.
    // Tự mở 5 giây sau khi giải cuối cùng quay đủ người (và MC đã đóng màn chúc mừng lượt cuối).
    // Danh sách người trúng theo thứ tự giải chạy dần lên như "credits" phim; hết thì dừng ở lời chúc 10 giây
    // rồi tự đóng. Chỉ dịch chuyển 1 lớp bằng transform (GPU) nên máy yếu vẫn mượt. Phím V: mở / đóng bằng tay.
    var HONOR_DELAY_MS = 5000, HONOR_END_MS = 10000;
    var HONOR_PRIZE_MS = 12000, HONOR_MAX_SPEED = 0.2;   // vinh danh: 12 giây / giải; tối đa 0,2 khung nhìn / giây (giải đông người)

    function allPrizesDone() {
        return state.prizes.length > 0 && state.prizes.every(function (p) { return p.remaining <= 0; });
    }

    /**
     * Gọi sau mỗi lần tải dữ liệu. Chỉ hẹn mở vinh danh khi vừa CHUYỂN từ "còn giải" sang "xong hết" trong lúc
     * đang chiếu (tải lại trang khi đã xong hết thì không tự mở). Huỷ hẹn nếu lại có giải còn suất (vd. vắng mặt).
     */
    function trackAllDone() {
        var done = allPrizesDone();
        if (done && state.allDone === false) state.honorPending = true;
        if (!done) { state.honorPending = false; clearTimeout(state.honorTimer); }
        state.allDone = done;
        autoHonor();
    }

    function autoHonor() {
        if (!state.honorPending || state.phase !== 'idle' || Honor.open) return;
        clearTimeout(state.honorTimer);
        state.honorTimer = setTimeout(function () {
            if (!state.honorPending || state.phase !== 'idle' || !allPrizesDone()) return;
            state.honorPending = false;
            Honor.show();
        }, HONOR_DELAY_MS);
    }

    var Honor = {
        open: false,
        paused: false,
        speed: 1,            // hệ số tốc độ (↑ ↓)
        y: 0,                // đã cuộn bao nhiêu px trong giải đang chiếu
        slides: [],          // các giải (+ lời chúc cuối), mỗi lần chiếu 1 cái
        i: -1,               // đang chiếu slide nào
        phase: 'show',       // show → (scroll → tail) → out → slide sau
        el: 0,               // ms đã ở pha hiện tại (nhân tốc độ, không tính lúc tạm dừng)
        overflow: 0,         // phần giải cao hơn màn hình (px) phải cuộn
        outTimer: 0,
        raf: 0,
        last: 0,
        show: function () {
            if (this.open || state.phase !== 'idle' || !state.ev) return;   // mở được cả khi chưa quay xong hết giải
            var self = this;
            state.honorPending = false;          // mở bằng tay (phím V) thì không tự mở lại nữa
            clearTimeout(state.honorTimer);
            refreshData(false).then(function () {
                state.honorPending = false;
                clearTimeout(state.honorTimer);
                if (self.open || state.phase !== 'idle') return;
                // Chưa ai trúng: chỉ báo một dòng như "Kết quả vừa quay", không mở màn vinh danh trống
                if (!state.results || !state.results.length) { toast(T('honorEmpty')); return; }
                $$('.modal').forEach(function (m) { m.hidden = true; });
                self.render();
                self.start();
            });
        },
        render: function () {
            var track = $('#honorTrack'), total = 0, by = {};
            track.innerHTML = '';
            $('#honorTitle').textContent = state.ev.name;
            var evZh = state.ev.nameZh && state.ev.nameZh !== state.ev.name ? state.ev.nameZh : '';
            $('#honorTitleZh').textContent = evZh;
            $('#honorTitleZh').hidden = !evZh;
            state.results.forEach(function (r) { (by[r.prizeId] = by[r.prizeId] || []).push(r); });
            state.prizes.forEach(function (p) {
                var list = by[p.prizeId];
                if (!list || !list.length) return;
                list.sort(function (a, b) { return a.resultId - b.resultId; });   // theo thứ tự đã quay
                total += list.length;
                var sec = el('section', 'honor-prize' + (list.length <= 3 ? ' few' : ''));
                var head = el('div', 'hp-head');
                if (p.imagePath) {
                    var im = document.createElement('img');
                    im.className = 'hp-img';
                    im.src = p.imagePath;
                    im.alt = '';
                    head.appendChild(im);
                }
                var txt = el('div', 'hp-text');
                // Giống màn chúc mừng: tên hạng giải ở trên, phần thưởng và bản dịch ở hai dòng riêng bên dưới.
                var zhOf = function (s, zh) { return s + (zh && zh !== s ? '(' + zh + ')' : ''); };
                var top = p.groupName ? zhOf(p.groupName, p.groupNameZh) : p.reward ? zhOf(p.name, p.nameZh) : null;
                if (top) {
                    var h = el('h3', 'hp-name gold-text two');
                    h.appendChild(el('span', 'hp-name-top', top));
                    appendPrizeRewardLines(h, 'hp-name-big', p.groupName ? p.name : p.reward, p.groupName ? p.nameZh : p.rewardZh);
                    txt.appendChild(h);
                } else {
                    txt.appendChild(el('h3', 'hp-name gold-text', fullName(p)));
                    var pZh = fullNameZh(p);
                    if (pZh && pZh !== fullName(p)) txt.appendChild(el('div', 'hp-name-zh', pZh));   // tên giải tiếng Trung, dòng dưới
                }
                txt.appendChild(el('div', 'hp-count', T('honorCount', list.length)));
                head.appendChild(txt);
                sec.appendChild(head);
                var grid = el('div', 'hp-grid');
                list.forEach(function (w, ci) {
                    var card = el('div', 'hp-card');
                    card.style.setProperty('--i', Math.min(ci, 30));   // thẻ hiện lần lượt khi vào giải (vinh danh từng giải)
                    var ph = photoEl(w, 'hp-photo'), img = ph.querySelector('img');
                    if (img) img.loading = 'lazy';
                    card.appendChild(ph);
                    var info = el('div', 'hp-info');
                    info.appendChild(el('div', 'hp-person', w.name + (w.fullNameZh != null && w.fullNameZh !== w.name ? '(' + w.fullNameZh + ')' : '')));
                    var meta = w.department || '';
                    if (meta) info.appendChild(el('div', 'hp-meta', meta));
                    info.appendChild(el('div', 'hp-code', w.code));
                    card.appendChild(info);
                    grid.appendChild(card);
                });
                sec.appendChild(grid);
                track.appendChild(sec);
            });
            var end = el('div', 'honor-end');
            end.appendChild(el('div', 'he-big gold-text', total ? T('honorThanks') : T('honorEmpty')));
            if (total && T('honorThanksZh')) end.appendChild(el('div', 'honor-zh he-zh', T('honorThanksZh')));
            track.appendChild(end);
        },
        /**
         * Vinh danh TỪNG GIẢI, chữ chạy từ dưới lên như cuối phim: mỗi lần chỉ 1 giải – vào từ mép dưới màn hình,
         * chạy lên rồi ra hẳn mép trên (HONOR_PRIZE_MS = 12 giây / giải) xong mới tới giải sau. Giải quá đông (cao gấp
         * nhiều lần màn hình) thì chạy chậm lại, không nhanh quá HONOR_MAX_SPEED khung nhìn / giây, để kịp đọc tên.
         * Hết giải → lời chúc cuối chạy lên, dừng giữa màn hình HONOR_END_MS rồi tự đóng.
         * Tạm dừng: Space / bấm màn hình; ↑↓: tốc độ; ←/→ (PageUp/PageDown): giải trước / sau; lăn chuột: cuộn.
         */
        start: function () {
            this.open = true;
            this.paused = false;
            this.slides = $$('#honorTrack > .honor-prize, #honorTrack > .honor-end');
            this.i = -1;
            $('#honor').hidden = false;
            StageFx.setAmbient('none');             // nền bị che hết → tắt hiệu ứng nền cho nhẹ máy
            Sound.duck(false);
            Sound.sfx('congrats');
            this.goTo(0);
            this.last = performance.now();
            this.raf = requestAnimationFrame(this.frame);
        },
        close: function () {
            if (!this.open) return;
            this.open = false;
            cancelAnimationFrame(this.raf);
            $('#honor').hidden = true;
            $('#honorTrack').innerHTML = '';
            StageFx.setAmbient(state.ev.theme.stageEffect);
            ImageFx.sync();                        // màn vinh danh đóng → pháo quanh ảnh chạy lại (nếu bật)
            Sound.stopSfx('congrats');
            if (state.needReload) { state.needReload = false; loadAll(); }
        },
        /**
         * Đo lại khung nhìn và giải đang chiếu. stopY = vị trí kết thúc: giải thường → đã ra hẳn mép trên (= chiều cao giải);
         * lời chúc cuối → nằm giữa màn hình.
         */
        fit: function () {
            this.viewH = $('#honorView').clientHeight;
            var cur = this.slides && this.slides[this.i];
            fitPrizeRewardLines(cur);
            this.slideH = cur ? cur.offsetHeight : 0;
            this.isEnd = !!(cur && cur.classList.contains('honor-end'));
            this.stopY = this.isEnd ? (this.slideH - this.viewH) / 2 : this.slideH;
            this.apply();
        },
        apply: function () { $('#honorTrack').style.transform = 'translate3d(0,' + (-(this.y || 0)).toFixed(1) + 'px,0)'; },
        /** Bắt đầu chiếu slide i: đặt ngay dưới mép dưới khung nhìn rồi chạy lên */
        goTo: function (i) {
            var h = this;
            h.slides.forEach(function (s, k) { s.classList.toggle('is-active', k === i); });
            h.i = i;
            h.phase = 'roll';
            h.el = 0;
            h.y = 0;
            h.fit();
            h.y = -h.viewH;
            // px / ms: chạy hết (khung nhìn + chiều cao giải) trong 12 giây, nhưng không nhanh quá HONOR_MAX_SPEED
            h.rate = Math.min((h.viewH + h.stopY) / HONOR_PRIZE_MS, h.viewH * HONOR_MAX_SPEED / 1000);
            h.apply();
            // Mỗi giải mới: pháo giấy chúc mừng
            if (!h.isEnd) StageFx.burst(state.ev.theme.congratsEffect || 'confetti');
        },
        /** Sang slide i (giải trước / sau); vượt cuối → đóng */
        change: function (i) {
            if (i >= this.slides.length) { this.close(); return; }
            if (i < 0 || i === this.i) return;
            this.goTo(i);
        },
        frame: function (now) {
            var h = Honor, dt = Math.min(100, now - h.last);
            h.last = now;
            if (!h.open) return;
            if (!h.paused) {
                var step = dt * h.speed;
                if (h.phase === 'roll') {
                    h.y += h.rate * step;
                    if (h.y >= h.stopY) {
                        h.y = h.stopY;
                        if (h.isEnd) { h.phase = 'hold'; h.el = 0; }
                        else h.change(h.i + 1);              // giải đã ra hết mép trên → giải sau vào từ mép dưới
                    }
                    h.apply();
                } else if (h.phase === 'hold') {
                    h.el += step;
                    if (h.el >= HONOR_END_MS) { h.close(); return; }
                }
            }
            h.raf = requestAnimationFrame(h.frame);
        },
        /** Lăn chuột: kéo chữ lên / xuống; kéo quá mép trên thì sang giải sau */
        scrollBy: function (dy) {
            var y = Math.max(-this.viewH, this.y + dy);
            if (y >= this.stopY && !this.isEnd) { this.change(this.i + 1); return; }
            this.y = Math.min(y, this.stopY);
            this.apply();
        },
        key: function (e) {
            var k = e.key;
            if (k === 'Escape' || k === 'v' || k === 'V') this.close();
            else if (isStartKey(e)) { if (!e.repeat) this.paused = !this.paused; }
            else if (k === 'ArrowUp') this.speed = Math.min(4, this.speed * 1.25);
            else if (k === 'ArrowDown') this.speed = Math.max(0.25, this.speed / 1.25);
            else if (k === 'ArrowRight' || k === 'PageDown') this.change(this.i + 1);
            else if (k === 'ArrowLeft' || k === 'PageUp') this.change(this.i - 1);
            else if (k === 'f' || k === 'F') { toggleFullscreen(); return; }
            else if (k === 'm' || k === 'M') { Sound.toggle(); return; }
            else return;
            e.preventDefault();
        }
    };

    // ------------------------------------------------------------------ Người tham dự
    var people = { page: 1, q: '', timer: 0, size: 50, req: 0 };
    function openPeople() {
        $('#peopleModal').hidden = false;
        $('#peopleSearch').value = people.q;
        loadPeople(1);
        setTimeout(function () { $('#peopleSearch').focus(); }, 50);
    }
    function loadPeople(page) {
        people.page = page;
        var req = ++people.req;
        api('/api/view/participants?page=' + page + '&q=' + encodeURIComponent(people.q)).then(function (d) {
            if (req !== people.req) return;                    // bỏ kết quả của lần gõ tìm cũ
            var body = $('#peopleRows'), base = (d.page - 1) * people.size;
            body.innerHTML = '';
            d.items.forEach(function (p, i) {
                var tr = el('tr');
                var n = el('td', 'c');
                n.appendChild(el('span', 'dm-num', String(base + i + 1)));
                tr.appendChild(n);
                var who = el('td'), w = el('div', 'dm-person');
                w.appendChild(photoEl(p, 'dm-photo'));
                w.appendChild(el('b', null, p.name + (p.fullNameZh != null ? "(" + p.fullNameZh + ")" : "")));
                who.appendChild(w);
                tr.appendChild(who);
                tr.appendChild(el('td')).appendChild(el('span', 'dm-code', p.code));
                tr.appendChild(el('td', 'dm-muted', p.department || ''));
                var label = p.status === 'won' ? (p.prize || T('statusWon')) : p.status === 'absent' ? T('statusAbsent') : T('statusWaiting');
                tr.appendChild(el('td')).appendChild(el('span', 'dm-tag ' + p.status, label));
                body.appendChild(tr);
            });
            $('#peopleEmpty').hidden = d.items.length > 0;
            $('#peopleTotal').innerHTML = '';
            $('#peopleTotal').appendChild(boldText(T('peopleTotal', '\u0001' + d.total + '\u0001', '\u0001' + d.page + '\u0001', '\u0001' + Math.max(1, d.totalPages) + '\u0001')));
            renderPager($('#peoplePager'), d.page, Math.max(1, d.totalPages), loadPeople);
            var wrap = body.closest('.dm-body');
            if (wrap) wrap.scrollTop = 0;
        }).catch(function (e) { toast(e.message, true); });
    }

    /** Phân trang: ‹ 1 … 4 5 6 … 20 › */
    function renderPager(box, page, total, go) {
        box.innerHTML = '';
        if (total <= 1) return;
        function btn(label, target, cls, title) {
            var b = el('button', 'dm-page' + (cls ? ' ' + cls : ''), label);
            b.type = 'button';
            if (title) b.title = title;
            if (target == null) b.disabled = true;
            else b.addEventListener('click', function () { go(target); });
            box.appendChild(b);
        }
        btn('‹', page > 1 ? page - 1 : null, 'nav', T('prevPage'));
        var pages = [1], from = Math.max(2, page - 2), to = Math.min(total - 1, page + 2);
        if (from > 2) pages.push('…');
        for (var i = from; i <= to; i++) pages.push(i);
        if (to < total - 1) pages.push('…');
        if (total > 1) pages.push(total);
        pages.forEach(function (x) {
            if (x === '…') box.appendChild(el('span', 'dm-gap', '…'));
            else btn(String(x), x === page ? null : x, x === page ? 'active' : '');
        });
        btn('›', page < total ? page + 1 : null, 'nav', T('nextPage'));
    }

    // ------------------------------------------------------------------ Toàn màn hình & ẩn chuột
    function toggleFullscreen() {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    }
    var idleTimer = 0;
    var btnIdleTimer = 0;
    var screensaver;
    function mainStageIdle() {
        return state.ev && state.allDone !== null && state.phase === 'idle'
            && !state.lastShown && !state.honorPending && !Honor.open && !stageRequests
            && !state.needReload && !cfm.resolve && !document.hidden
            && !$('.modal:not([hidden]), .cfm:not([hidden]), #congrats:not([hidden]), #honor:not([hidden]), #toast:not([hidden]), details[open], [aria-expanded="true"]');
    }
    function poke() {
        document.body.classList.remove('idle', 'btn-idle');
        clearTimeout(idleTimer);
        if (document.fullscreenElement) idleTimer = setTimeout(function () { document.body.classList.add('idle'); }, 2800);
        // Đếm 10 giây không di chuột để áp dụng trạng thái chờ cho bố cục hiện tại.
        clearTimeout(btnIdleTimer);
        if (state.ev && state.ev.theme.dimOnIdle) btnIdleTimer = setTimeout(function () {
            if (!screensaver || !screensaver.handlesIdle) document.body.classList.add('btn-idle');
        }, 10000);
    }

    // ------------------------------------------------------------------ Realtime (SignalR)
    function connectHub() {
        if (!window.signalR) return;
        // Thử kết nối lại mãi (mặc định SignalR bỏ cuộc sau ~4 lần), giãn dần tới 10 giây
        var conn = new signalR.HubConnectionBuilder().withUrl('/hubs/draw')
            .withAutomaticReconnect({ nextRetryDelayInMilliseconds: function (ctx) { return Math.min(10000, 1000 * (ctx.previousRetryCount + 1)); } })
            .build();
        conn.on('ResultChanged', function (eventId) {
            if (!state.ev || eventId !== state.ev.eventId) return;
            if (state.lastShown) { syncLast(); return; }   // đang mở "Kết quả vừa quay": bỏ người vừa bị huỷ ở màn khác
            if (state.phase === 'idle') refreshData(false); else state.needRefresh = true;
        });
        conn.on('ConfigChanged', function (eventId) {
            if (!state.ev || eventId !== state.ev.eventId) return;
            if (state.phase === 'idle' && !Honor.open) loadAll(); else state.needReload = true;
        });
        conn.on('ActiveEventChanged', function () { if (state.phase === 'idle') location.reload(); else state.needReload = true; });
        conn.onreconnecting(function () { Conn.check(); });
        conn.onreconnected(function () { if (state.phase === 'idle') loadAll(); else state.needReload = true; });
        var start = function () { conn.start().catch(function () { setTimeout(start, 5000); }); };
        conn.onclose(function () { setTimeout(start, 5000); });   // phòng khi vẫn bị đóng hẳn
        start();
    }

    // ------------------------------------------------------------------ Khởi động
    function bind() {
        if (window.HeavenlyGate && window.HeavenlyGate.install && !LD.layoutPreview && !/[?&]keys=1\b/.test(location.search)) {
            // Màn chờ là lớp trang trí. Lỗi canvas không được ngăn gắn các nút quay.
            try { screensaver = window.HeavenlyGate.install(mainStageIdle, poke, Sound.setGateLevel.bind(Sound)); }
            catch (error) { console.error('Heavenly Gate', error); }
        }
        $('#btnStart').addEventListener('click', onStart);
        $('#prev').addEventListener('click', function () { selectPrize(state.idx - 1); });
        $('#next').addEventListener('click', function () { selectPrize(state.idx + 1); });
        $('#congrats').addEventListener('click', function () { if (state.phase === 'congrats') closeCongrats(); });
        $('#btnSound').addEventListener('click', function () { Sound.toggle(); });
        $('#btnFull').addEventListener('click', toggleFullscreen);
        $('#btnPeople').addEventListener('click', openPeople);
        $('#btnSummary').addEventListener('click', openSummary);
        $('#btnPrizes').addEventListener('click', openPrizes);
        $('#sumSearch').addEventListener('input', renderSummary);
        $('#sumPrize').addEventListener('change', renderSummary);
        $('#btnLast').addEventListener('click', openLast);
        $('#btnHonor').addEventListener('click', function () { Honor.show(); });
        $('#honorClose').addEventListener('click', function () { Honor.close(); });
        $('#honorView').addEventListener('click', function () { Honor.paused = !Honor.paused; });
        $('#honorView').addEventListener('wheel', function (e) { e.preventDefault(); Honor.scrollBy(e.deltaY); }, { passive: false });
        $$('.modal').forEach(function (m) {
            m.addEventListener('click', function (e) {
                if (e.target === m || (e.target.closest && e.target.closest('[data-close]'))) m.hidden = true;
            });
        });
        $('#peopleSearch').addEventListener('input', function (e) {
            clearTimeout(people.timer);
            people.timer = setTimeout(function () { people.q = e.target.value.trim(); loadPeople(1); }, 300);
        });
        ['pointerdown', 'keydown', 'touchend'].forEach(function (ev) {
            document.addEventListener(ev, function () { Sound.unlock(); }, { passive: true });
        });
        document.addEventListener('mousemove', poke);
        document.addEventListener('pointerdown', poke);
        poke();                                            // bắt đầu đếm 10 giây ngay khi mở trang
        document.addEventListener('fullscreenchange', poke);
        $('#confirmModal').addEventListener('click', function (e) {
            if (e.target === this) { closeConfirm(false); return; }
            var b = e.target.closest && e.target.closest('[data-cfm]');
            if (b) closeConfirm(b.getAttribute('data-cfm') === 'yes');
        });
        document.addEventListener('keydown', function (e) {
            if (!$('#confirmModal').hidden) {
                if (e.key === 'Escape') { e.preventDefault(); closeConfirm(false); }
                else if (e.key === 'Tab') {             // giữ focus trong popup
                    var btns = $$('#confirmModal [data-cfm]'), i = btns.indexOf(document.activeElement);
                    e.preventDefault();
                    btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
                }
                return;                                    // Enter/Space: để nút đang focus tự xử lý
            }
            if (Honor.open) { Honor.key(e); return; }
            // Chỉ coi là "đang gõ chữ" khi ô nhập còn hiện trên màn hình (ô tìm kiếm của popup đã đóng vẫn có thể giữ focus)
            var t = e.target;
            var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.offsetParent !== null;
            var modalOpen = $$('.modal').some(function (m) { return !m.hidden; });
            if (e.key === 'Escape') {
                if (CSS.supports('selector(select:open)') && $('#sumPrize:open')) return;
                $$('.modal').forEach(function (m) { m.hidden = true; });
                if (state.phase === 'congrats') closeCongrats();
                return;
            }
            if (typing || modalOpen) return;
            if (isStartKey(e)) {
                e.preventDefault();
                // Focus còn ở 1 nút vừa bấm (vd. "Kết quả vừa quay") → bỏ focus để Space không bấm lại nút đó
                if (/^(BUTTON|A)$/.test(t.tagName)) t.blur();
                if (e.repeat || Date.now() - lastStartKey < 350) return;   // giữ nút / nút bị nảy → chỉ tính 1 lần
                lastStartKey = Date.now();
                onStart();
            }
            else if (e.key === 'ArrowLeft') selectPrize(state.idx - 1);
            else if (e.key === 'ArrowRight') selectPrize(state.idx + 1);
            else if (e.key === 'f' || e.key === 'F') toggleFullscreen();
            else if (e.key === 'm' || e.key === 'M') Sound.toggle();
            else if (e.key === 'v' || e.key === 'V') Honor.show();
        });
        // Nút bấm USB dạng CHUỘT (gửi nút giữa / Back / Forward) cũng là Bắt đầu / Dừng – khỏi cài X-Mouse.
        // e.button: 1 = nút giữa, 3 = Back, 4 = Forward. Chặn tác dụng gốc: Back/Forward làm trình duyệt lùi trang,
        // nút giữa bật chế độ cuộn tự động.
        var isStartButton = function (e) { return e.button === 1 || e.button === 3 || e.button === 4; };
        document.addEventListener('mousedown', function (e) {
            if (!isStartButton(e)) return;
            e.preventDefault();
            if (Date.now() - lastStartKey < 350) return;           // nút bị nảy → chỉ tính 1 lần
            lastStartKey = Date.now();
            if (!$('#confirmModal').hidden) return;
            if (Honor.open) { Honor.paused = !Honor.paused; return; }
            if ($$('.modal').some(function (m) { return !m.hidden; })) return;
            onStart();
        });
        ['mouseup', 'auxclick'].forEach(function (type) {
            document.addEventListener(type, function (e) { if (isStartButton(e)) e.preventDefault(); });
        });

        var rt = 0;
        function fitResultTitles() {
            fitPrizeRewardLines($('#congrats:not([hidden])'));
            if (Honor.open) Honor.fit();
        }
        if (document.fonts) document.fonts.addEventListener('loadingdone', fitResultTitles);
        window.addEventListener('resize', function () {
            clearTimeout(rt);
            rt = setTimeout(function () { sizeSlots(); fitResultTitles(); }, 120);
        });
        if (/[?&]keys=1\b/.test(location.search)) keyDebug();
    }

    /**
     * Soi phím: mở màn chiếu với ?keys=1 (vd. https://.../?keys=1) rồi bấm nút / phím bất kỳ →
     * góc dưới bên trái hiện phím trình duyệt nhận được (để kiểm tra nút bấm USB gửi phím gì).
     */
    function keyDebug() {
        var box = el('div', 'key-debug');
        box.textContent = 'Bấm nút / phím bất kỳ để kiểm tra…';
        document.body.appendChild(box);
        var n = 0;
        ['keydown', 'keyup'].forEach(function (type) {
            document.addEventListener(type, function (e) {
                n++;
                box.textContent = '#' + n + ' ' + type + '  key="' + e.key + '"  code="' + e.code + '"  keyCode=' + e.keyCode
                    + (e.repeat ? '  (lặp)' : '') + '  →  ' + (isStartKey(e) ? 'BẮT ĐẦU/DỪNG ✓' : 'không dùng');
                box.classList.toggle('ok', isStartKey(e));
            }, true);
        });
        var names = { 0: 'trái', 1: 'giữa', 2: 'phải', 3: 'Back', 4: 'Forward' };
        document.addEventListener('mousedown', function (e) {
            n++;
            var ok = e.button === 1 || e.button === 3 || e.button === 4;
            box.textContent = '#' + n + ' chuột  button=' + e.button + ' (' + (names[e.button] || '?') + ')  →  '
                + (ok ? 'BẮT ĐẦU/DỪNG ✓' : 'không dùng');
            box.classList.toggle('ok', ok);
        }, true);
        document.addEventListener('wheel', function (e) {
            n++;
            box.textContent = '#' + n + ' lăn chuột  deltaY=' + Math.round(e.deltaY) + '  →  không dùng';
            box.classList.remove('ok');
        }, { capture: true, passive: true });
    }

    StageFx.init($('#fxAmbient'), $('#fxBurst'));
    bind();
    Sound.renderButton();
    loadAll();
    connectHub();
    Conn.start();
})();
