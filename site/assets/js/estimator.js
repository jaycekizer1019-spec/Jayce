/* ==========================================================================
   Jace Site Commerce — Estimator Agent

   Prices a web project against 2026 market rates, then puts our flat fee
   next to it. Benchmarks used (see README for sources):
     · most professional small-business builds land between $3,000 and $15,000
     · template-based brochure sites: $3,000–$8,000 freelance, $8,000–$15,000 agency
     · additional pages: $50–$200 each for pages 6–15, $100–$500 each for 16+
     · e-commerce and complex builds routinely exceed $10,000
     · SEO retainers: $500–$2,500+/mo typical, $1,500–$5,000/mo for a serious campaign
   ========================================================================== */
(function () {
  'use strict';

  var panel = document.getElementById('panelEst');
  if (!panel) return;

  var JSC = window.JSC;

  var BUILD_FEE = 499;
  var MONTHLY = 99;
  var RUSH_FEE = 199;
  var BLENDED_RATE = 125;          // market blended $/hour for design + build

  /* base scope by project type: market build cost and pages already covered */
  var TYPES = {
    brochure: { label: 'Brochure site',        base: 3200,  included: 5,  hoursBase: 26 },
    business: { label: 'Business site',        base: 5400,  included: 6,  hoursBase: 44 },
    ecom:     { label: 'E-commerce store',     base: 10500, included: 8,  hoursBase: 86 },
    app:      { label: 'Web app / portal',     base: 17000, included: 6,  hoursBase: 140 }
  };

  var FEATURES = {
    booking:  { label: 'Online booking &amp; scheduling',   cost: 1200, hours: 10 },
    payments: { label: 'Payments &amp; invoicing',          cost: 1400, hours: 12 },
    blog:     { label: 'Blog / content hub',            cost: 700,  hours: 7 },
    crm:      { label: 'CRM integration',                cost: 950,  hours: 9 },
    portal:   { label: 'Customer login area',            cost: 2600, hours: 24 },
    lang:     { label: 'Second language build',          cost: 1500, hours: 12 },
    copy:     { label: 'Copywriting, all pages',         cost: 900,  hours: 10 },
    photo:    { label: 'Photo &amp; video shoot',           cost: 1300, hours: 8 }
  };

  var el = {
    type:      document.getElementById('eType'),
    pages:     document.getElementById('ePages'),
    design:    document.getElementById('eDesign'),
    products:  document.getElementById('eProducts'),
    seo:       document.getElementById('eSeo'),
    rush:      document.getElementById('eRush'),
    margin:    document.getElementById('eMargin'),
    lines:     document.getElementById('eLines'),
    low:       document.getElementById('eLow'),
    mid:       document.getElementById('eMid'),
    high:      document.getElementById('eHigh'),
    jace:      document.getElementById('eJacePrice'),
    jaceSub:   document.getElementById('eJaceSub'),
    save:      document.getElementById('eSave'),
    saveBar:   document.getElementById('eSaveBar'),
    saveNote:  document.getElementById('eSaveNote'),
    hours:     document.getElementById('eHours'),
    days:      document.getElementById('eDays'),
    year1:     document.getElementById('eYear1'),
    send:      document.getElementById('eSend'),
    status:    document.getElementById('eStatus')
  };

  function pageCost(extraPages) {
    /* pages 6–15 bill at ~$125 each, 16+ at ~$300 each */
    var cost = 0;
    var tierOne = Math.max(0, Math.min(extraPages, 10));
    var tierTwo = Math.max(0, extraPages - 10);
    cost += tierOne * 125;
    cost += tierTwo * 300;
    return cost;
  }

  function compute() {
    var type = TYPES[el.type.value] || TYPES.business;
    var pages = Math.max(1, Math.round(JSC.num(el.pages, 1)));
    var design = parseFloat(el.design.value) || 1;
    var rush = parseFloat(el.rush.value) || 1;
    var contingency = parseFloat(el.margin.value) || 0;
    var seoMonthly = parseFloat(el.seo.value) || 0;
    var products = Math.max(0, Math.round(JSC.num(el.products, 0)));

    var items = [];
    var hours = type.hoursBase;

    items.push({ label: type.label + ' — base build', amount: type.base });

    var extraPages = Math.max(0, pages - type.included);
    if (extraPages > 0) {
      var pc = pageCost(extraPages);
      items.push({ label: extraPages + ' additional page' + (extraPages === 1 ? '' : 's'), amount: pc });
      hours += extraPages * 2.4;
    }

    if (products > 0 && (el.type.value === 'ecom' || el.type.value === 'app')) {
      /* catalog loading: first 50 SKUs at $6, the rest at $2.25 */
      var catalog = Math.min(products, 50) * 6 + Math.max(0, products - 50) * 2.25;
      items.push({ label: products.toLocaleString('en-US') + ' products loaded &amp; configured', amount: Math.round(catalog) });
      hours += Math.min(products, 50) * 0.06 + Math.max(0, products - 50) * 0.02;
    }

    Object.keys(FEATURES).forEach(function (key) {
      var box = panel.querySelector('[data-feat="' + key + '"]');
      if (box && box.checked) {
        items.push({ label: FEATURES[key].label, amount: FEATURES[key].cost });
        hours += FEATURES[key].hours;
      }
    });

    var subtotal = items.reduce(function (s, i) { return s + i.amount; }, 0);

    if (design !== 1) {
      var designAdd = Math.round(subtotal * (design - 1));
      items.push({ label: 'Design tier uplift', amount: designAdd });
      subtotal += designAdd;
      hours *= design;
    }

    if (rush !== 1) {
      var rushAdd = Math.round(subtotal * (rush - 1));
      items.push({ label: 'Compressed timeline surcharge', amount: rushAdd });
      subtotal += rushAdd;
    }

    if (contingency > 0) {
      var conAdd = Math.round(subtotal * contingency);
      items.push({ label: 'Contingency (' + Math.round(contingency * 100) + '%)', amount: conAdd });
      subtotal += conAdd;
    }

    var mid = Math.round(subtotal / 25) * 25;
    var low = Math.round(mid * 0.82 / 25) * 25;
    var high = Math.round(mid * 1.38 / 25) * 25;

    hours = Math.round(hours);
    var days = Math.max(5, Math.ceil(hours / 6 / (rush > 1.3 ? 2.2 : rush > 1.1 ? 1.6 : 1)));

    var jaceBuild = BUILD_FEE + (rush > 1.3 ? RUSH_FEE : 0);
    var savings = Math.max(0, mid - jaceBuild);
    var savingsPct = mid > 0 ? Math.min(100, (savings / mid) * 100) : 0;
    var year1 = jaceBuild + MONTHLY * 12 + seoMonthly * 12;

    return {
      typeLabel: type.label, pages: pages, items: items,
      low: low, mid: mid, high: high,
      hours: hours, days: days,
      jaceBuild: jaceBuild, savings: savings, savingsPct: savingsPct,
      seoMonthly: seoMonthly, year1: year1,
      rushed: rush > 1.3
    };
  }

  function render() {
    var r = compute();

    el.lines.innerHTML = r.items.map(function (i) {
      return '<tr><td>' + i.label + '</td><td>' + JSC.money(i.amount, 0) + '</td></tr>';
    }).join('') +
      '<tr class="is-total"><td>Market total</td><td>' + JSC.money(r.mid, 0) + '</td></tr>';

    el.low.textContent = JSC.money(r.low, 0);
    el.mid.textContent = JSC.money(r.mid, 0);
    el.high.textContent = JSC.money(r.high, 0);

    el.jace.textContent = JSC.money(r.jaceBuild, 0);
    el.jaceSub.textContent = r.rushed
      ? '$499 flat plus the $199 rush slot, then $99/mo — hosting, upkeep and unlimited reasonable edits'
      : 'plus $99/mo — hosting, upkeep and unlimited reasonable edits';

    el.save.textContent = JSC.money(r.savings, 0) + ' (' + Math.round(r.savingsPct) + '%)';
    el.saveBar.style.width = r.savingsPct.toFixed(1) + '%';
    el.saveNote.textContent =
      'A ' + r.pages + '-page ' + r.typeLabel.toLowerCase() + ' at market rate lands around ' +
      JSC.money(r.mid, 0) + '. We build it for ' + JSC.money(r.jaceBuild, 0) +
      ' and keep it running for ' + JSC.money(MONTHLY, 0) + ' a month.';

    el.hours.textContent = r.hours + ' hrs';
    el.days.textContent = r.days + ' days';
    el.year1.textContent = JSC.money(r.year1, 0);
  }

  function summary() {
    var r = compute();
    var lines = [
      'Jace Site Commerce — project estimate',
      '',
      'Project:   ' + r.typeLabel + ', ' + r.pages + ' pages',
      'Build time: about ' + r.hours + ' hours / ' + r.days + ' calendar days',
      '',
      'Market comparison'
    ];
    r.items.forEach(function (i) {
      lines.push('  ' + i.label.replace(/&amp;/g, '&') + ' — ' + JSC.money(i.amount, 0));
    });
    lines.push('  ------------------------------');
    lines.push('  Market range: ' + JSC.money(r.low, 0) + ' – ' + JSC.money(r.high, 0) +
               ' (likely ' + JSC.money(r.mid, 0) + ')');
    lines.push('');
    lines.push('Jace Site Commerce price');
    lines.push('  Build: ' + JSC.money(r.jaceBuild, 0) + ' flat');
    lines.push('  Monthly: ' + JSC.money(MONTHLY, 0) + ' — all edits and changes, hosting, and uptime');
    if (r.seoMonthly) lines.push('  Marketing plan: ' + JSC.money(r.seoMonthly, 0) + '/month');
    lines.push('  Year one total: ' + JSC.money(r.year1, 0));
    lines.push('  You save ' + JSC.money(r.savings, 0) + ' on the build alone.');
    lines.push('');
    lines.push('Questions: ' + JSC.phone + ' · ' + JSC.email);
    return lines.join('\n');
  }

  panel.addEventListener('input', render);
  panel.addEventListener('change', render);

  el.send.addEventListener('click', function () {
    JSC.mailto('Project estimate request', summary());
    JSC.status(el.status,
      'Your email app is opening with the full estimate attached to the message. We will confirm the scope and get you on the build calendar.',
      'ok');
  });

  render();
})();
