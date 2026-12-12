# Release: softer-fierce storefront and card inventory (Dec 12, 2026)

## Changes
- New shared storefront (`site/index.html`, `site/cards/index.html`, `site/app.js`, `site/style.css`):
  softer Be Fierce palette (rose, coral, butter, sage on cream; all text contrast >= 4.9:1),
  category tiles (Sports Cards live; T-shirts, Cutoff Shorts, Pajamas coming soon under Im A Daisy),
  product detail with front/back toggle, sold comp, specs, cart drawer (up to 5 cards), contact
  section (707-818-2526, P.O. Box 51, Eagle, Idaho).
- `backend/prod/handler.py`: cart checkout (1-5 ids, reserve-all-or-release, prices from the table only),
  free U.S. shipping option on the Stripe session, webhook and refund handling for multi-card sessions
  (old single-card metadata still works), richer public catalog fields. Staging handler unchanged.
- Six card records with cropped photos, eBay File Exchange CSV (`VerifyAdd` only), DynamoDB seed.
- Tests: 41 (was 9), covering cart validation, draft purchase blocking, rollback, free shipping,
  webhook duplicates/expiry, catalog fields, preview catalog safety, contact and shipping claims.

## Card inventory
| Card | Front | Back | Status |
|---|---|---|---|
| 2022 Onyx Vintage Kenneth Walker III auto VAKW | yes | yes | Complete; price needs confirmation (no sold comp) |
| 2023 Mosaic Jaxon Smith-Njigba Green Swirl auto #331 12/15 | yes (top edge cut off) | yes | Complete; exact sold comps |
| 2022 Finest Chas McCormick FA-CH Blue Refractor 016/150 | yes | yes | Complete; price needs confirmation (no sold comp) |
| 2023 Prizm Draft Picks Tyson Bagent #110 Purple Wave | yes | yes (edges cut off) | Complete; price needs confirmation (no sold comp) |
| 2017-18 Select Alessio Romagnoli #220 01/25 | no | yes | Draft: front needed |
| 2025 Prizm CWC Luis Suarez Global Graphs auto | yes | no | Draft: back needed |
| Slots 7-10 | - | - | No photos supplied |

## Go live (owner steps)
1. Merge the PR. GitHub deploys site files, images and the prod Lambda, then runs smoke tests.
2. Confirm prices, then seed and activate approved cards (see README).
3. Stripe test first: point `STRIPE_SECRET_ARN`/`STRIPE_WEBHOOK_SECRET_ARN` at test-mode secrets, buy with
   4242 4242 4242 4242, confirm the card turns `sold` and a duplicate webhook is a no-op.
4. Live: store the live secret key and live webhook signing secret in Secrets Manager
   (`keytouch/prod/stripe`), subscribe the live webhook to `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
   `checkout.session.expired`, `charge.refunded`; confirm Stripe Tax and shipping settings.

## Roll back
Revert the merge commit and merge the revert. The deploy restores previous files and publishes the
previous Lambda code (the deploy log prints the saved version number). New image files stay in S3 but
are unreferenced. Seeded table rows can be set back to `draft` (never deleted).
