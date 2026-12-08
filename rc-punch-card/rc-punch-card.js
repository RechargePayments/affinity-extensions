const EXTENSION_TAG = 'rc-punch-card';

// ─── Store configuration ─────────────────────────────────────────────────────

// reward milestones were added in SDK 2.12.0. Older versions don't have recharge.rewardMilestones.
const SDK_URL = 'https://static.rechargecdn.com/assets/storefront/recharge-client-2.12.0.min.js';
const STORE_IDENTIFIER = 'YOUR_STORE_IDENTIFIER'; // CUSTOMIZE: Shopify domain, e.g. your-store.myshopify.com
const STOREFRONT_ACCESS_TOKEN = 'YOUR_STOREFRONT_ACCESS_TOKEN'; // CUSTOMIZE: storefront access token (starts with strfnt)

// CUSTOMIZE: ID of the rewards flow that contains the punch card. The SDK can't look this up,
// so it has to be set here by hand.
const FLOW_ID = 663673;

// ─── Rewards ─────────────────────────────────────────────────────────────────

// CUSTOMIZE: one entry per milestone, in order (lowest milestone first).
// The SDK tells us WHERE each milestone sits (order 3, order 5, ...) but not WHAT the reward is,
// so the wording lives here. Milestone positions are never hard-coded: change them in the flow
// and the card follows.
//
//   label   small caps line inside the circle
//   detail  line under the label before the reward is earned ('' to hide)
//   earned  line shown once the reward is earned
//   name    used in the progress hint: "1 more order to your <name>"
//   legend  used in the footer: "<legend> on order 3"
//   style   'gold' or 'white' circle
//   icon    'gift' or '' (shown above the number)
const REWARDS = [
  { label: 'Cash back', detail: '$5 back', earned: '$5 earned', name: '$5 cash back', legend: '$5 back', style: 'gold', icon: '' },
  { label: 'Cash back', detail: '$10 back', earned: '$10 earned', name: '$10 cash back', legend: '$10 back', style: 'gold', icon: '' },
  { label: 'Surprise gift', detail: '', earned: 'Gift earned', name: 'surprise gift', legend: 'Surprise free gift', style: 'white', icon: 'gift' },
];

// Used for any milestone that has no entry in REWARDS.
const DEFAULT_REWARD = { label: 'Reward', detail: '', earned: 'Earned', name: 'next reward', legend: 'Reward', style: 'gold', icon: '' };

// ─── Branding ────────────────────────────────────────────────────────────────

const BRAND_NAME = "Nick's Golf Hub"; // BRAND: small line above the title ('' to hide)
const PROGRAM_TITLE = 'Clubhouse Rewards'; // BRAND: card title ('' to use the punch card name from Recharge)
// BRAND: URL of a square logo image, shown in a circle. '' uses the sample logo embedded at the
// bottom of this file (SAMPLE_LOGO). 'none' hides the logo.
const LOGO_URL = '';

// BRAND: card colours.
const COLORS = {
  background: '#14372b', // card background
  text: '#ffffff', // text on the card background
  accent: '#d4af5a', // gold circles, progress bar, brand name
  ink: '#14372b', // text on gold and white circles
};

// BRAND: condensed display font for the title and numbers. If the portal doesn't already load it,
// set DISPLAY_FONT_URL to a stylesheet that does (e.g. a Google Fonts URL). Otherwise the stack falls back.
const DISPLAY_FONT = "'Oswald', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif";
const DISPLAY_FONT_URL = '';

const CIRCLE_SIZE = 88; // BRAND: largest circle diameter in px. Circles shrink below this on narrow cards.

const CURRENCY_SYMBOL = '$'; // CUSTOMIZE: only used by spend-based punch cards

// Order-based cards draw one circle per order up to the last milestone. Past this many orders
// (and for spend-based cards) the card draws one circle per milestone instead.
const MAX_ORDER_SLOTS = 15;

