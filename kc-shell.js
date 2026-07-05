/* kc-shell.js — WSPÓLNY szkielet strony pluginu KeepControl (wzorzec emsAI).
 *
 * Buduje: nagłówek (ikona + nazwa + wersja + status Online), pasek zakładek
 * (z paneli obecnych w DOM; „Ustawienia" ZAWSZE doklejane na końcu) oraz
 * standardową zakładkę Ustawienia renderowaną z config_schema pluginu
 * (Core API), z sekcjami AI zawsze na górze. Ładowane z /theme/kc-shell.js —
 * zmiana szkieletu = edycja tego pliku na dysku serwera, bez rebuildów.
 *
 * Kontrakt strony pluginu:
 *   <body data-kc-shell data-kc-id="sms" data-kc-base="/sms"
 *         data-kc-icon="✉️" data-kc-name="SMS">
 *     <main class="tab-panel" data-tab="przeglad" data-tab-label="Przegląd">…</main>
 *     …własne panele w kolejności zakładek…
 *     <script src="/theme/kc-shell.js"></script>
 *     <script src="…własna logika…"></script>
 *   </body>
 *
 * Publiczne API: KcShell.coreFetch(path, opts), KcShell.toast(msg, isError),
 * KcShell.onTab(tabId, fn) — callback przy każdym wejściu w zakładkę.
 */
