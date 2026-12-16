# Punch card

tag: `rc-punch-card`

![](../screenshots/punch-card.png)

Shows a customer their progress through a rewards punch card: one circle per order, reward circles at each milestone, a progress bar, and a hint for the next reward. The milestone positions and the customer's progress come from Recharge, so the card follows the rewards flow.

## What it does

- Reads the punch card's milestones with `rewardMilestones.getRewardMilestones`
- Reads the customer's progress with `customer.getCustomer` and the `reward_milestone_progress` include
- Draws a circle for every order up to the last milestone, and punches the ones the customer has completed
- Marks the next reward with a `Next` badge and says how far away it is (`1 more order to your $10 cash back`)
- Builds the footer legend from the milestones
- Renders nothing if the flow has no active punch card or the request fails

## Requirements

- Rewards is enabled on the Recharge account.
- A rewards flow with a punch card exists, and the punch card is **active**.
- Recharge JavaScript SDK 2.12.0 or later. The extension loads it if the page has an older version.

## Configuration

| Setting | Description |
|---|---|
| `STORE_IDENTIFIER` | Shopify domain used to initialize the Recharge SDK, for example `your-store.myshopify.com`. No protocol or trailing slash. |
| `STOREFRONT_ACCESS_TOKEN` | Storefront access token used to initialize the Recharge SDK. It must be a **Storefront** type token (starts with `strfnt`). |
| `FLOW_ID` | ID of the rewards flow that contains the punch card. The SDK can't look it up, so you must set it by hand. |
| `REWARDS` | Wording for each milestone, lowest milestone first. See [Rewards](#rewards). |
| `BRAND_NAME`, `PROGRAM_TITLE` | Small line above the title, and the title. Leave `PROGRAM_TITLE` empty to use the punch card's name from Recharge. |
| `LOGO_URL` | URL of a square logo image, shown in a circle. Leave empty for no logo. |
| `COLORS` | Card background, text, accent (gold), and the text colour used on filled circles. |
| `CIRCLE_SIZE` | Largest circle diameter in px. Default `88`. Lower it to make the card shorter. |
| `DISPLAY_FONT`, `DISPLAY_FONT_URL` | Font stack for the title and numbers, and an optional stylesheet URL that loads it. |
| `CURRENCY_SYMBOL` | Used by spend-based punch cards. |
| `MAX_ORDER_SLOTS` | The most circles to draw one-per-order. Default `15`. |
| `COPY` | Short strings such as `Next` and the all-rewards-earned message. |
| `AFF_CSS` and `TW_CSS` | Paste the shared framework constants from [`css-constants.js`](../css-constants.js). |

Search the file for `// CUSTOMIZE:` and `// BRAND:` to find every store-specific value.

### Rewards

The SDK returns where each milestone sits (order 3, order 5, order 10) but not what the customer earns there, so the wording is set in `REWARDS`. Entries are matched to milestones by position: the first entry is the lowest milestone.

```js
const REWARDS = [
  { label: 'Cash back', detail: '$5 back', earned: '$5 earned', name: '$5 cash back', legend: '$5 back', style: 'gold', icon: '' },
  { label: 'Cash back', detail: '$10 back', earned: '$10 earned', name: '$10 cash back', legend: '$10 back', style: 'gold', icon: '' },
  { label: 'Surprise gift', detail: '', earned: 'Gift earned', name: 'surprise gift', legend: 'Surprise free gift', style: 'white', icon: 'gift' },
];
```

| Field | Where it shows |
|---|---|
| `label` | Small caps line inside the circle |
| `detail` | Line under the label before the reward is earned |
| `earned` | Line shown once the reward is earned |
| `name` | Progress hint: `1 more order to your <name>` |
| `legend` | Footer: `<legend> on order 3` |
| `style` | `gold` or `white` circle |
| `icon` | `gift`, or empty for none |

A milestone with no entry uses `DEFAULT_REWARD`. If you move a milestone in the flow, the card moves with it. If you add, remove, or change what a milestone gives, update `REWARDS`.

## How it works

On mount, the extension initializes the Recharge JavaScript SDK and logs the customer in. If the page's SDK is older than 2.12.0, the extension loads its own copy and keeps using that copy, so another extension loading an older SDK later can't replace it. It reuses a session another extension has already stored on `window`, but it never waits on another extension's login: an extension on an SDK older than 2.8.0 can't log in once the portal keeps the login token out of the URL.

It then makes two requests in parallel:

```js
recharge.rewardMilestones.getRewardMilestones(session, FLOW_ID);
recharge.customer.getCustomer(session, { include: ['reward_milestone_progress'] });
```

The punch card's `tracking_attribute` decides which fields are read:

| `tracking_attribute` | Milestone field | Progress field |
|---|---|---|
| `order_count` | `order_count_value` | `order_count` |
| `order_streak_count` | `order_streak_value` | `order_streak_count` |
| `total_order_value_in_store_currency` | `total_order_value_in_store_currency_value` | `total_order_value_in_store_currency` |

Milestones are sorted by that field, because the API does not guarantee their order. Progress is read from `customer.include.reward_milestone_progress[FLOW_ID]`. A customer with no progress on the flow has no entry there, and is shown at zero.

Progress does not reset after the last milestone. The counter keeps counting (`12 / 10 orders`), the bar stays full, and every circle stays punched.

### Layouts

- **One circle per order.** Used for order-count and order-streak cards whose last milestone is at or below `MAX_ORDER_SLOTS`.
- **One circle per milestone.** Used for spend-based cards, and for order-based cards with a last milestone above `MAX_ORDER_SLOTS`. The progress bar carries the detail between milestones.

The grid is five columns wide, and three columns when the card is narrower than 520px.

### When nothing is shown

The extension renders nothing, and logs a warning to the console, when:

- `FLOW_ID` is not set to a number
- the flow has no punch card (`getRewardMilestones` returns `null`)
- the punch card's status is `draft` or `inactive`
- either request fails

To see a draft punch card while you are building it, add the `preview` attribute: `<rc-punch-card preview></rc-punch-card>`. Remove it before making the extension visible to customers.

## Add it to the customer portal

1. Host `rc-punch-card.js` where it is accessible to the customer portal.
2. In Recharge, open **Storefront** > **Customer portal** > theme > **Home page** > **Customize**.
3. Add a **Custom extension** section and enter the hosted file URL.
4. Set the tag name to `rc-punch-card`.
5. Save, position the extension, and enable visibility for customers when ready.
