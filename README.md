# keytouch.me

The keytouch.me storefront and API. GitHub holds the code and runs deployments. AWS serves the site
through CloudFront and S3. API Gateway, Lambda, DynamoDB, Secrets Manager, and Bedrock run the store, and
Stripe handles payments.

| Path | Contents |
|---|---|
| `site/` | Website files, with duplicates stored once |
| `backend/prod/` | Source for `keytouch-cards-prod-api` |
| `backend/staging/` | Source for the staging API |
| `deploy.json` | Maps files to S3 keys, content types, and cache settings |
| `infra/` | Deployment role |
| `data/inventory.json` | Card records, sold comps and eBay data (source of truth; all drafts) |
| `scripts/inventory.py` | Builds `site/catalog.json`, the eBay CSV and the DynamoDB seed |
| `photos/originals/` | Untouched card photos (not deployed) |
| `knowledge/library.json` | Maggie's store facts, with source and verification date; `scripts/build_knowledge.py` builds `backend/prod/knowledge_data.py` |
| `game/` | 3D game source (Vite + Three.js): Polly & Piper (`/polly/`) and Penny & Pigpool (`/penny/`); `npm run build` writes `site/polly/` and `site/penny/` and updates `deploy.json` |

- **Penny & Pigpool** (`/penny/`, source in `game/src/penny/`) is a foam-dart arcade game with four modes
  (Scope Challenge, AR-14 Rapid Popper, Six-Shot Popper, One-Shot Challenge) and a Solo Campaign. It uses no
  network calls: best scores and settings live only in the browser's localStorage (`kt.penny.*`). All models
  and sounds are built in code. Run `cd game && npm ci && npm test && npm run build`; open `/penny/?test=1`
  locally for the `window.__penny` test hooks.
- The bucket has "staging" in its name, but **it serves the live site**.
- `/` and `/cards/` share `site/app.js` and `site/style.css` (deploy.json maps `cards/app.js` and
  `cards/style.css` to them). Both pages show live cards from the production API with prices, plus
  "Coming soon" previews from `catalog.json`, which never carries prices.
- Checkout takes up to 5 cards. The browser sends only card ids; the Lambda reads every price from the
  table, reserves each card, and creates one Stripe Checkout Session with free U.S. shipping.