// CUSTOMIZE: copy.
const COPY = {
  next: 'Next',
  order: 'Order',
  orders: 'Orders',
  complete: "You've earned every reward",
};

// ─── SDK + session ───────────────────────────────────────────────────────────

const SDK_READY_TIMEOUT = 4500;
// Same session namespace as the other Affinity extensions so they share one login.
const SESSION_PROMISE_KEY = '__RechargePortalExtension2SessionPromiseV3';
const SESSION_KEY = 'RechargePortalExtension2SessionV3';
const APP_NAME = 'RechargePortalExtensions2';
const APP_VERSION = '2.4.3';

const sdkReady = () => !!window.recharge?.rewardMilestones?.getRewardMilestones;

function waitFor(check, timeout = SDK_READY_TIMEOUT, interval = 50) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const poll = () => {
      const value = check();
      if (value) resolve(value);
      else if (Date.now() - startedAt >= timeout) reject(new Error('Timed out waiting for the Recharge SDK.'));
      else window.setTimeout(poll, interval);
    };
    poll();
  });
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      waitFor(sdkReady).then(resolve).catch(reject);
      return;
    }
    const script = document.createElement('script');
    script.addEventListener('load', resolve, { once: true });
    script.addEventListener('error', () => reject(new Error(`Unable to load ${src}`)), { once: true });
    script.src = src;
    script.async = true;
    document.head.appendChild(script);
  });
}

async function initSdk() {
  await window.recharge.init({
    storeIdentifier: STORE_IDENTIFIER,
    storefrontAccessToken: STOREFRONT_ACCESS_TOKEN,
    appName: APP_NAME,
    appVersion: APP_VERSION,
    loginRetryFn: async () => {
      const session = await window.recharge.auth.loginCustomerPortal();
      window[SESSION_KEY] = session;
      return session;
    },
  });
}

async function getSession() {
  // Let another extension's login finish first, so we don't race it for window.recharge.
  if (window[SESSION_PROMISE_KEY]) {
    try { await window[SESSION_PROMISE_KEY]; } catch { /* we log in ourselves below */ }
  }

  // Another extension (or the portal) may have loaded an SDK older than 2.12.0.
  // Load the newer one and initialise it; the session from the older one stays valid.
  if (!sdkReady()) {
    await loadScriptOnce(SDK_URL);
    await initSdk();
  }

  if (window[SESSION_KEY]) return window[SESSION_KEY];

  if (!window[SESSION_PROMISE_KEY]) {
    window[SESSION_PROMISE_KEY] = (async () => {
      await initSdk();
      window[SESSION_KEY] = await window.recharge.auth.loginCustomerPortal();
      return window[SESSION_KEY];
    })().catch(error => {
      window[SESSION_PROMISE_KEY] = null;
      throw error;
    });
  }
  return window[SESSION_PROMISE_KEY];
}

// ─── Data model ──────────────────────────────────────────────────────────────

// For each tracking attribute: which field holds the milestone threshold, and which holds the customer's progress.
const TRACKING = {
  order_count: { threshold: 'order_count_value', progress: 'order_count', kind: 'order' },
  order_streak_count: { threshold: 'order_streak_value', progress: 'order_streak_count', kind: 'streak' },
  total_order_value_in_store_currency: {
    threshold: 'total_order_value_in_store_currency_value',
    progress: 'total_order_value_in_store_currency',
    kind: 'spend',
  },
};

