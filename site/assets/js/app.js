/* ==========================================================================
   Jace Site Commerce — shared UI, contact form, payment agent
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------ shared */
  var JSC = window.JSC = {
    phone: '(253) 266-7238',
    phoneRaw: '+12532667238',
    email: 'jaycekizer1019@gmail.com',

    /* "-$120.00", never "$-120.00" or "$-0.00" */
    money: function (n, decimals) {
      var d = decimals === undefined ? 2 : decimals;
      if (!isFinite(n)) n = 0;
      var rounded = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
      var sign = rounded < 0 ? '-' : '';
      return sign + '$' + Math.abs(rounded).toLocaleString('en-US', {
        minimumFractionDigits: d,
        maximumFractionDigits: d
      });
    },

    num: function (el, fallback) {
      var v = parseFloat(el && el.value);
      return isFinite(v) && v >= 0 ? v : (fallback || 0);
    },

    /* Opens the visitor's mail client with a prepared message. Nothing is
       stored or transmitted by this page itself. Sandboxed frames can refuse
       the navigation, so the caller's copy-to-clipboard fallback still stands. */
    mailto: function (subject, body) {
      var href = 'mailto:' + JSC.email +
        '?subject=' + encodeURIComponent(subject) +
        '&body=' + encodeURIComponent(body);
      try {
        window.location.href = href;
        return true;
      } catch (err) {
        return false;
      }
    },

    copy: function (text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
      }
      return new Promise(function (resolve, reject) {
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.top = '-1000px';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          resolve();
        } catch (err) { reject(err); }
      });
    },

    status: function (el, message, kind) {
      if (!el) return;
      el.className = 'form-status is-' + (kind || 'info');
      el.textContent = message;
    },

    /* Very light client-side validation — required fields plus shape checks. */
    validate: function (form, rules) {
      var ok = true;
      rules.forEach(function (rule) {
        var input = document.getElementById(rule.id);
        if (!input) return;
        var wrap = input.closest('.field');
        var err = document.querySelector('[data-error-for="' + rule.id + '"]');
        var value = (input.value || '').trim();
        var message = '';

        if (rule.required && !value) message = rule.label + ' is required.';
        else if (value && rule.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
          message = 'Enter a valid email address.';
        } else if (value && rule.type === 'phone' && value.replace(/\D/g, '').length < 10) {
          message = 'Enter a 10-digit phone number.';
        } else if (value && rule.min && value.length < rule.min) {
          message = rule.label + ' needs at least ' + rule.min + ' characters.';
        }

        if (wrap) wrap.classList.toggle('is-invalid', !!message);
        if (err) err.textContent = message;
        if (message) ok = false;
      });
      return ok;
    }
  };

  /* ------------------------------------------------------- slide rail */
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var rail = document.getElementById('rail');
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.topnav a'));

  slides.forEach(function (slide) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = '<span>' + (slide.dataset.slide || slide.id) + '</span>';
    btn.setAttribute('aria-label', 'Go to ' + (slide.dataset.slide || slide.id));
    btn.dataset.target = slide.id;
    btn.addEventListener('click', function () {
      slide.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    rail.appendChild(btn);
  });

  var railButtons = Array.prototype.slice.call(rail.querySelectorAll('button'));

  function setActive(id) {
    railButtons.forEach(function (b) { b.classList.toggle('is-active', b.dataset.target === id); });
    navLinks.forEach(function (a) { a.classList.toggle('is-active', a.getAttribute('href') === '#' + id); });
  }

  if ('IntersectionObserver' in window) {
    var spy = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) setActive(entry.target.id);
      });
    }, { root: document.getElementById('deck'), threshold: 0.5 });
    slides.forEach(function (s) { spy.observe(s); });

    /* reveal-on-scroll */
    var reveal = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          reveal.unobserve(entry.target);
        }
      });
    }, { root: document.getElementById('deck'), threshold: 0.12 });
    document.querySelectorAll('[data-reveal]').forEach(function (el) { reveal.observe(el); });
  } else {
    document.querySelectorAll('[data-reveal]').forEach(function (el) { el.classList.add('is-in'); });
    setActive(slides[0].id);
  }

  /* keyboard: arrows / page keys move between slides */
  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey) return;

    var dir = 0;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') dir = 1;
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') dir = -1;
    else return;

    var current = railButtons.findIndex(function (b) { return b.classList.contains('is-active'); });
    var next = Math.min(slides.length - 1, Math.max(0, (current < 0 ? 0 : current) + dir));
    e.preventDefault();
    slides[next].scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------------------------------------------------- contact form */
  var contactForm = document.getElementById('contactForm');
  if (contactForm) {
    var contactStatus = document.getElementById('contactStatus');

    var contactRules = [
      { id: 'cName', label: 'Your name', required: true },
      { id: 'cEmail', label: 'Email', required: true, type: 'email' },
      { id: 'cPhone', label: 'Phone', type: 'phone' },
      { id: 'cMessage', label: 'Your question', required: true, min: 10 }
    ];

    function contactBody() {
      var v = function (id) { return (document.getElementById(id).value || '').trim(); };
      return [
        'New question from the Jace Site Commerce website',
        '',
        'Name:      ' + v('cName'),
        'Company:   ' + (v('cCompany') || '—'),
        'Email:     ' + v('cEmail'),
        'Phone:     ' + (v('cPhone') || '—'),
        'Topic:     ' + v('cTopic'),
        'Timeline:  ' + v('cWhen'),
        'Callback:  ' + (document.getElementById('cCall').checked ? 'Yes — please call' : 'No — reply by email'),
        '',
        'Question:',
        v('cMessage'),
        '',
        '— sent from jacesitecommerce.com'
      ].join('\n');
    }

    contactForm.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!JSC.validate(contactForm, contactRules)) {
        JSC.status(contactStatus, 'Please fix the highlighted fields and try again.', 'err');
        return;
      }
      JSC.mailto('Website question — ' + document.getElementById('cTopic').value, contactBody());
      JSC.status(contactStatus,
        'Your email app is opening with the message ready to send. If nothing opened, use “Copy to clipboard” and text it to ' + JSC.phone + '.',
        'ok');
    });

    document.getElementById('contactCopy').addEventListener('click', function () {
      JSC.copy(contactBody()).then(function () {
        JSC.status(contactStatus, 'Copied. Paste it into an email to ' + JSC.email + ' or a text to ' + JSC.phone + '.', 'ok');
      }).catch(function () {
        JSC.status(contactStatus, 'Could not reach the clipboard — select the text manually, or call ' + JSC.phone + '.', 'err');
      });
    });
  }

  /* --------------------------------------------------- payment agent */
  var payForm = document.getElementById('payForm');
  if (payForm) {
    var BUILD_FEE = 499;
    var MONTHLY = 99;
    var RUSH_FEE = 199;

    var payStatus = document.getElementById('payStatus');
    var payLines = document.getElementById('payLines');
    var prepayHint = document.getElementById('prepayHint');
    var steps = Array.prototype.slice.call(document.querySelectorAll('#payment .stepper__item'));

    function payOrder() {
      var months = parseInt(document.getElementById('pMonths').value, 10) || 0;
      var rush = document.getElementById('pRush').checked;
      var method = document.getElementById('pMethod');

      var items = [{ label: 'Website build — flat fee', amount: BUILD_FEE }];
      if (rush) items.push({ label: 'Rush build — 5 business days', amount: RUSH_FEE });
      if (months > 0) {
        items.push({
          label: 'Monthly plan — ' + months + ' month' + (months === 1 ? '' : 's') + ' prepaid',
          amount: MONTHLY * months
        });
      }

      var total = items.reduce(function (sum, i) { return sum + i.amount; }, 0);

      return {
        months: months,
        rush: rush,
        method: method.options[method.selectedIndex].text,
        items: items,
        total: total
      };
    }

    function renderPay() {
      var order = payOrder();

      var html = order.items.map(function (i) {
        return '<div class="summary-line"><span>' + i.label + '</span><b>' + JSC.money(i.amount) + '</b></div>';
      }).join('');

      html += '<div class="summary-line summary-line--total"><span>Due today</span><b id="payTotal">' +
        JSC.money(order.total) + '</b></div>';

      var recurring = order.months > 0
        ? 'Then ' + JSC.money(MONTHLY) + ' per month, starting after your ' + order.months +
          '-month prepaid term ends.'
        : 'Then ' + JSC.money(MONTHLY) + ' per month, beginning the day your site goes live.';

      html += '<div class="summary-line summary-line--sub"><span>' + recurring + '</span></div>';

      payLines.innerHTML = html;

      prepayHint.textContent = order.months > 0
        ? 'Prepaying ' + order.months + ' month' + (order.months === 1 ? '' : 's') + ' — ' +
          JSC.money(MONTHLY * order.months) + ' of the total above.'
        : 'The first ' + JSC.money(MONTHLY) + ' is charged when the site goes live.';

      return order;
    }

    function paySummary() {
      var order = payOrder();
      var v = function (id) { return (document.getElementById(id).value || '').trim(); };

      var lines = [
        'Jace Site Commerce — website order',
        '',
        'Name:      ' + v('pName'),
        'Business:  ' + (v('pBusiness') || '—'),
        'Email:     ' + v('pEmail'),
        'Phone:     ' + (v('pPhone') || '—'),
        'Method:    ' + order.method,
        '',
        'Order'
      ];
      order.items.forEach(function (i) {
        lines.push('  ' + i.label + ' — ' + JSC.money(i.amount));
      });
      lines.push('  ------------------------------');
      lines.push('  Due today: ' + JSC.money(order.total));
      lines.push('');
      lines.push(order.months > 0
        ? 'Recurring: $99.00/month after the ' + order.months + '-month prepaid term.'
        : 'Recurring: $99.00/month beginning at launch.');
      lines.push('');
      lines.push('The $99/month covers any edits or changes needed on the website and keeps it');
      lines.push('published, hosted and running.');
      lines.push('');
      lines.push('Questions: ' + JSC.phone + ' · ' + JSC.email);

      return lines.join('\n');
    }

    payForm.addEventListener('input', renderPay);
    payForm.addEventListener('change', function (e) {
      renderPay();
      if (e.target.type === 'checkbox') {
        e.target.closest('.check').classList.toggle('is-on', e.target.checked);
      }
    });

    payForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var valid = JSC.validate(payForm, [
        { id: 'pName', label: 'Name on the account', required: true },
        { id: 'pEmail', label: 'Email for the receipt', required: true, type: 'email' }
      ]);
      if (!valid) {
        JSC.status(payStatus, 'Add your name and a valid email so we can send the receipt.', 'err');
        return;
      }
      steps.forEach(function (s) { s.classList.add('is-on'); });
      var order = payOrder();
      JSC.mailto('Website order — ' + JSC.money(order.total) + ' due today', paySummary());
      JSC.status(payStatus,
        'Order ready. Your email app is opening — send it and we will reply with a secure payment link for ' +
        JSC.money(order.total) + '. Prefer to pay by phone? Call ' + JSC.phone + '.',
        'ok');
    });

    document.getElementById('paySummaryCopy').addEventListener('click', function () {
      JSC.copy(paySummary()).then(function () {
        JSC.status(payStatus, 'Order summary copied to your clipboard.', 'ok');
      }).catch(function () {
        JSC.status(payStatus, 'Could not reach the clipboard. Call ' + JSC.phone + ' and we will take the order.', 'err');
      });
    });

    renderPay();
  }

  /* --------------------------------------------------- agent tabs */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.agent-tabs button'));
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      document.getElementById('panelEst').classList.toggle('is-active', tab.dataset.agent === 'est');
      document.getElementById('panelPay').classList.toggle('is-active', tab.dataset.agent === 'pay');
    });
  });

  /* checkbox card styling everywhere */
  document.querySelectorAll('.check input[type="checkbox"]').forEach(function (box) {
    var sync = function () { box.closest('.check').classList.toggle('is-on', box.checked); };
    box.addEventListener('change', sync);
    sync();
  });
})();
