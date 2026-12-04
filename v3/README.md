# IMED Manager v3 — بازسازی مستقل

- Vue 3 + Vite frontend; Cloudflare Worker JavaScript backend; D1 database.
- Login required for all data routes. No public registration, no guest access, no default password.
- PBKDF2-SHA256 with unique salt (310000 iterations), random opaque session token stored hashed in D1, 8-hour HttpOnly Secure SameSite=Strict cookie. Use HTTPS.
- Set up a NEW D1 database and apply schema.sql. Provision the first admin out of band using a securely generated salt and PBKDF2 hash. Never commit passwords or real invoice data.
- Configure wrangler.jsonc database_id; npm install; npm run build; deploy Worker with assets.
- This is an initial authenticated scaffold, NOT production-ready: add rate limiting, CSRF/origin enforcement for mutations, audit logging, migration tooling, backups, user management, testing, and invoice import before deployment.
- Existing Tampermonkey extension remains untouched. No real IMED registration or data migration has occurred.