// Turns the punch card + the customer's progress into what the card draws.
function buildModel(card, progress) {
  const tracking = TRACKING[card.tracking_attribute];
  if (!tracking) return null;

  // Milestones are not guaranteed to arrive sorted.
  const milestones = (card.milestones ?? [])
    .map(m => Number(m[tracking.threshold]))
    .filter(t => Number.isFinite(t) && t > 0)
    .sort((a, b) => a - b)
    .map((threshold, i) => ({ threshold, reward: { ...DEFAULT_REWARD, ...(REWARDS[i] ?? {}) } }));
  if (!milestones.length) return null;

  const max = milestones[milestones.length - 1].threshold;
  // A customer with no progress on this flow has no entry at all.
  const current = Math.max(0, Number(progress?.[tracking.progress] ?? 0) || 0);
  const next = milestones.find(m => current < m.threshold) ?? null;

  const perOrder = tracking.kind !== 'spend' && max <= MAX_ORDER_SLOTS && milestones.every(m => Number.isInteger(m.threshold));
  const slots = perOrder
    ? Array.from({ length: max }, (_, i) => {
        const n = i + 1;
        return { n, milestone: milestones.find(m => m.threshold === n) ?? null, punched: n <= current };
      })
    : milestones.map(m => ({ n: m.threshold, milestone: m, punched: current >= m.threshold }));

  // Progress does not reset after the last milestone: `current` keeps counting past `max`.
  return { name: card.name, kind: tracking.kind, perOrder, milestones, slots, max, current, next };
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const AFF_CSS = ``;
const TW_CSS = ``;

// Extension-specific styles. Prefixed with rcpc- to avoid collisions.
// Circle text is sized in cqw (percent of the circle's own width), so it scales with the circle.
const PUNCH_CSS = `
.rcpc-card {
  --rcpc-bg: ${COLORS.background}; --rcpc-text: ${COLORS.text}; --rcpc-accent: ${COLORS.accent}; --rcpc-ink: ${COLORS.ink};
  --rcpc-display: ${DISPLAY_FONT};
  container: rcpc / inline-size;
  position: relative; overflow: hidden; box-sizing: border-box;
  padding: clamp(18px, 4cqw, 36px); border-radius: 24px;
  background: var(--rcpc-bg); color: var(--rcpc-text);
  font-family: var(--recharge-typography-body-font-family, inherit); line-height: 1.3; text-align: left;
}
.rcpc-card *, .rcpc-card *::before { box-sizing: border-box; }
.rcpc-card::before {
  content: ''; position: absolute; top: -260px; right: -220px; width: 640px; height: 640px; border-radius: 50%;
  pointer-events: none;
  background: repeating-radial-gradient(circle, transparent 0 94px, color-mix(in srgb, var(--rcpc-text) 9%, transparent) 94px 96px);
}
.rcpc-header { position: relative; flex-wrap: wrap; }
.rcpc-logo {
  flex-shrink: 0; width: 76px; height: 76px; border-radius: 50%; overflow: hidden;
}
.rcpc-logo img { width: 100%; height: 100%; object-fit: cover; display: block; }
.rcpc-brand { margin: 0 0 4px; font: 600 14px/1.2 var(--rcpc-display); letter-spacing: 0.22em; text-transform: uppercase; color: var(--rcpc-accent); }
.rcpc-title { margin: 0; font: 700 clamp(26px, 5.4cqw, 46px)/1 var(--rcpc-display); letter-spacing: 0.01em; text-transform: uppercase; color: var(--rcpc-text); }
.rcpc-progress { flex: 1 1 100%; font-size: 14px; }
/* Wide card: a fixed narrow block beside the title, which never drops to its own row. Narrow card: full width below. */
@container rcpc (min-width: 520px) {
  .rcpc-header { flex-wrap: nowrap; }
  .rcpc-progress { flex: 0 0 170px; text-align: right; }
}
.rcpc-count { font: 600 15px/1 var(--rcpc-display); white-space: nowrap; opacity: 0.85; text-align: right; }
.rcpc-count strong { font-size: 24px; font-weight: 700; }
.rcpc-bar { height: 8px; margin: 8px 0; border-radius: 99px; overflow: hidden; background: color-mix(in srgb, var(--rcpc-text) 18%, transparent); }
.rcpc-bar span { display: block; height: 100%; border-radius: 99px; background: var(--rcpc-accent); transition: width 0.4s ease; }
.rcpc-hint { margin: 0; font-weight: 600; color: var(--rcpc-accent); }

.rcpc-slots {
  position: relative; list-style: none; margin: clamp(18px, 3.5cqw, 28px) 0 0; padding: 0;
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px 12px;
}
@container rcpc (min-width: 520px) { .rcpc-slots { grid-template-columns: repeat(5, 1fr); gap: 16px; } }
.rcpc-slot { container-type: inline-size; width: 100%; max-width: ${CIRCLE_SIZE}px; margin: 0 auto; padding: 0; }
.rcpc-circle {
  position: relative; width: 100%; aspect-ratio: 1; border-radius: 50%;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3cqw;
  border: 2px dashed color-mix(in srgb, var(--rcpc-text) 55%, transparent);
  color: var(--rcpc-text); text-align: center;
}
.rcpc-num { font: 700 36cqw/0.9 var(--rcpc-display); }
.rcpc-num.rcpc-long { font-size: 22cqw; }
.rcpc-label { font-size: clamp(8px, 9.5cqw, 13px); font-weight: 600; line-height: 1.1; letter-spacing: 0.12em; text-transform: uppercase; }
.rcpc-detail { font-size: clamp(9px, 11cqw, 15px); font-weight: 700; line-height: 1.1; }
.rcpc-circle svg { width: 20cqw; height: 20cqw; }

.rcpc-circle.rcpc-gold, .rcpc-circle.rcpc-white, .rcpc-circle.rcpc-punched { border: 0; color: var(--rcpc-ink); }
.rcpc-circle.rcpc-punched { background: var(--rcpc-text); }
.rcpc-circle.rcpc-gold { background: var(--rcpc-accent); box-shadow: 0 0 0 5px color-mix(in srgb, var(--rcpc-accent) 30%, transparent); }
.rcpc-circle.rcpc-white { background: var(--rcpc-text); box-shadow: 0 0 0 5px color-mix(in srgb, var(--rcpc-text) 25%, transparent); }
.rcpc-circle.rcpc-reward .rcpc-num { font-size: 30cqw; }
.rcpc-circle.rcpc-reward .rcpc-num.rcpc-long { font-size: 20cqw; }
.rcpc-circle.rcpc-white .rcpc-num { font-size: 22cqw; }
.rcpc-circle.rcpc-reward .rcpc-label { font-size: clamp(7px, 8.5cqw, 12px); letter-spacing: 0.08em; max-width: 84%; }
.rcpc-circle.rcpc-is-next { box-shadow: 0 0 0 4px var(--rcpc-bg), 0 0 0 7px color-mix(in srgb, var(--rcpc-accent) 60%, white); }
.rcpc-next {
  position: absolute; top: 0; left: 50%; transform: translate(-50%, -62%); padding: 2px 9px; border-radius: 99px;
  background: color-mix(in srgb, var(--rcpc-accent) 60%, white); color: var(--rcpc-ink);
  font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; white-space: nowrap;
}

.rcpc-legend {
  position: relative; list-style: none; margin: clamp(18px, 3.5cqw, 28px) 0 0; padding: 14px 0 0;
  display: flex; flex-wrap: wrap; gap: 8px 24px; font-size: 14px;
  border-top: 1px solid color-mix(in srgb, var(--rcpc-text) 20%, transparent);
}
.rcpc-legend li { display: flex; align-items: center; gap: 10px; margin: 0; padding: 0; }
.rcpc-dot { flex-shrink: 0; width: 13px; height: 13px; border-radius: 50%; background: var(--rcpc-accent); }
.rcpc-dot.rcpc-white { background: var(--rcpc-text); }
`;

const ICONS = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7H7.5a2.5 2.5 0 110-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 100-5C13 2 12 7 12 7z"/></svg>',
};

