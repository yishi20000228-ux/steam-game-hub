# Netlify public frontend deployment

This project can be hosted on Netlify's free static-site plan while keeping the existing Cloudflare Worker and D1 database.

## Architecture

- Netlify serves the static files built from `public/`.
- Netlify proxies `/api/*` to the existing Cloudflare Worker using the rewrite in `netlify.toml`.
- Cloudflare Worker remains the only API/backend and continues using the existing D1 binding.
- No database migration or API secret is required in Netlify.

## Deploy

1. Sign in to Netlify and choose **Add new project → Import an existing project**.
2. Connect GitHub and select `yishi20000228-ux/steam-game-hub`, branch `main`.
3. Netlify reads `netlify.toml` automatically. Confirm build command `npm run build:netlify` and publish directory `dist`.
4. Deploy. Netlify assigns a free `*.netlify.app` address.
5. Test the home page, search, game details, images and Steam search from the assigned address.

Do not add `ADMIN_TOKEN`, Cloudflare API tokens, database credentials, or any other secrets to Netlify environment variables. They are not needed for this static frontend deployment.

## Security boundaries

- `scripts/build-netlify.mjs` explicitly removes `admin.html`, `admin.js` and `import-template.json` from the public build. The administration console remains on the existing Cloudflare Worker.
- The public frontend contains no administrator token and no database credentials.
- `/api/*` is a same-origin reverse proxy to the existing Worker. Protected administration endpoints remain protected by the Worker's `ADMIN_TOKEN` check; the proxy does not bypass authentication.
- HTTPS and baseline browser security headers are configured in `netlify.toml`.
- The site does not add analytics, advertising pixels, user accounts, or a new user database.

Netlify will process proxied API request metadata and request URLs. The site should not ask visitors to submit passwords, payment information, or other sensitive personal information. If user accounts are added later, use a dedicated authentication design rather than storing credentials in this static frontend.

## Limits

A free `netlify.app` address is not guaranteed to be reachable from every mainland China network. Test the actual assigned address on multiple mobile and broadband carriers before treating it as the primary public entry point. Netlify free-plan quotas and terms can change.
