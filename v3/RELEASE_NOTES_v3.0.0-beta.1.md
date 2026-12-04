# IMED Manager v3.0.0-beta.1

Beta preview, not production-ready.

Includes authenticated dashboard, Cloudflare D1 binding, read-only invoices/inventory/matching/receivers/registrations views, CSV export and Wrangler deployment configuration.

Not included: admin account provisioning, real Sepidar import, IMED issuance, XML generation, attachment uploads, automatic GitHub-to-Cloudflare builds.

Deploy via Cloudflare Workers Builds: repository mahdi2028git/imed-manager, branch feature/imed-manager-v2-auth, root v3, build npm run check, deploy npm run deploy.

Publish as a GitHub pre-release after creating tag v3.0.0-beta.1 from this branch; do not tag main.
