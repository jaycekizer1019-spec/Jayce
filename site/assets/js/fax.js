/* ==========================================================================
   Jace Site Commerce — Fax List

   A working directory: add, search, filter, sort, delete, export to CSV.
   Rows persist in localStorage so the list survives a reload.

   The seeded rows use the 555-01xx range, which is reserved for examples and
   never routes to a real line. They are placeholders — replace them with your
   own numbers as they are assigned.
   ========================================================================== */
(function () {
  'use strict';

  var body = document.getElementById('faxBody');
  if (!body) return;

  var JSC = window.JSC;
  var STORE = 'jsc.faxlist.v1';

  var DEFAULTS = [
    { name: 'Jace Site Commerce — document intake', number: '(253) 266-7238', category: 'Jace Site Commerce', status: 'live',    note: 'Voice line — call and we will pull documents in by email' },
    { name: 'Jace Site Commerce — client fax line', number: '(253) 555-0100', category: 'Jace Site Commerce', status: 'pending', note: 'Placeholder — your dedicated line is issued at onboarding' },
    { name: 'Billing &amp; invoices',                  number: '(253) 555-0101', category: 'Jace Site Commerce', status: 'pending', note: 'Attn: accounts receivable' },
    { name: 'Signed contracts &amp; W-9s',             number: '(253) 555-0102', category: 'Jace Site Commerce', status: 'pending', note: 'Cover sheet required' },
    { name: 'Payroll — new hire packets',          number: '(253) 555-0110', category: 'Legal / accounting',  status: 'pending', note: 'I-9, W-4 and direct deposit forms' },
    { name: 'Permit office — plan review',         number: '(253) 555-0120', category: 'Permitting / municipal', status: 'pending', note: 'Replace with your county fax' },
    { name: 'Insurance — certificate requests',    number: '(253) 555-0130', category: 'Insurance',           status: 'pending', note: 'COI requests, attn: underwriting' },
    { name: 'Primary supplier — material orders',  number: '(253) 555-0140', category: 'Vendor / supplier',   status: 'pending', note: 'Purchase orders before 2 PM ship same day' }
  ];

  var state = {
    rows: load(),
    sort: { key: 'name', dir: 1 },
    query: '',
    filter: ''
  };

  var els = {
    form:   document.getElementById('faxForm'),
    name:   document.getElementById('fName'),
    number: document.getElementById('fNumber'),
    cat:    document.getElementById('fCategory'),
    status: document.getElementById('fStatus'),
    note:   document.getElementById('fNote'),
    search: document.getElementById('faxSearch'),
    filter: document.getElementById('faxFilter'),
    count:  document.getElementById('faxCount'),
    msg:    document.getElementById('faxStatus'),
    export: document.getElementById('faxExport'),
    reset:  document.getElementById('faxReset')
  };

  function load() {
    try {
      var raw = window.localStorage.getItem(STORE);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      }
    } catch (err) { /* private mode or blocked storage — fall through */ }
    return DEFAULTS.slice();
  }

  function save() {
    try { window.localStorage.setItem(STORE, JSON.stringify(state.rows)); }
    catch (err) {
      JSC.status(els.msg, 'This browser is blocking local storage, so the list will reset on reload. Export to CSV to keep it.', 'info');
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/&(?!amp;|lt;|gt;|quot;|#39;)/g, '&amp;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function plain(s) {
    var d = document.createElement('div');
    d.innerHTML = s;
    return d.textContent || '';
  }

  /* Formats to (###) ###-#### when we get ten digits, otherwise leaves it be
     so international and extension formats survive untouched. */
  function formatFax(input) {
    var digits = String(input).replace(/\D/g, '');
    if (digits.length === 10) {
      return '(' + digits.slice(0, 3) + ') ' + digits.slice(3, 6) + '-' + digits.slice(6);
    }
    if (digits.length === 11 && digits.charAt(0) === '1') {
      return '(' + digits.slice(1, 4) + ') ' + digits.slice(4, 7) + '-' + digits.slice(7);
    }
    return String(input).trim();
  }

  function visibleRows() {
    var q = state.query.toLowerCase();
    return state.rows
      .map(function (r, i) { r._i = i; return r; })
      .filter(function (r) {
        if (state.filter && r.category !== state.filter) return false;
        if (!q) return true;
        return [r.name, r.number, r.category, r.note].some(function (f) {
          return plain(f || '').toLowerCase().indexOf(q) > -1;
        });
      })
      .sort(function (a, b) {
        var key = state.sort.key;
        var av = plain(a[key] || '').toLowerCase();
        var bv = plain(b[key] || '').toLowerCase();
        if (key === 'number') {
          av = String(a.number).replace(/\D/g, '');
          bv = String(b.number).replace(/\D/g, '');
        }
        return av < bv ? -state.sort.dir : av > bv ? state.sort.dir : 0;
      });
  }

  function render() {
    var rows = visibleRows();

    if (!rows.length) {
      body.innerHTML = '<tr class="empty"><td colspan="5">' +
        (state.rows.length ? 'No entries match that search.' : 'The list is empty — add your first fax line.') +
        '</td></tr>';
    } else {
      body.innerHTML = rows.map(function (r) {
        var badge = r.status === 'live'
          ? '<span class="badge badge--live">Verified</span>'
          : '<span class="badge badge--pending">Unverified</span>';
        return '<tr>' +
          '<td><strong>' + escapeHtml(r.name) + '</strong><br>' + badge + '</td>' +
          '<td class="num">' + escapeHtml(r.number) + '</td>' +
          '<td><span class="chip">' + escapeHtml(r.category) + '</span></td>' +
          '<td>' + escapeHtml(r.note || '—') + '</td>' +
          '<td class="actions">' +
            '<button class="icon-btn" type="button" data-copy="' + r._i + '">Copy</button> ' +
            '<button class="icon-btn icon-btn--danger" type="button" data-del="' + r._i + '">Remove</button>' +
          '</td>' +
        '</tr>';
      }).join('');
    }

    var verified = state.rows.filter(function (r) { return r.status === 'live'; }).length;
    els.count.textContent = rows.length + ' of ' + state.rows.length + ' entries shown · ' +
      verified + ' verified · ' + (state.rows.length - verified) + ' awaiting verification · saved in this browser';
  }

  /* -------------------------------------------------------- events */
  els.form.addEventListener('submit', function (e) {
    e.preventDefault();

    var ok = JSC.validate(els.form, [
      { id: 'fName', label: 'Organization', required: true },
      { id: 'fNumber', label: 'Fax number', required: true, type: 'phone' }
    ]);
    if (!ok) {
      JSC.status(els.msg, 'Add a name and a fax number with at least 10 digits.', 'err');
      return;
    }

    var number = formatFax(els.number.value);
    var duplicate = state.rows.some(function (r) {
      return String(r.number).replace(/\D/g, '') === number.replace(/\D/g, '');
    });

    state.rows.push({
      name: els.name.value.trim(),
      number: number,
      category: els.cat.value,
      status: els.status.value,
      note: els.note.value.trim()
    });

    save();
    render();
    els.form.reset();
    els.name.focus();

    JSC.status(els.msg,
      duplicate ? 'Added — heads up, that number was already on the list.' : 'Added to the fax list.',
      duplicate ? 'info' : 'ok');
  });

  body.addEventListener('click', function (e) {
    var del = e.target.closest('[data-del]');
    var copy = e.target.closest('[data-copy]');

    if (del) {
      var i = parseInt(del.dataset.del, 10);
      var removed = state.rows.splice(i, 1)[0];
      save();
      render();
      JSC.status(els.msg, 'Removed “' + plain(removed.name) + '”.', 'info');
    }

    if (copy) {
      var r = state.rows[parseInt(copy.dataset.copy, 10)];
      JSC.copy(plain(r.name) + ' — ' + r.number + (r.note ? ' (' + plain(r.note) + ')' : ''))
        .then(function () { JSC.status(els.msg, 'Copied “' + plain(r.name) + '” to your clipboard.', 'ok'); })
        .catch(function () { JSC.status(els.msg, 'Could not reach the clipboard on this browser.', 'err'); });
    }
  });

  els.search.addEventListener('input', function () { state.query = this.value.trim(); render(); });
  els.filter.addEventListener('change', function () { state.filter = this.value; render(); });

  document.querySelectorAll('[data-sort]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.dataset.sort;
      state.sort.dir = state.sort.key === key ? -state.sort.dir : 1;
      state.sort.key = key;
      render();
    });
  });

  function buildCsv() {
    var esc = function (v) { return '"' + plain(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    return '﻿' + ['Organization,Fax number,Category,Status,Note']
      .concat(state.rows.map(function (r) {
        return [r.name, r.number, r.category, r.status === 'live' ? 'Verified' : 'Unverified', r.note]
          .map(esc).join(',');
      }))
      .join('\r\n');
  }

  /* Plain hosts: build a blob and click a link. */
  function downloadDirect(csv) {
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'jace-site-commerce-fax-list.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    JSC.status(els.msg, 'Exported ' + state.rows.length + ' entries to CSV.', 'ok');
  }

  /* Embedded viewers hand the file over through the host, which asks the
     viewer to confirm and can decline. csv is an extended file type and may
     not be enabled, so fall back to .txt with identical contents. */
  function downloadViaHost(downloads, csv, filename) {
    downloads.save({ filename: filename, data: csv }).then(function () {
      JSC.status(els.msg, 'Exported ' + state.rows.length + ' entries to ' + filename + '.', 'ok');
    }).catch(function (err) {
      var code = (err && err.code) || 'unavailable';

      if (code === 'extension_not_enabled' && /\.csv$/.test(filename)) {
        downloadViaHost(downloads, csv, filename.replace(/\.csv$/, '.txt'));
        return;
      }

      switch (code) {
        case 'declined':
          JSC.status(els.msg, 'Export cancelled.', 'info');
          break;
        case 'rate_limited':
          JSC.status(els.msg, 'A download prompt is already open — finish that one, then export again.', 'info');
          break;
        case 'too_large':
          JSC.status(els.msg, 'This list is too large to export in one file. Remove some entries and try again.', 'err');
          break;
        case 'bad_request':
        case 'transform_error':
          JSC.status(els.msg, 'Could not build the export file.', 'err');
          break;
        default:
          els.export.hidden = true;
          JSC.status(els.msg, 'Downloads are not available in this viewer. Open the site directly to export your list.', 'err');
      }
    });
  }

  els.export.addEventListener('click', function () {
    var csv = buildCsv();
    var downloads = window.claude && window.claude.downloads;
    if (downloads) downloadViaHost(downloads, csv, 'jace-site-commerce-fax-list.csv');
    else downloadDirect(csv);
  });

  els.reset.addEventListener('click', function () {
    if (!window.confirm('Replace the current list with the starter entries? Anything you added will be lost.')) return;
    state.rows = DEFAULTS.slice();
    save();
    render();
    JSC.status(els.msg, 'List reset to the starter entries.', 'info');
  });

  render();
})();
