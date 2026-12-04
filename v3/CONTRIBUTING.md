# IMED Manager — Git workflow (low-conflict)

## Branches
- `main`: stable production only. No direct commits, force-push, or automated merges.
- `feature/imed-manager-v2-auth`: current v3 integration/test branch. Cloudflare preview is manually deployed from `v3/worker.js`.
- `archive/imed-manager-before-rebuild-2026-12-04`: read-only recovery of legacy work.
- For a larger independent change, create a short-lived `feature/v3-<module>-<task>` from the **latest integration branch head**. One module per PR; merge after checks and delete the feature branch.

## Module ownership
- `v3/src/components/auth/`: login UI
- `v3/src/components/dashboard/`: summary cards
- `v3/src/components/invoices/`: invoices
- `v3/src/components/inventory/`: virtual stock
- `v3/src/components/matching/`: matching
- `v3/src/components/receivers/`: recipients
- `v3/src/components/registration/`: IMED registration/XML
- `v3/src/components/reports/`: reporting
- `v3/migrations/`: append-only numbered D1 migrations; never edit applied migrations
- `v3/worker.js`: currently **monolithic deployed entrypoint**; avoid parallel edits until it is refactored into modules.

## PR/merge protocol
1. Start from the latest target head and update before editing.
2. Small PRs, no unrelated formatting, dependency churn, or changes to shared config.
3. One person/change at a time for `v3/worker.js`, `v3/package.json`, `v3/wrangler.jsonc`, and schema.
4. Check build, tests, migration and authentication; review diff and conflicts before merging.
5. Merge v3 into `main` only after staging validation and explicit release approval; use a release tag.
6. Never merge obsolete backup/legacy branches into v3 wholesale; cherry-pick only reviewed relevant changes.
7. Do not commit credentials, real Sepidar invoices, or customer data. No final IMED issuance without explicit authorization.

## Important current limitation
The live Cloudflare Worker is deployed separately; GitHub commits **do not** automatically deploy it. Its current source is `v3/worker.js`. Vue source under `v3/src` is not currently built into the live Worker. Modularization and CI should precede parallel development.
