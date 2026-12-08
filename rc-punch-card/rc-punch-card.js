const EXTENSION_TAG = 'rc-punch-card';

// ─── Store configuration ─────────────────────────────────────────────────────

// reward milestones were added in SDK 2.12.0. Older versions don't have recharge.rewardMilestones.
const SDK_URL = 'https://static.rechargecdn.com/assets/storefront/recharge-client-2.12.0.min.js';
const STORE_IDENTIFIER = 'YOUR_STORE_IDENTIFIER'; // CUSTOMIZE: Shopify domain, e.g. your-store.myshopify.com
const STOREFRONT_ACCESS_TOKEN = 'YOUR_STOREFRONT_ACCESS_TOKEN'; // CUSTOMIZE: storefront access token (starts with strfnt)

// CUSTOMIZE: ID of the rewards flow that contains the punch card. The SDK can't look this up,
// so it has to be set here by hand.
const FLOW_ID = 'YOUR_FLOW_ID'; // e.g. 123456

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

const BRAND_NAME = 'Your Store Name'; // BRAND: small line above the title ('' to hide)
const PROGRAM_TITLE = 'Rewards'; // BRAND: card title ('' to use the punch card name from Recharge)
const LOGO_URL = ''; // BRAND: URL of a square logo image, shown in a circle ('' for no logo)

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
    if (!/^\d+$/.test(String(FLOW_ID))) {
      console.warn(`[${EXTENSION_TAG}] Set FLOW_ID to the ID of your rewards flow.`);
      return;
    }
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
    const logo = LOGO_URL ? `<div class="rcpc-logo"><img src="${e(LOGO_URL)}" alt=""></div>` : '';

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

if (!customElements.get(EXTENSION_TAG)) {
  customElements.define(EXTENSION_TAG, PunchCardExtension);
}
export default PunchCardExtension;
