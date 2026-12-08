# Backend — Hono + Cloudflare Workers + D1

- Entry point: `src/index.js`
- Existing API business logic: `src/services/imed-api.js`
- Routes: `/api/*`; health: `/health`
- Runtime: Cloudflare Workers, JavaScript (no TypeScript)
- Secrets must be stored as Worker secrets, never committed to GitHub.
- Run `npm install`, `npm test`, `npm run dev`, `npm run deploy` from repository root.
- Legacy `cloudflare/imed-api.js` remains temporarily for compatibility until migration is verified.
