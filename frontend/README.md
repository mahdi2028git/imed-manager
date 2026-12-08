# Frontend

Static HTML and JavaScript live in `public/` and are served through Cloudflare Workers Static Assets.
- `public/index.html`: dashboard and login
- `public/users.html`: invitation-based registration and user management
- `public/forgot-password.html`: password recovery request

The frontend communicates with the backend using same-origin `/api/*` requests.
Root-level HTML files remain temporarily for compatibility with existing deployment.