(function () {
    'use strict';

    var CORE_API = '/api';
    var _cfg = null;          // {id, base, icon, name}
    var _tabCallbacks = {};
    var _toastTimer = null;

    /* ── Helpers ── */

    function coreFetch(path, options) {
        var token = localStorage.getItem('kc_token');
        var headers = Object.assign(
            { 'Content-Type': 'application/json' },
            (options && options.headers) || {}
        );
        if (token) headers['Authorization'] = 'Bearer ' + token;
        return fetch(CORE_API + path, Object.assign({}, options, { headers: headers }));
    }

    function toast(msg, isError) {
        var el = document.getElementById('kc-toast');
        if (!el) return;
        el.textContent = msg;
        el.className = 'toast visible' + (isError ? ' error' : '');
        clearTimeout(_toastTimer);
        _toastTimer = setTimeout(function () { el.className = 'toast'; }, 3000);
    }

    /* ── Nagłówek + zakładki ── */

    function buildHeader() {
        var header = document.createElement('header');
        header.className = 'kc-header';
        header.innerHTML =
            '<div class="logo">' +
            '<span class="logo-icon"></span>' +
            '<h1></h1>' +
            '<span class="version" id="kc-version"></span>' +
            '</div>' +
            '<div class="status" id="kc-status"><span class="dot"></span>' +
            '<span class="status-text">Łączenie...</span></div>';
        header.querySelector('.logo-icon').textContent = _cfg.icon || '🧩';
        header.querySelector('h1').textContent = _cfg.name || _cfg.id;
        return header;
    }

    function buildTabs(panels) {
        var nav = document.createElement('nav');
        nav.className = 'tabs';
        panels.forEach(function (p, i) {
            var btn = document.createElement('button');
            btn.className = 'tab' + (i === 0 ? ' active' : '');
            btn.dataset.tab = p.dataset.tab;
            btn.textContent = p.dataset.tabLabel || p.dataset.tab;
            nav.appendChild(btn);
        });
        nav.addEventListener('click', function (ev) {
            var btn = ev.target.closest('.tab');
            if (!btn) return;
            nav.querySelectorAll('.tab').forEach(function (b) { b.classList.remove('active'); });
            document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.remove('active'); });
            btn.classList.add('active');
            var panel = document.querySelector('.tab-panel[data-tab="' + btn.dataset.tab + '"]');
            if (panel) panel.classList.add('active');
            if (btn.dataset.tab === 'kc-ustawienia') loadUstawienia();
            var cb = _tabCallbacks[btn.dataset.tab];
            if (cb) { try { cb(); } catch (e) { console.error(e); } }
        });
        return nav;
    }

    /* ── Status pluginu (health poll) ── */

    function setVersion(version) {
        var v = document.getElementById('kc-version');
        if (v && version) v.textContent = 'v' + version;
    }

    function checkStatus() {
        var el = document.getElementById('kc-status');
        if (!el) return;
        // /api/status zamiast /health: mówi ok ORAZ niesie wersję (SDK) —
        // wersja uzupełnia się nawet gdy /plugin.json utknie w cache SW.
        fetch(_cfg.base + '/api/status', { cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                var ok = d && (d.ok === true || d.status === 'ok');
                el.className = 'status ' + (ok ? 'online' : 'offline');
                el.querySelector('.status-text').textContent = ok ? 'Online' : 'Offline';
                if (d && d.version) setVersion(d.version);
            })
            .catch(function () {
                el.className = 'status offline';
                el.querySelector('.status-text').textContent = 'Offline';
            });
    }

    function loadVersion() {
        fetch(_cfg.base + '/plugin.json', { cache: 'no-store' })
            .then(function (r) { return r.json(); })
            .then(function (m) {
                setVersion(m.version);
                if (m.name && !_cfg.name) {
                    document.querySelector('.kc-header h1').textContent = m.name;
                }
            })
            .catch(function () {});
    }

    /* ── Standardowa zakładka Ustawienia ──
     * Render z config_schema (Core /plugins/{id}/config). Standard platformy:
     * sekcje AI ZAWSZE na górze (najpierw "AI", potem inne z "AI" w nazwie),
     * "Inne" zawsze na końcu, reszta wg kolejności schematu. */

    function sectionRank(s) {
        if (s === 'AI') return 0;
        if (s.indexOf('AI') !== -1) return 1;
        if (s === 'Inne') return 3;
        return 2;
    }

    function renderForm(schema, values, target) {
        target.innerHTML = '';
        var sections = {};
        var order = [];
        Object.keys(schema).forEach(function (key) {
            var sec = schema[key].section || 'Inne';
            if (!sections[sec]) { sections[sec] = []; order.push(sec); }
            sections[sec].push([key, schema[key]]);
        });
        order.sort(function (a, b) {
            var ra = sectionRank(a), rb = sectionRank(b);
            if (ra !== rb) return ra - rb;
            return order.indexOf(a) - order.indexOf(b);
        });
        order.forEach(function (section) {
            var h = document.createElement('h3');
            h.className = 'kc-section-h';
            h.textContent = section;
            target.appendChild(h);
            sections[section].forEach(function (pair) {
                target.appendChild(buildField(pair[0], pair[1], values[pair[0]]));
            });
        });
    }

    function buildField(key, meta, value) {
        var wrap = document.createElement('div');
        wrap.className = 'kc-field';
        var type = meta.type || 'string';
        var input;

        if (type === 'boolean') {
            wrap.classList.add('kc-field-row');
            input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = value === true || value === 'true' || value === 1;
            wrap.appendChild(input);
            var lbl = document.createElement('label');
            lbl.textContent = meta.label || key;
            lbl.style.fontSize = '13px';
            lbl.style.cursor = 'pointer';
            lbl.addEventListener('click', function () { input.click(); });
            wrap.appendChild(lbl);
            finishField(wrap, input, key, type, meta);
            return wrap;
        }

        var label = document.createElement('label');
        label.className = 'kc-field-label';
        label.textContent = meta.label || key;
        wrap.appendChild(label);

        if (type === 'service_ref') {
            // Checkbox "użyj innej usługi … z Core" + lista usług z rejestru
            // Core; domyślnie usługa ★. Standard platformy (wzorzec emsAI).
            input = document.createElement('div');
            input.dataset.serviceref = '1';
            input.dataset.current = value || '';
            var kind = meta.service_kind || 'llm';
            var kindLabel = { llm: 'LLM', tts: 'głos (TTS)', stt: 'STT', image: 'generator obrazów' }[kind] || kind;
            var info = document.createElement('div');
            info.className = 'kc-serviceref-info';
            info.textContent = 'Ładuję listę usług z Core...';
            input.appendChild(info);
            var row = document.createElement('label');
            row.className = 'kc-check-row';
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            row.appendChild(cb);
            row.appendChild(document.createTextNode('Użyj innej usługi ' + kindLabel + ' z listy Core'));
            input.appendChild(row);
            var sel = document.createElement('select');
            sel.style.display = 'none';
            input.appendChild(sel);
            cb.addEventListener('change', function () {
                sel.style.display = cb.checked ? '' : 'none';
                input.dataset.current = cb.checked ? (sel.value || '') : '';
            });
            sel.addEventListener('change', function () { input.dataset.current = sel.value || ''; });
            coreFetch('/settings/services/options?kind=' + encodeURIComponent(kind))
                .then(function (r) { return r.json(); })
                .then(function (data) {
                    var opts = (data && data.options) || [];
                    var def = null;
                    opts.forEach(function (o) { if (o.is_default) def = o; });
                    info.textContent = def
                        ? ('Używany jest domyślny ' + kindLabel + ' z Core: ' + def.name + ' (' + def.provider + (def.model ? ' · ' + def.model : '') + ') ★')
                        : ('Brak domyślnej usługi ' + kindLabel + ' w Core — dodaj w Ustawienia Core.');
                    opts.forEach(function (o) {
                        var opt = document.createElement('option');
                        opt.value = o.id;
                        opt.textContent = o.name + ' (' + o.provider + (o.model ? ' · ' + o.model : '') + ')' + (o.is_default ? ' ★' : '');
                        sel.appendChild(opt);
                    });
                    if (value && opts.some(function (o) { return o.id === value; })) {
                        cb.checked = true;
                        sel.style.display = '';
                        sel.value = value;
                    }
                })
                .catch(function () { info.textContent = 'Lista usług Core niedostępna.'; });
        } else if (type === 'plugin_ref' && meta.multiple) {
            input = document.createElement('div');
            input.dataset.multiple = '1';
            input.dataset.current = JSON.stringify(value || []);
            coreFetch('/plugins').then(function (r) { return r.json(); }).then(function (allPlugins) {
                var filter = meta.filter || {};
                var excludeIds = filter.exclude_ids || [];
                var current = JSON.parse(input.dataset.current || '[]');
                input.innerHTML = '';
                var eligible = (allPlugins || []).filter(function (p) {
                    return (!filter.type || p.type === filter.type) &&
                        excludeIds.indexOf(p.id) === -1 && p.url;
                });
                eligible.forEach(function (p) {
                    var row = document.createElement('label');
                    row.className = 'kc-check-row';
                    var cb = document.createElement('input');
                    cb.type = 'checkbox';
                    cb.dataset.pluginId = p.id;
                    cb.checked = current.indexOf(p.id) !== -1 || current.indexOf(p.url) !== -1;
                    row.appendChild(cb);
                    var span = document.createElement('span');
                    span.textContent = p.name + '  ';
                    var muted = document.createElement('span');
                    muted.className = 'muted';
                    muted.style.fontSize = '12px';
                    muted.textContent = p.url;
                    span.appendChild(muted);
                    row.appendChild(span);
                    input.appendChild(row);
                });
                if (!eligible.length) {
                    input.innerHTML = '<p class="muted">Brak pluginów spełniających filtr.</p>';
                }
            });
        } else if (type === 'plugin_ref') {
            input = document.createElement('select');
            var ph = document.createElement('option');
            ph.value = '';
            ph.textContent = '(brak)';
            input.appendChild(ph);
            coreFetch('/plugins').then(function (r) { return r.json(); }).then(function (allPlugins) {
                var filter = meta.filter || {};
                var excludeIds = filter.exclude_ids || [];
                (allPlugins || []).forEach(function (p) {
                    if (filter.type && p.type !== filter.type) return;
                    if (excludeIds.indexOf(p.id) !== -1) return;
                    var opt = document.createElement('option');
                    opt.value = p.id;
                    opt.textContent = p.name + ' (' + p.url + ')';
                    if (value === p.id || value === p.url) opt.selected = true;
                    input.appendChild(opt);
                });
            });
        } else if ((type === 'enum' || type === 'select') && (meta.enum || meta.options)) {
            input = document.createElement('select');
            (meta.enum || meta.options).forEach(function (o) {
                var opt = document.createElement('option');
                opt.value = o;
                opt.textContent = (meta.enum_labels && meta.enum_labels[o]) || o;
                if (value === o) opt.selected = true;
                input.appendChild(opt);
            });
        } else if (type === 'integer' || type === 'number') {
            input = document.createElement('input');
            input.type = 'number';
            input.step = type === 'integer' ? '1' : 'any';
            input.value = (value !== null && value !== undefined) ? value : '';
        } else if (meta.multiline) {
            input = document.createElement('textarea');
            input.rows = meta.rows || 5;
            input.value = (value !== null && value !== undefined) ? value : '';
            if (meta.placeholder) input.placeholder = meta.placeholder;
        } else if (meta.secret || type === 'password') {
            input = document.createElement('input');
            input.type = 'password';
            var masked = value === '***' || value === '********';
            input.value = masked ? '' : (value || '');
            input.placeholder = masked ? '(ustawione — wpisz aby zmienić)' : (meta.placeholder || '');
        } else {
            input = document.createElement('input');
            input.type = 'text';
            input.value = (value !== null && value !== undefined) ? value : '';
            if (meta.placeholder) input.placeholder = meta.placeholder;
        }

        finishField(wrap, input, key, type, meta);
        return wrap;
    }

    function finishField(wrap, input, key, type, meta) {
        input.id = 'kc-us-' + key;
        input.dataset.key = key;
        input.dataset.type = type;
        input.dataset.secret = meta.secret ? '1' : '0';
        if (input.parentNode !== wrap) wrap.appendChild(input);
        if (meta.description || meta.help) {
            var hint = document.createElement('span');
            hint.className = 'kc-field-hint';
            hint.textContent = meta.description || meta.help;
            wrap.appendChild(hint);
        }
    }

    function loadUstawienia() {
        var banner = document.getElementById('kc-ustawienia-banner');
        var formWrap = document.getElementById('kc-ustawienia-form');
        var actions = document.getElementById('kc-ustawienia-actions');
        if (!formWrap) return;
        banner.style.display = 'none';
        actions.style.display = 'none';
        formWrap.innerHTML = '<p class="muted">Ładowanie...</p>';
        if (!localStorage.getItem('kc_token')) {
            banner.style.display = 'block';
            formWrap.innerHTML = '';
            return;
        }
        coreFetch('/plugins/' + _cfg.id + '/config')
            .then(function (r) {
                if (r.status === 401 || r.status === 403) {
                    banner.style.display = 'block';
                    formWrap.innerHTML = '';
                    return null;
                }
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function (data) {
                if (!data) return;
                renderForm(data.schema || {}, data.values || {}, formWrap);
                actions.style.display = 'block';
            })
            .catch(function (err) {
                formWrap.innerHTML = '<p class="muted" style="color:var(--kc-error)">Błąd: ' + err.message + '</p>';
            });
    }

    function saveUstawienia() {
        var btn = document.getElementById('kc-ustawienia-save');
        btn.disabled = true;
        var oldText = btn.textContent;
        btn.textContent = 'Zapisuję...';
        var body = {};
        document.querySelectorAll('#kc-ustawienia-form [data-key]').forEach(function (el) {
            var key = el.dataset.key;
            var type = el.dataset.type;
            if (type === 'boolean') {
                body[key] = el.checked;
            } else if (type === 'plugin_ref' && el.dataset.multiple === '1') {
                body[key] = Array.prototype.map.call(
                    el.querySelectorAll('input[type=checkbox]:checked'),
                    function (c) { return c.dataset.pluginId; }
                );
            } else if (type === 'service_ref') {
                body[key] = el.dataset.current || '';
            } else if (type === 'plugin_ref') {
                body[key] = el.value || '';
            } else if (type === 'integer' || type === 'number') {
                if (el.value !== '') body[key] = Number(el.value);
            } else if (el.dataset.secret === '1' && (el.value === '' || el.value === '***')) {
                return; // maska = zachowaj zapisany sekret
            } else {
                body[key] = el.value;
            }
        });
        coreFetch('/plugins/' + _cfg.id + '/config', {
            method: 'POST',
            body: JSON.stringify(body),
        })
            .then(function (r) {
                return r.json().catch(function () { return {}; }).then(function (resp) {
                    if (!r.ok) throw new Error(resp.detail || resp.error || ('HTTP ' + r.status));
                    btn.textContent = 'Zapisano — plugin restartuje';
                    setTimeout(function () { window.location.reload(); }, 2500);
                });
            })
            .catch(function (err) {
                toast('Błąd: ' + err.message, true);
                btn.disabled = false;
                btn.textContent = oldText;
            });
    }

    function buildUstawieniaPanel() {
        var main = document.createElement('main');
        main.className = 'tab-panel';
        main.dataset.tab = 'kc-ustawienia';
        main.dataset.tabLabel = 'Ustawienia';
        main.innerHTML =
            '<div class="card" id="kc-ustawienia-banner" style="display:none">' +
            '<p class="muted">Ta zakładka wymaga zalogowania w Core. Otwórz Core, ' +
            'zaloguj się jako admin/owner, potem otwórz ten panel ponownie.</p></div>' +
            '<div class="card">' +
            '<h2>Ustawienia pluginu</h2>' +
            '<p class="muted">Wartości z Core; zapis przeładowuje kontener pluginu (~5 s).</p>' +
            '<div id="kc-ustawienia-form"><p class="muted">Ładowanie...</p></div>' +
            '<div id="kc-ustawienia-actions" style="display:none;margin-top:1rem">' +
            '<button class="btn btn-accent" id="kc-ustawienia-save">Zapisz</button>' +
            '</div></div>';
        return main;
    }

    /* ── Init ── */

    function init() {
        var body = document.body;
        if (!body.hasAttribute('data-kc-shell')) return;
        if (document.querySelector('.kc-header')) return; // guard: nie inicjuj 2×
        _cfg = {
            id: body.dataset.kcId,
            base: (body.dataset.kcBase || ('/' + body.dataset.kcId)).replace(/\/$/, ''),
            icon: body.dataset.kcIcon,
            name: body.dataset.kcName,
        };
        if (!_cfg.id) { console.error('kc-shell: brak data-kc-id'); return; }

        var panels = Array.prototype.slice.call(
            document.querySelectorAll('.tab-panel[data-tab]')
        );
        var hasConfig = body.dataset.kcNoSettings === undefined;
        if (hasConfig) {
            var ust = buildUstawieniaPanel();
            body.appendChild(ust);
            panels.push(ust);
        }
        if (panels.length) panels[0].classList.add('active');

        var nav = buildTabs(panels);
        body.insertBefore(nav, panels[0]);
        body.insertBefore(buildHeader(), nav);

        var toastEl = document.createElement('div');
        toastEl.id = 'kc-toast';
        toastEl.className = 'toast';
        body.appendChild(toastEl);

        var footer = document.createElement('footer');
        footer.textContent = (_cfg.name || _cfg.id) + ' — KeepControl AI Server';
        body.appendChild(footer);

        document.addEventListener('click', function (ev) {
            if (ev.target && ev.target.id === 'kc-ustawienia-save') saveUstawienia();
        });

        loadVersion();
        checkStatus();
        setInterval(checkStatus, 30000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.KcShell = {
        coreFetch: coreFetch,
        toast: toast,
        onTab: function (tabId, fn) { _tabCallbacks[tabId] = fn; },
    };
})();
