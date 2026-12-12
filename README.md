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
| `game/` | Polly & Piper 3D game source (Vite + Three.js); `npm run build` writes `site/polly/` and updates `deploy.json` |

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
- Im A Daisy apparel (T-shirts, Cutoff Shorts, Pajamas) shows as coming soon until real products exist.
- `404.html` is ready for missing pages. To use it, set CloudFront to show it for 403 and 404
  errors. Make that change in the `awsrepo` Terraform on the computer that has its state.
- Stripe keys stay in AWS Secrets Manager. Never add them to this repository. The deployment role cannot
  read them.
- Existing AWS resources are managed by the Terraform in `alanray31/awsrepo` under `infra/terraform/`. Its
  state is stored locally, not in AWS. This repository deploys only site files and Lambda code.
- Copies of the original files and data are in `sites-archive-856551316572-us-east-1`, under
  `keytouch.me/2026-11-30/`. The Terraform for the archive is in `alanray31/be-fierce.com`.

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
