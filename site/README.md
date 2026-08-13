# Jace Site Commerce

A 4K-ready CRM website built as a six-slide deck. No build step, no dependencies,
no external network calls — open `index.html` and it runs.

```
site/
  index.html
  assets/
    css/styles.css
    js/app.js          shared UI, contact form, payment agent
    js/estimator.js    estimator agent
    js/payroll.js      payroll agent
    js/fax.js          fax directory
    img/hero-*.svg     six hero background images
```

**To view it:** open `site/index.html` in a browser, or serve the folder
(`npx serve site`, `python3 -m http.server` from inside `site/`). Everything works
from `file://` too — the scripts are classic scripts, not ES modules, for exactly
that reason.

## The six slides

| # | Slide | What it does |
|---|-------|--------------|
| 01 | Home | The pitch: websites for small companies seeking higher attention, plus payroll systems, estimator systems, and the marketing agency growth guarantee |
| 02 | Contact | Phone (253) 266-7238, email jaycekizer1019@gmail.com, hours, and a validated question form |
| 03 | Payment agent | $499 flat build fee + $99/month, with a live order total, prepay terms and a rush option |
| 04 | Estimator & payroll agents | Two working calculators (see below) |
| 05 | Fax list | Searchable, sortable directory with categories, CSV export and local saving |
| 06 | Overview | A map of the whole build and the closing call to action |

Navigate with the top bar, the dot rail on the right, or the arrow / page keys.

## Design notes

Type, spacing and container widths are fluid (`clamp()` against `vw`), and the
container maxes out at 2560px so a 3840px screen keeps real margins instead of
one long line of text. Every slide fits a 3840×2160 viewport without scrolling;
below that the deck scrolls normally (scroll-snap is `proximity`, never `mandatory`,
so it does not fight the user).

The hero backgrounds are hand-authored SVG — gradients, meshes and line art at a
3840×2160 viewBox. They stay crisp at any resolution, weigh a few KB each, and
need no CDN. A scrim layer sits between each image and its content so text
contrast holds regardless of what is behind it.

Also handled: reduced-motion, a print stylesheet, keyboard focus rings, a skip
link, `aria` wiring on the tabs and rail, and no horizontal overflow from 390px
to 3840px.

## The estimator agent

Prices a project from type, page count, design tier, SKU count, eight optional
features, timeline and contingency. It outputs a low/likely/high market range,
a line-item breakdown, build hours and calendar days, then puts our flat fee
beside the market number and shows the difference.

## The payroll agent

Estimates one paycheck and the employer's true cost of that run.

- Hourly (with 1.5× overtime) or salary, weekly through monthly
- Federal income tax via the IRS percentage method on annualized wages, 2026
  brackets and standard deductions; W-4 Step 2 halves the deduction and the
  bracket widths; dependent credits and extra withholding supported
- Section 125 health premiums reduce both income-tax and FICA wages;
  traditional 401(k) deferrals reduce income-tax wages only
- YTD wages drive the Social Security, FUTA and unemployment wage-base cutoffs
- Washington preset (no state income tax, PFML, WA Cares, SUI) or a flat
  state-rate fallback for other states
- Employer ledger, annualized cost, burden rate and true hourly cost

### 2026 figures used

| Item | Value |
|------|-------|
| Social Security | 6.2% each side, wage base $184,500 |
| Medicare | 1.45% each side, no cap; +0.9% employee-only above $200,000 |
| FUTA | 0.6% after the 5.4% state credit, first $7,000 |
| Standard deduction | $16,100 single · $32,200 MFJ · $24,150 HOH |
| Brackets | 10/12/22/24/32/35/37%, IRS 2026 inflation-adjusted thresholds |
| WA PFML | 1.13% of wages to the SS cap; employee 71.43% / employer 28.57%; no employer share under 50 staff |
| WA Cares | 0.58%, employee-paid, no cap |
| WA SUI | employer-only, wage base $78,200 |

Market benchmarks behind the estimator: most professional small-business builds
land between $3,000 and $15,000; additional pages run $50–$200 each for pages
6–15 and $100–$500 each above 16; SEO retainers run $500–$2,500+ per month.

**Sources**

- [ESD — WA Paid Family & Medical Leave 2026 premium rate](https://esd.wa.gov/about-us/news-release/2025/paid-family-medical-leave-premium-rate-increases-113-2026)
- [Washington State Payroll Tax Guide 2026 — Deel](https://www.deel.com/blog/us-payroll-tax-guide-washington/)
- [2026 Payroll Tax Guide: Social Security wage bases & FICA rates — BSI](https://bsi.com/2026-payroll-tax-rates-updated-social-security-wage-bases-and-fica-rates/)
- [2026 Tax Brackets and Federal Income Tax Rates — Tax Foundation](https://taxfoundation.org/data/all/federal/2026-tax-brackets/)
- [IRS tax inflation adjustments for tax year 2026](https://www.irs.gov/newsroom/irs-releases-tax-inflation-adjustments-for-tax-year-2026-including-amendments-from-the-one-big-beautiful-bill)
- [How much does a small business website cost? — Elementor](https://elementor.com/blog/how-much-does-a-small-business-website-cost/)
- [Website development cost 2026 — Digital Applied](https://www.digitalapplied.com/blog/website-development-cost-2026-complete-pricing-data)
- [SEO pricing guide 2026 — ALM Corp](https://almcorp.com/blog/seo-pricing-guide-2026-how-much-does-seo-really-cost/)

The tax constants live in one object at the top of `assets/js/payroll.js`
(`TAX_2026`). Refresh them each January.

## What is static, and what would need a backend

This is a front-end. Three things are deliberately honest about that:

- **The contact form** builds a formatted message and opens the visitor's mail
  client addressed to jaycekizer1019@gmail.com. Nothing is stored or posted. The
  "copy to clipboard" button is the fallback. To collect submissions server-side,
  replace the `JSC.mailto(...)` call in `app.js` with a `fetch` to your endpoint.
- **The payment agent** computes and formats the order, but never touches card
  data — the page has no card fields at all. Wiring a real processor means
  creating a Checkout Session server-side and redirecting to it from the submit
  handler; the order object is already shaped for that.
- **The fax list** persists to `localStorage`, so it is per-browser. CSV export
  is the way out.

The seeded fax rows use the 555-01xx range, which is reserved for examples and
never routes to a real line. They are placeholders to be replaced with real
numbers.
