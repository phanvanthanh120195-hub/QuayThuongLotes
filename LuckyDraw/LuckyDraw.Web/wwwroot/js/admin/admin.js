// LuckyDraw Admin – hành vi dùng chung (không chứa chữ hiển thị: chữ lấy từ data-* do server render theo ngôn ngữ)
(function () {
    'use strict';

    // Chọn xong là gửi form (đổi sự kiện, lọc…)
    document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
        el.addEventListener('change', function () { el.form && el.form.submit(); });
    });

    // Hỏi lại trước khi gửi form nguy hiểm: <form data-confirm="...">
    // Dùng popup #confirmModal (_AdminLayout) thay cho confirm() của trình duyệt; thiếu popup thì quay về confirm().
    var cfmEl = document.getElementById('confirmModal');
    var cfmModal = cfmEl && window.bootstrap ? bootstrap.Modal.getOrCreateInstance(cfmEl) : null;
    var cfmPending = null;   // { form, submitter } đang chờ bấm Đồng ý
    if (cfmModal) {
        document.getElementById('confirmModalOk').addEventListener('click', function () {
            var p = cfmPending;
            cfmPending = null;
            cfmModal.hide();
            if (!p) return;
            p.form._confirmed = true;
            // requestSubmit giữ nút đã bấm (name/value) và chạy lại validate; trình duyệt cũ thì submit() thẳng
            if (p.form.requestSubmit) p.form.requestSubmit(p.submitter || undefined);
            else p.form.submit();
            // Form không hợp lệ thì không có sự kiện submit → xoá cờ để lần sau vẫn hỏi lại
            p.form._confirmed = false;
        });
        cfmEl.addEventListener('shown.bs.modal', function () { document.getElementById('confirmModalOk').focus(); });
        cfmEl.addEventListener('hidden.bs.modal', function () { cfmPending = null; });
    }
    document.addEventListener('submit', function (e) {
        var form = e.target;
        var msg = form.getAttribute && form.getAttribute('data-confirm');
        if (!msg) return;
        if (form._confirmed) { form._confirmed = false; return; }   // đã bấm Đồng ý → cho gửi
        e.preventDefault();
        if (!cfmModal) { if (window.confirm(msg)) { form._confirmed = true; form.requestSubmit ? form.requestSubmit(e.submitter || undefined) : form.submit(); } return; }
        cfmPending = { form: form, submitter: e.submitter };
        document.getElementById('confirmModalMsg').textContent = msg;
        cfmModal.show();
    }, true);

    // Menu bên trên điện thoại
    var body = document.body;
    document.querySelectorAll('[data-sidebar-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () { body.classList.toggle('sidebar-open'); });
    });
    var backdrop = document.querySelector('.side-backdrop');
    if (backdrop) backdrop.addEventListener('click', function () { body.classList.remove('sidebar-open'); });

    // Nút xác nhận chỉ bật khi gõ đúng chữ yêu cầu: <input data-confirm-text="Tên" data-confirm-target="#btn">
    document.querySelectorAll('[data-confirm-text]').forEach(function (input) {
        var target = document.querySelector(input.getAttribute('data-confirm-target'));
        var expected = input.getAttribute('data-confirm-text');
        if (!target) return;
        var check = function () { target.disabled = input.value.trim() !== expected; };
        input.addEventListener('input', check);
        check();
    });

    // Xem trước ảnh trước khi upload: <input type=file data-preview="#img">
    document.querySelectorAll('input[type=file][data-preview]').forEach(function (input) {
        input.addEventListener('change', function () {
            var img = document.querySelector(input.getAttribute('data-preview'));
            if (!img || !input.files || !input.files[0]) return;
            img.src = URL.createObjectURL(input.files[0]);
            img.hidden = false;
        });
    });

    // Ô nhập đường dẫn ảnh + xem trước:
    // <input data-image-path data-img="#a, #b" data-img-empty="#khiKhongCoAnh" data-img-error="#baoLoi">
    // Chuẩn hoá giống server (ImagePathInput.Normalize): "\" → "/", bỏ "~" / "wwwroot", thêm "/" ở đầu; URL http(s) giữ nguyên.
    // Có thư mục mặc định (data-default-folder): chỉ gõ tên file → thư mục mặc định + tên file;
    // chỉ còn thư mục (kết thúc bằng "/") → coi như chưa có ảnh.
    function normalizeImagePath(s, folder) {
        s = (s || '').trim().replace(/\\/g, '/');
        if (!s) return '';
        if (/^https?:\/\//i.test(s)) return s;
        if (folder && s.indexOf('/') < 0) s = folder.replace(/\/+$/, '') + '/' + s;
        if (s.indexOf('~/') === 0) s = s.slice(1);
        s = s.replace(/^\/?wwwroot\//i, '/');
        s = s.charAt(0) === '/' ? s : '/' + s;
        return folder && /\/$/.test(s) ? '' : s;
    }
    function initImagePath(input) {
        var folder = input.getAttribute('data-default-folder') || '';
        // Ô trống → điền sẵn thư mục mặc định, người dùng chỉ cần gõ tiếp tên file
        if (folder && !input.value.trim()) input.value = folder.replace(/\/+$/, '') + '/';
        var all = function (attr) { var sel = input.getAttribute(attr); return sel ? Array.prototype.slice.call(document.querySelectorAll(sel)) : []; };
        var imgs = all('data-img'), empty = all('data-img-empty'), err = all('data-img-error');
        if (!imgs.length) return;
        var show = function (ok) {
            imgs.forEach(function (i) { i.hidden = !ok; });
            empty.forEach(function (e) { e.hidden = ok; });
        };
        var showErr = function (on) { err.forEach(function (e) { e.hidden = !on; }); };
        imgs[0].addEventListener('load', function () { show(true); showErr(false); });
        imgs[0].addEventListener('error', function () { if (imgs[0].getAttribute('src')) { show(false); showErr(true); } });
        var apply = function () {
            var p = normalizeImagePath(input.value, folder);
            if (!p) { showErr(false); show(false); imgs.forEach(function (i) { i.removeAttribute('src'); }); return; }
            if (imgs[0].getAttribute('src') === p) return;
            showErr(false);
            imgs.forEach(function (i) { i.src = p; });
        };
        var timer;
        input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(apply, 300); });
        input.addEventListener('change', apply);
        // Ảnh đã lưu nhưng hỏng sẵn từ lúc mở trang
        if (imgs[0].getAttribute('src') && imgs[0].complete && !imgs[0].naturalWidth) { show(false); showErr(true); }
    }
    document.querySelectorAll('input[data-image-path]').forEach(initImagePath);

    // Giải nhóm (Admin › Giải thưởng): nút [data-group-toggle] ẩn / hiện các dòng giải con trong cùng <tbody data-id>.
    // Nhớ các nhóm đang thu gọn trong localStorage → tải lại trang / sửa giải xong quay về vẫn giữ nguyên.
    (function () {
        var toggles = document.querySelectorAll('[data-group-toggle]');
        if (!toggles.length) return;
        var KEY = 'ld.prizes.collapsed';
        var load = function () {
            try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
        };
        var save = function (list) {
            try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* trình duyệt chặn lưu → chỉ không nhớ */ }
        };
        var set = function (btn, collapsed) {
            var body = btn.closest('tbody[data-id]');
            if (!body) return;
            body.classList.toggle('collapsed', collapsed);
            btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        };
        var saved = load();
        toggles.forEach(function (btn) {
            var body = btn.closest('tbody[data-id]');
            if (body && saved.indexOf(body.getAttribute('data-id')) >= 0) set(btn, true);
            btn.addEventListener('click', function () {
                var id = body.getAttribute('data-id'), list = load().filter(function (x) { return x !== id; });
                var collapse = !body.classList.contains('collapsed');
                set(btn, collapse);
                if (collapse) list.push(id);
                save(list);
            });
        });
    })();

    // Kéo thả sắp xếp: khung [data-sortable data-sort-url="…"] (tbody, hoặc table chứa nhiều tbody) với các mục con trực tiếp
    // có data-id (tr, hoặc tbody gồm giải nhóm + các dòng giải con đi kèm), tay nắm [data-drag-handle].
    // Chỉ kéo được khi nắm vào tay nắm (bấm nút / chữ trong dòng vẫn bình thường). Thả xong → đánh số lại
    // ([data-order-num], giải con [data-sub-num] = "3.1"), bật/tắt nút Lên/Xuống ([data-move-up]/[data-move-down])
    // và POST mảng id theo thứ tự mới.
    document.querySelectorAll('[data-sortable]').forEach(function (body) {
        var dragRow = null, before = '';
        var rows = function () {
            return Array.prototype.filter.call(body.children, function (c) { return c.hasAttribute('data-id'); });
        };
        var ids = function () { return rows().map(function (r) { return parseInt(r.getAttribute('data-id'), 10); }); };
        var renumber = function () {
            var all = rows();
            all.forEach(function (r, i) {
                var n = r.querySelector('[data-order-num]');
                if (n) n.textContent = String(i + 1);
                r.querySelectorAll('[data-sub-num]').forEach(function (sub, k) { sub.textContent = (i + 1) + '.' + (k + 1); });
                var up = r.querySelector('[data-move-up]'), down = r.querySelector('[data-move-down]');
                if (up) up.disabled = i === 0;
                if (down) down.disabled = i === all.length - 1;
            });
        };
        var save = function (order) {
            var tokenEl = document.querySelector('input[name="__RequestVerificationToken"]');
            var headers = { 'Content-Type': 'application/json' };
            if (tokenEl) headers.RequestVerificationToken = tokenEl.value;
            fetch(body.getAttribute('data-sort-url'), { method: 'POST', credentials: 'same-origin', headers: headers, body: JSON.stringify(order) })
                .then(function (r) { if (!r.ok) throw new Error(); })
                .catch(function () { alert(body.getAttribute('data-sort-error') || 'Error'); location.reload(); });
        };
        body.addEventListener('mousedown', function (e) {
            var tr = e.target.closest('[data-id]');
            if (tr && tr.parentNode === body) tr.draggable = !!e.target.closest('[data-drag-handle]');
        });
        body.addEventListener('dragstart', function (e) {
            dragRow = e.target.closest && e.target.closest('[data-id]');
            if (!dragRow || !dragRow.draggable) { dragRow = null; return; }
            before = ids().join(',');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', dragRow.getAttribute('data-id'));
            dragRow.classList.add('dragging');
        });
        body.addEventListener('dragover', function (e) {
            if (!dragRow) return;
            e.preventDefault();
            var tr = e.target.closest('[data-id]');
            if (!tr || tr === dragRow || tr.parentNode !== body) return;
            var r = tr.getBoundingClientRect();
            body.insertBefore(dragRow, e.clientY > r.top + r.height / 2 ? tr.nextSibling : tr);
        });
        body.addEventListener('drop', function (e) { if (dragRow) e.preventDefault(); });
        body.addEventListener('dragend', function () {
            if (!dragRow) return;
            dragRow.classList.remove('dragging');
            dragRow.draggable = false;
            dragRow = null;
            var order = ids();
            if (order.join(',') === before) return;
            renumber();
            save(order);
        });
    });

    // Ô ảnh 2 lựa chọn: [Đường dẫn] | [Tải ảnh lên] (form Giải thưởng / Người tham dự)
    // <div data-image-field data-kind="prize|photo"> … [data-img-mode] … [data-img-pane="path|upload"]
    //   … input[data-image-path] … input[type=file][data-image-upload] … [data-img-status]
    // Tải lên: POST /admin/images/upload (ImagesController) → điền đường dẫn trả về vào ô ảnh, rồi quay về chế độ Đường dẫn.
    function initImageField(box) {
        var pathInput = box.querySelector('input[data-image-path]');
        var fileInput = box.querySelector('input[data-image-upload]');
        var status = box.querySelector('[data-img-status]');
        if (!pathInput || !fileInput) return;
        var setMode = function (mode) {
            box.querySelectorAll('[data-img-mode]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-img-mode') === mode); });
            box.querySelectorAll('[data-img-pane]').forEach(function (p) { p.hidden = p.getAttribute('data-img-pane') !== mode; });
        };
        var say = function (text, isErr) {
            if (!status) return;
            status.textContent = text || '';
            status.hidden = !text;
            status.classList.toggle('text-danger', !!isErr);
            status.classList.toggle('text-success', !!text && !isErr);
        };
        box.querySelectorAll('[data-img-mode]').forEach(function (b) {
            b.addEventListener('click', function () { setMode(b.getAttribute('data-img-mode')); say(''); });
        });
        fileInput.addEventListener('change', function () {
            var file = fileInput.files && fileInput.files[0];
            if (!file) return;
            var tokenEl = document.querySelector('input[name="__RequestVerificationToken"]');
            var fd = new FormData();
            fd.append('file', file);
            fd.append('kind', box.getAttribute('data-kind') || '');
            fileInput.disabled = true;
            say('⏳ ' + file.name);
            fetch('/admin/images/upload', {
                method: 'POST', body: fd, credentials: 'same-origin',
                headers: tokenEl ? { RequestVerificationToken: tokenEl.value } : {}
            }).then(function (r) {
                return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; });
            }).then(function (res) {
                if (!res.ok) { say(res.error || 'Upload failed', true); return; }
                pathInput.value = res.path;
                pathInput.dispatchEvent(new Event('change'));     // cập nhật xem trước ảnh
                setMode('path');
                say('✓ ' + res.path);
            }).catch(function () {
                say('Upload failed', true);
            }).then(function () {
                fileInput.disabled = false;
                fileInput.value = '';
            });
        });
    }
    document.querySelectorAll('[data-image-field]').forEach(initImageField);

    // Cho trang dùng lại khi thêm ô ảnh mới bằng JS (vd. thẻ giải con ở form Giải thưởng)
    window.LDAdmin = {
        initImages: function (root) {
            root.querySelectorAll('input[data-image-path]').forEach(initImagePath);
            root.querySelectorAll('[data-image-field]').forEach(initImageField);
        }
    };

    // Xem trước tên 4 ngôn ngữ: <div data-lang-preview> … <span data-lang="vi|zhTW|zhCN|en">
    document.querySelectorAll('[data-lang-preview]').forEach(function (box) {
        var get = function (n) { var el = document.querySelector('[name="' + n + '"]'); return el ? el.value.trim() : ''; };
        var set = function (key, value, fallback) {
            var el = box.querySelector('[data-lang="' + key + '"]');
            if (!el) return;
            el.textContent = value || fallback || '—';
            el.classList.toggle('fallback', !value);
        };
        var update = function () {
            var vi = get('NameVi'), tw = get('NameZhTw'), cn = get('NameZhCn'), en = get('NameEn');
            set('vi', vi);
            set('zhTW', tw, vi);
            set('zhCN', cn, tw || vi);
            set('en', en, vi);
        };
        document.addEventListener('input', update);
        update();
    });

    // Ẩn/hiện ô theo kiểu quay: <div data-show-when="DrawType=2">
    document.querySelectorAll('[data-show-when]').forEach(function (block) {
        var parts = block.getAttribute('data-show-when').split('=');
        var radios = document.querySelectorAll('input[name="' + parts[0] + '"]');
        var update = function () {
            var checked = document.querySelector('input[name="' + parts[0] + '"]:checked');
            block.hidden = !checked || checked.value !== parts[1];
        };
        radios.forEach(function (r) { r.addEventListener('change', update); });
        update();
    });
})();