function injectStyle(id, css) {
  if (document.querySelector(`#${id}`)) return;
  const s = document.createElement('style');
  s.id = id;
  s.textContent = css;
  document.head.appendChild(s);
}

// ─── Component ───────────────────────────────────────────────────────────────

class PunchCardExtension extends HTMLElement {
  #model = null;
  #loadId = 0;

  connectedCallback() {
    // ID guards: shared styles are only injected once, however many extensions are on the page.
    injectStyle('aff-framework', AFF_CSS);
    injectStyle('tw-css', TW_CSS);
    injectStyle('rc-punch-card-css', PUNCH_CSS);

    if (DISPLAY_FONT_URL && !document.querySelector('#rc-punch-card-font')) {
      const link = document.createElement('link');
      link.id = 'rc-punch-card-font';
      link.rel = 'stylesheet';
      link.href = DISPLAY_FONT_URL;
      document.head.appendChild(link);
    }

    this._render();
    this._init();
  }

  async _init() {
    const loadId = ++this.#loadId;
    try {
      const session = await getSession();
      const rc = window.recharge;
      const [card, customer] = await Promise.all([
        rc.rewardMilestones.getRewardMilestones(session, FLOW_ID),
        rc.customer.getCustomer(session, { include: ['reward_milestone_progress'] }),
      ]);
      if (loadId !== this.#loadId) return; // a newer refresh() superseded this load

      // null = the flow has no punch card. Draft and inactive cards are returned too, so check the
      // status; add the `preview` attribute to the element to see a draft card while building.
      const visible = card && (card.status === 'active' || (card.status === 'draft' && this.hasAttribute('preview')));
      if (!visible) {
        console.warn(`[${EXTENSION_TAG}] No active punch card for flow ${FLOW_ID}.`, card);
        this.#model = null;
      } else {
        const progress = customer?.include?.reward_milestone_progress?.[String(FLOW_ID)];
        this.#model = buildModel(card, progress);
      }
    } catch (err) {
      if (loadId !== this.#loadId) return;
      console.warn(`[${EXTENSION_TAG}] Could not load the punch card.`, err);
      this.#model = null;
    }
    this._render();
  }

  _money(value) {
    const n = Number(value) || 0;
    return CURRENCY_SYMBOL + (Number.isInteger(n) ? String(n) : n.toFixed(2));
  }

  // "ORDER 3" on a per-order card, "5 ORDERS" or "$50" when each circle is a milestone.
  _caption(n) {
    const m = this.#model;
    if (m.kind === 'spend') return this._money(n);
    return m.perOrder ? `${COPY.order} ${n}` : `${n} ${n === 1 ? COPY.order : COPY.orders}`;
  }

  // "on order 3", "at $50 spent"
  _position(n) {
    const m = this.#model;
    if (m.kind === 'spend') return `at ${this._money(n)} spent`;
    if (m.kind === 'streak') return `at ${n} orders in a row`;
    return `on order ${n}`;
  }

  _countHtml() {
    const m = this.#model;
    if (m.kind === 'spend') return `<strong>${this._escapeHtml(this._money(m.current))}</strong> / ${this._escapeHtml(this._money(m.max))} spent`;
    return `<strong>${m.current}</strong> / ${m.max} ${m.kind === 'streak' ? 'orders in a row' : 'orders'}`;
  }

  _hint() {
    const m = this.#model;
    if (!m.next) return COPY.complete;
    const left = m.next.threshold - m.current;
    const amount = m.kind === 'spend' ? `${this._money(left)} more` : `${left} more ${left === 1 ? 'order' : 'orders'}`;
    return `${amount} to your ${m.next.reward.name}`;
  }

  _slotHtml(slot) {
    const m = this.#model;
    const e = s => this._escapeHtml(s);
    const reward = slot.milestone?.reward;
    const isNext = !!slot.milestone && slot.milestone === m.next;
    const display = m.kind === 'spend' ? this._money(slot.n) : String(slot.n);
    const numClass = `rcpc-num${display.length > 2 ? ' rcpc-long' : ''}`;

    let classes = 'rcpc-circle';
    let inner;
    let aria = this._caption(slot.n);

    if (reward) {
      classes += ` rcpc-reward rcpc-${reward.style === 'white' ? 'white' : 'gold'}`;
      if (slot.punched) {
        inner = `${ICONS.check}<span class="rcpc-label">${e(this._caption(slot.n))}</span><span class="rcpc-detail">${e(reward.earned)}</span>`;
        aria += `: ${reward.earned}`;
      } else {
        inner = `${ICONS[reward.icon] ?? ''}<span class="${numClass}">${e(display)}</span><span class="rcpc-label">${e(reward.label)}</span>${reward.detail ? `<span class="rcpc-detail">${e(reward.detail)}</span>` : ''}`;
        aria += `: ${reward.detail || reward.label}${isNext ? ' (next reward)' : ''}`;
      }
    } else if (slot.punched) {
      classes += ' rcpc-punched';
      inner = `${ICONS.check}<span class="rcpc-label">${e(this._caption(slot.n))}</span>`;
      aria += ': complete';
    } else {
      inner = `<span class="${numClass}">${e(display)}</span><span class="rcpc-label">${e(COPY.order)}</span>`;
    }

    if (isNext) classes += ' rcpc-is-next';
    return `
      <li class="rcpc-slot" aria-label="${e(aria)}">
        <div class="${classes}" aria-hidden="true">${isNext ? `<span class="rcpc-next">${e(COPY.next)}</span>` : ''}${inner}</div>
      </li>`;
  }

  // One footer entry per circle style: "$5 back on order 3 · $10 back on order 5"
  _legendHtml() {
    const groups = new Map();
    for (const ms of this.#model.milestones) {
      const style = ms.reward.style === 'white' ? 'white' : 'gold';
      if (!groups.has(style)) groups.set(style, []);
      groups.get(style).push(`${ms.reward.legend} ${this._position(ms.threshold)}`);
    }
    return [...groups]
      .map(([style, items]) => `<li><span class="rcpc-dot rcpc-${style}"></span>${this._escapeHtml(items.join(' · '))}</li>`)
      .join('');
  }

  _render() {
    const m = this.#model;
    // Render nothing while loading, on error, or when there is no active punch card.
    if (!m) { this.innerHTML = ''; return; }

    const e = s => this._escapeHtml(s);
    const title = PROGRAM_TITLE || m.name || '';
    const percent = Math.min(100, Math.round((m.current / m.max) * 100));
    const logo = LOGO_URL === 'none' ? '' : `<div class="rcpc-logo"><img src="${e(LOGO_URL || SAMPLE_LOGO)}" alt=""></div>`;

    this.innerHTML = `
      <section class="rcpc-card" aria-label="${e(title)}">
        <div class="rcpc-header tw:flex tw:items-center tw:justify-between tw:gap-4">
          <div class="tw:flex tw:items-center tw:gap-4 tw:min-w-0">
            ${logo}
            <div class="tw:min-w-0">
              ${BRAND_NAME ? `<p class="rcpc-brand">${e(BRAND_NAME)}</p>` : ''}
              <h2 class="rcpc-title">${e(title)}</h2>
            </div>
          </div>
          <div class="rcpc-progress">
            <div class="rcpc-count">${this._countHtml()}</div>
            <div class="rcpc-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${m.max}" aria-valuenow="${Math.min(m.current, m.max)}" aria-label="Progress to your rewards">
              <span style="width:${percent}%"></span>
            </div>
            <p class="rcpc-hint">${e(this._hint())}</p>
          </div>
        </div>
        <ol class="rcpc-slots">${m.slots.map(s => this._slotHtml(s)).join('')}</ol>
        <ul class="rcpc-legend">${this._legendHtml()}</ul>
      </section>
    `;
  }

  // Required by the portal — called when a configured event fires (e.g. after an order is processed).
  refresh() {
    this.style.display = '';
    this._init();
  }

  _escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  }
}

// Sample logo (PNG, 176px) used when LOGO_URL is empty. Set LOGO_URL to your own logo and delete this.
const SAMPLE_LOGO = 'data:image/png;base64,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';

if (!customElements.get(EXTENSION_TAG)) {
  customElements.define(EXTENSION_TAG, PunchCardExtension);
}
export default PunchCardExtension;
