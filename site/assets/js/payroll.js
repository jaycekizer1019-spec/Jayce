/* ==========================================================================
   Jace Site Commerce — Payroll Agent

   Estimates a single paycheck and the employer's true cost of that run,
   using 2026 figures (see README for sources):

     Federal income tax  IRS percentage method on annualized wages
                         2026 brackets; standard deduction $16,100 single /
                         $32,200 married filing jointly / $24,150 head of
                         household. W-4 Step 2 halves the deduction and the
                         bracket widths.
     Social Security     6.2% employee + 6.2% employer on the first $184,500
     Medicare            1.45% each side, no cap, plus 0.9% employee-only
                         above $200,000 of YTD wages
     FUTA                6.0% less the 5.4% state credit = 0.6% employer-only
                         on the first $7,000
     WA PFML             1.13% of gross to the Social Security cap; employee
                         71.43% / employer 28.57%; employers under 50 staff
                         owe no employer share
     WA Cares            0.58% of gross, employee-paid, no cap
     WA SUI              employer-only on the first $78,200 at your rate
     Washington has no state income tax.

   Section 125 health premiums are exempt from both income tax and FICA;
   traditional 401(k) deferrals reduce income-tax wages only.
   ========================================================================== */
(function () {
  'use strict';

  var panel = document.getElementById('panelPay');
  if (!panel) return;

  var JSC = window.JSC;

  var TAX_2026 = {
    ssRate: 0.062,
    ssWageBase: 184500,
    medicareRate: 0.0145,
    addlMedicareRate: 0.009,
    addlMedicareThreshold: 200000,
    futaRate: 0.006,
    futaWageBase: 7000,
    wa: {
      pfmlRate: 0.0113,
      pfmlEmployeeShare: 0.7143,
      pfmlEmployerShare: 0.2857,
      cares: 0.0058,
      suiWageBase: 78200
    },
    standardDeduction: { single: 16100, mfj: 32200, hoh: 24150 },
    brackets: {
      single: [
        [12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24],
        [256225, 0.32], [640600, 0.35], [Infinity, 0.37]
      ],
      mfj: [
        [24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24],
        [512450, 0.32], [768700, 0.35], [Infinity, 0.37]
      ],
      hoh: [
        [17700, 0.10], [67450, 0.12], [105700, 0.22], [201775, 0.24],
        [256225, 0.32], [640600, 0.35], [Infinity, 0.37]
      ]
    }
  };

  var el = {};
  ['rPayType', 'rFreq', 'rState', 'rRate', 'rHours', 'rOt', 'rSalary', 'rBonus',
   'rFiling', 'rDependents', 'rExtra', 'r401k', 'rHealth', 'rYtd', 'rSui',
   'rSize', 'rStateRate', 'rMulti', 'rHourlyRow', 'rSalaryRow', 'rStateRateWrap',
   'rNet', 'rNetSub', 'rGross', 'rTaxes', 'rRate2', 'rEmployeeLines',
   'rEmployerLines', 'rAnnual', 'rBurden', 'rTrueHourly', 'rNotes', 'rCopy', 'rStatus'
  ].forEach(function (id) { el[id] = document.getElementById(id); });

  /* progressive tax on an annual taxable amount */
  function bracketTax(taxable, table, halve) {
    if (taxable <= 0) return 0;
    var tax = 0;
    var previous = 0;
    for (var i = 0; i < table.length; i++) {
      var ceiling = table[i][0] === Infinity ? Infinity : (halve ? table[i][0] / 2 : table[i][0]);
      var rate = table[i][1];
      if (taxable > previous) {
        tax += (Math.min(taxable, ceiling) - previous) * rate;
      }
      if (taxable <= ceiling) break;
      previous = ceiling;
    }
    return tax;
  }

  function compute() {
    var periods = parseFloat(el.rFreq.value) || 26;
    var isHourly = el.rPayType.value === 'hourly';
    var filing = el.rFiling.value;
    var isWA = el.rState.value === 'WA';
    var step2 = el.rMulti.checked;

    /* ---------------------------------------------------------- gross */
    var regularPay = 0, otPay = 0, bonus = 0, hoursWorked;

    if (isHourly) {
      var rate = JSC.num(el.rRate, 0);
      var hours = JSC.num(el.rHours, 0);
      var otHours = JSC.num(el.rOt, 0);
      regularPay = rate * hours;
      otPay = rate * 1.5 * otHours;
      hoursWorked = hours + otHours;
    } else {
      regularPay = JSC.num(el.rSalary, 0) / periods;
      bonus = JSC.num(el.rBonus, 0);
      hoursWorked = 2080 / periods;
    }

    var gross = regularPay + otPay + bonus;

    /* --------------------------------------------------- deductions */
    var health = Math.min(JSC.num(el.rHealth, 0), gross);
    var deferralPct = Math.min(JSC.num(el.r401k, 0), 90) / 100;
    var deferral = Math.min(gross * deferralPct, Math.max(0, gross - health));

    var ficaWages = Math.max(0, gross - health);            // §125 exempt from FICA
    var fedWages = Math.max(0, gross - health - deferral);  // 401(k) also pre-tax for FIT

    /* --------------------------------------- federal income tax (FIT) */
    var deduction = TAX_2026.standardDeduction[filing] * (step2 ? 0.5 : 1);
    var annualWages = fedWages * periods;
    var annualTaxable = Math.max(0, annualWages - deduction);
    var annualTax = bracketTax(annualTaxable, TAX_2026.brackets[filing], step2);
    annualTax = Math.max(0, annualTax - JSC.num(el.rDependents, 0));
    var fit = Math.max(0, annualTax / periods) + JSC.num(el.rExtra, 0);

    /* ------------------------------------------------------- FICA */
    var ytd = JSC.num(el.rYtd, 0);
    var ssRemaining = Math.max(0, TAX_2026.ssWageBase - ytd);
    var ssWages = Math.min(ficaWages, ssRemaining);
    var ss = ssWages * TAX_2026.ssRate;

    var medicare = ficaWages * TAX_2026.medicareRate;
    var addlBase = Math.max(0, (ytd + ficaWages) - TAX_2026.addlMedicareThreshold)
                 - Math.max(0, ytd - TAX_2026.addlMedicareThreshold);
    var addlMedicare = Math.max(0, Math.min(addlBase, ficaWages)) * TAX_2026.addlMedicareRate;

    /* ------------------------------------------------- state layer */
    var stateTax = 0, pfmlEmployee = 0, pfmlEmployer = 0, cares = 0, sui = 0;
    var suiRate = Math.min(JSC.num(el.rSui, 0), 15) / 100;

    if (isWA) {
      var pfmlWages = Math.min(gross, ssRemaining);
      var pfmlTotal = pfmlWages * TAX_2026.wa.pfmlRate;
      pfmlEmployee = pfmlTotal * TAX_2026.wa.pfmlEmployeeShare;
      pfmlEmployer = el.rSize.value === 'small' ? 0 : pfmlTotal * TAX_2026.wa.pfmlEmployerShare;
      cares = gross * TAX_2026.wa.cares;

      var suiRemaining = Math.max(0, TAX_2026.wa.suiWageBase - ytd);
      sui = Math.min(gross, suiRemaining) * suiRate;
    } else {
      stateTax = fedWages * (Math.min(JSC.num(el.rStateRate, 0), 15) / 100);
      /* other states: no published wage base here, so SUI uses the FUTA base */
      var otherSuiRemaining = Math.max(0, TAX_2026.futaWageBase - ytd);
      sui = Math.min(gross, otherSuiRemaining) * suiRate;
    }

    /* ------------------------------------------------- employer side */
    var futaRemaining = Math.max(0, TAX_2026.futaWageBase - ytd);
    var futa = Math.min(ficaWages, futaRemaining) * TAX_2026.futaRate;
    var employerSs = ssWages * TAX_2026.ssRate;
    var employerMedicare = ficaWages * TAX_2026.medicareRate;

    var employeeTaxes = fit + ss + medicare + addlMedicare + stateTax + pfmlEmployee + cares;
    var employeeDeductions = health + deferral;
    var net = gross - employeeTaxes - employeeDeductions;

    var employerTaxes = employerSs + employerMedicare + futa + sui + pfmlEmployer;
    var employerCost = gross + employerTaxes;

    return {
      periods: periods, isWA: isWA, isHourly: isHourly, hoursWorked: hoursWorked,
      regularPay: regularPay, otPay: otPay, bonus: bonus, gross: gross,
      health: health, deferral: deferral,
      fit: fit, ss: ss, medicare: medicare, addlMedicare: addlMedicare,
      stateTax: stateTax, pfmlEmployee: pfmlEmployee, cares: cares,
      employeeTaxes: employeeTaxes, employeeDeductions: employeeDeductions, net: net,
      employerSs: employerSs, employerMedicare: employerMedicare, futa: futa,
      sui: sui, pfmlEmployer: pfmlEmployer,
      employerTaxes: employerTaxes, employerCost: employerCost,
      ssCapped: ssWages < ficaWages,
      futaDone: futaRemaining <= 0
    };
  }

  function row(label, amount, cls) {
    return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + label + '</td><td>' +
      JSC.money(amount) + '</td></tr>';
  }

  function render() {
    var isHourly = el.rPayType.value === 'hourly';
    el.rHourlyRow.hidden = !isHourly;
    el.rSalaryRow.hidden = isHourly;
    el.rStateRateWrap.hidden = el.rState.value === 'WA';

    var r = compute();

    /* headline */
    el.rNet.textContent = JSC.money(r.net);
    el.rNetSub.textContent = r.gross > 0
      ? 'from ' + JSC.money(r.gross) + ' gross · ' +
        (r.periods === 52 ? 'weekly' : r.periods === 26 ? 'biweekly' :
         r.periods === 24 ? 'semi-monthly' : 'monthly') + ' · ' +
        JSC.money(r.net * r.periods, 0) + ' a year'
      : 'Enter a pay rate to begin.';

    el.rGross.textContent = JSC.money(r.gross, 0);
    el.rTaxes.textContent = JSC.money(r.employeeTaxes, 0);
    el.rRate2.textContent = r.gross > 0 ? Math.round((r.net / r.gross) * 100) + '%' : '—';

    /* employee ledger */
    var emp = '';
    emp += row(r.isHourly ? 'Regular pay' : 'Salary', r.regularPay);
    if (r.otPay > 0) emp += row('Overtime (1.5&times;)', r.otPay);
    if (r.bonus > 0) emp += row('Bonus', r.bonus);
    emp += row('<b>Gross pay</b>', r.gross, 'is-total');
    if (r.health > 0) emp += row('Health premium (pre-tax)', -r.health);
    if (r.deferral > 0) emp += row('401(k) deferral', -r.deferral);
    emp += row('Federal income tax', -r.fit);
    emp += row('Social Security (6.2%)', -r.ss);
    emp += row('Medicare (1.45%)', -r.medicare);
    if (r.addlMedicare > 0) emp += row('Additional Medicare (0.9%)', -r.addlMedicare);
    if (r.isWA) {
      emp += row('WA Paid Family &amp; Medical Leave', -r.pfmlEmployee);
      emp += row('WA Cares (0.58%)', -r.cares);
    } else if (r.stateTax > 0) {
      emp += row('State income tax', -r.stateTax);
    }
    emp += row('<b>Net pay</b>', r.net, 'is-total');
    el.rEmployeeLines.innerHTML = emp;

    /* employer ledger */
    var er = '';
    er += row('Gross wages', r.gross);
    er += row('Social Security match', r.employerSs);
    er += row('Medicare match', r.employerMedicare);
    er += row('FUTA (0.6% to $7,000)', r.futa);
    er += row(r.isWA ? 'WA unemployment (SUI)' : 'State unemployment (SUI)', r.sui);
    if (r.isWA) er += row('WA PFML employer share', r.pfmlEmployer);
    er += row('<b>Total cost of this run</b>', r.employerCost, 'is-total');
    el.rEmployerLines.innerHTML = er;

    el.rAnnual.textContent = JSC.money(r.employerCost * r.periods, 0);
    el.rBurden.textContent = r.gross > 0
      ? (r.employerTaxes / r.gross * 100).toFixed(1) + '%' : '—';
    el.rTrueHourly.textContent = r.hoursWorked > 0
      ? JSC.money(r.employerCost / r.hoursWorked) : '—';

    /* contextual notes */
    var notes = [];
    if (r.ssCapped) notes.push('This employee has passed the $184,500 Social Security wage base — only part of this run is subject to the 6.2%.');
    if (r.futaDone) notes.push('FUTA is already satisfied for the year; the first $7,000 of wages has been paid.');
    if (r.addlMedicare > 0) notes.push('The 0.9% Additional Medicare tax has kicked in above $200,000 of YTD wages. It is employee-only — the employer does not match it.');
    if (r.isWA && el.rSize.value === 'small') notes.push('With fewer than 50 employees you owe no employer share of Paid Family & Medical Leave, but you still collect and remit the employee premium.');
    if (r.isWA) notes.push('Washington has no state income tax, so the employee keeps a noticeably larger share than in most states.');
    if (r.deferral > 0) notes.push('401(k) deferrals lower income tax now but are still fully subject to Social Security and Medicare.');
    if (!notes.length) notes.push('Enter year-to-date wages to model wage-base cutoffs for Social Security, FUTA and unemployment.');
    el.rNotes.innerHTML = notes.join(' ');
  }

  function stub() {
    var r = compute();
    var pad = function (label) { return (label + '                          ').slice(0, 30); };
    var lines = [
      'Jace Site Commerce — payroll estimate (2026 rates)',
      '',
      'Pay frequency:  ' + (r.periods === 52 ? 'Weekly' : r.periods === 26 ? 'Biweekly' :
                            r.periods === 24 ? 'Semi-monthly' : 'Monthly'),
      'Work state:     ' + (r.isWA ? 'Washington' : 'Other'),
      '',
      'EMPLOYEE',
      pad('  Gross pay') + JSC.money(r.gross)
    ];
    if (r.health) lines.push(pad('  Health premium') + '-' + JSC.money(r.health));
    if (r.deferral) lines.push(pad('  401(k)') + '-' + JSC.money(r.deferral));
    lines.push(pad('  Federal income tax') + '-' + JSC.money(r.fit));
    lines.push(pad('  Social Security') + '-' + JSC.money(r.ss));
    lines.push(pad('  Medicare') + '-' + JSC.money(r.medicare + r.addlMedicare));
    if (r.isWA) {
      lines.push(pad('  WA PFML') + '-' + JSC.money(r.pfmlEmployee));
      lines.push(pad('  WA Cares') + '-' + JSC.money(r.cares));
    } else if (r.stateTax) {
      lines.push(pad('  State income tax') + '-' + JSC.money(r.stateTax));
    }
    lines.push(pad('  NET PAY') + JSC.money(r.net));
    lines.push('');
    lines.push('EMPLOYER');
    lines.push(pad('  Social Security match') + JSC.money(r.employerSs));
    lines.push(pad('  Medicare match') + JSC.money(r.employerMedicare));
    lines.push(pad('  FUTA') + JSC.money(r.futa));
    lines.push(pad('  SUI') + JSC.money(r.sui));
    if (r.isWA) lines.push(pad('  WA PFML employer share') + JSC.money(r.pfmlEmployer));
    lines.push(pad('  TOTAL COST OF RUN') + JSC.money(r.employerCost));
    lines.push(pad('  Burden rate') + (r.gross > 0 ? (r.employerTaxes / r.gross * 100).toFixed(1) + '%' : '—'));
    lines.push('');
    lines.push('Estimate for planning only — not filed tax advice.');
    lines.push('Jace Site Commerce · ' + JSC.phone + ' · ' + JSC.email);
    return lines.join('\n');
  }

  panel.addEventListener('input', render);
  panel.addEventListener('change', render);

  el.rCopy.addEventListener('click', function () {
    JSC.copy(stub()).then(function () {
      JSC.status(el.rStatus, 'Pay stub copied to your clipboard.', 'ok');
    }).catch(function () {
      JSC.status(el.rStatus, 'Could not reach the clipboard on this browser.', 'err');
    });
  });

  render();
})();