- To put cards on sale: confirm prices in `data/inventory.json`, run
  `python3 scripts/inventory.py seed --activate ID ...`, and write `data/dynamodb-seed.json` to the
  production table (`keytouch-cards-prod-Inventory-CVXMF8F8GGXK`, from the Lambda's TABLE_NAME) only with the owner's approval. Cards missing a photo side
  or a price cannot be activated.
- Sales tax uses Stripe Tax (`automatic_tax`), based on the buyer's shipping address and added on top of the
  price. Stripe only charges tax in states listed under Tax > Registrations in the Stripe Dashboard; with none,
  tax is $0. Each sold card records `paid_tax`.
- All sales are final (no returns). The policy is shown in bold on both pages, in the cart and on the Stripe page.
- Im A Daisy apparel (T-shirts, Cutoff Shorts, Pajamas) shows as coming soon until real products exist.
- `404.html` is ready for missing pages. To use it, set CloudFront to show it for 403 and 404
  errors. Make that change in the `awsrepo` Terraform on the computer that has its state.
- Stripe keys stay in AWS Secrets Manager. Never add them to this repository. The deployment role cannot
  read them.
- Existing AWS resources are managed by the Terraform in `alanray31/awsrepo` under `infra/terraform/`. Its
  state is stored locally, not in AWS. This repository deploys only site files and Lambda code.
- Copies of the original files and data are in `sites-archive-856551316572-us-east-1`, under
  `keytouch.me/2026-11-30/`. The Terraform for the archive is in `alanray31/be-fierce.com`.

## Maggie, the virtual assistant

Maggie answers shopper questions in the chat panel on `/` and `/cards/`, with suggested questions shoppers
can tap. The browser sends only the message. `POST /assistant` (`backend/prod/handler.py`) passes it to
`backend/prod/maggie.py`, which:

1. Answers card-number, password, prompt-injection and secret or internal questions itself, without
   calling the model.
2. Builds the system prompt from the knowledge library and the live catalog. Only listed cards are
   included, and drafts never are. If the catalog can't be read, Maggie is told not to state prices.
3. Calls Bedrock Converse. The model is `MAGGIE_MODEL_ID`, falling back to `BEDROCK_MODEL_ID`, with the
   default `amazon.nova-lite-v1:0`. A model that is denied or missing is skipped for 10 minutes.
4. Removes card numbers, keys, ARNs and email addresses from the reply, and caps it at 1,200 characters.
5. Logs only lengths, the model id and refusal reasons, never message text.

**Knowledge library.** `knowledge/library.json` is the only source of store facts. Each entry has an
`id`, `title`, `text`, `source`, `last_verified` and `status`:

- `active` entries go into the prompt.
- `unresolved` entries are policies the owner hasn't decided yet. They need a `needs` note. Maggie names
  them only as topics she can't confirm, and points shoppers to 707-818-2526.

To change a fact, edit the entry, set `last_verified` to the date it was confirmed and set `source`. Then
run `python3 scripts/build_knowledge.py`, which writes `backend/prod/knowledge_data.py`, and run the tests.
The build refuses prices, secrets, account ids and personal details, because prices come only from the
live table. CI runs `build_knowledge.py check`.

Unresolved today: returns and exchanges, handling and delivery time and carrier, sales tax, order status,
and holds, offers and trades. Deciding these is the owner's call, not Maggie's.

**Review before merging.**

- Run `python3 -m unittest discover -s tests`. It needs no AWS access.
- Run `AWS_PROFILE=<profile> python3 scripts/maggie_eval.py` to ask the real model the review questions.
  This makes read-only Bedrock calls. Results from 2026-12-12 are in `docs/maggie-eval-2026-12-12.md`.

**AWS.** Nothing new is needed for the default model. The API role already allows
`amazon.nova-lite-v1:0`. To try another model, add an IAM grant for it in the `awsrepo` Terraform, then
set `MAGGIE_MODEL_ID` on `keytouch-cards-prod-api`. Both are production changes that need the owner's
approval.

**Rollback.** Each deploy publishes the previous Lambda code as a version. Point the function back to that
version, or revert the merge commit.

## Make a change

1. Edit files in `site/` or `backend/`. Add each new site file to `deploy.json`.
2. Run `python3 scripts/deploy.py check` and `python3 -m unittest discover -s tests`.
3. Open a pull request. Its checks have no AWS access.
4. Merge to `main`. GitHub runs the checks again, deploys what changed, and tests the live site.

**Every push to `main` deploys to the live site.** GitHub does not enforce pull requests on this
repository.

To preview a deployment, sign in to AWS and run `AWS_PROFILE=awsrepo-admin python3 scripts/deploy.py plan`.

The deployment:

- uses GitHub OIDC, with no stored AWS keys. The role accepts only this repository, `main`, and
  `.github/workflows/deploy.yml`.
- updates only content that differs, and uploads HTML last.
- never deletes files. Removing an entry from `deploy.json` leaves the live file in place.
- publishes the current Lambda code as a version before replacing it.
- fails if AWS does not match the repository afterward, or if a live test fails. It does not roll
  back on its own.

## Roll back

Revert the commit and merge the revert. The deployment restores the previous files and code. It does not
remove files that the reverted commit added to S3. For a Lambda emergency, use the version number in the
deployment log to download the previous code. Then revert the commit too, or the next deployment will
replace the restored code.

## Infrastructure

`infra/` manages only what it defines. Its state is in the existing state bucket. CI cannot change IAM or
run Terraform applies. To change it, sign in as an administrator, then run and review a saved plan:

```sh
export AWS_PROFILE=awsrepo-admin
terraform -chdir=infra init
terraform -chdir=infra plan -out=site.tfplan
terraform -chdir=infra apply site.tfplan
```

Do not rename the repository, `main`, or `deploy.yml`, or add an environment to the deploy job, without
updating the role's trust rule first.
