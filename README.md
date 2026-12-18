# Techlake website

The marketing site for Techlake Ltd, a SaaS product design consultancy in London. It lives at [techlake.co](https://techlake.co).

It's a static Astro site. The server is shared Apache with PHP and has no Node, so only the built files in `dist/` go live. `/cribfin/` is a separate product page with its own brand and ships unchanged from `public/cribfin/`.

## Commands

You need the Node version in `.nvmrc` and Docker (PHP runs in a container, so you don't need it installed).

| Command | What it does |
| --- | --- |
| `npm run dev` | Astro dev server |
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves `dist/` through Apache and PHP on port 8080 |
| `npm run preview:stop` | Stops the preview container (honours `PREVIEW_NAME`) |
| `npm run check` | `astro check`, ESLint, build, htmlhint on `dist/`, `php -l` on every PHP file |
| `npm test` | Playwright tests in Chromium, WebKit and Firefox at phone, tablet and desktop sizes |
| `npm run test:lhci` | Lighthouse CI against a running preview |
| `bash scripts/ci/guards.sh all` | The repo guards CI runs (see below) |

## Preview

`npm run preview` needs a build first. It runs `dist/` in a Docker container with Apache, PHP and the real `.htaccess`, so `js/config.php` runs the way it does live. It prints a localhost link and a link for your phone on the same Wi-Fi. It watches `dist/`, so run `npm run build` again and the preview picks up the change.

The HTTPS redirect is switched off in the preview only, because the phone link is plain HTTP.

`js/config.php` reads its values from `.env` and has no fallbacks. The preview writes a fake `.env` into the container's copy of the site every time it syncs, so the page gets values like `local-preview-not-a-real-key`. A form sent from the preview is refused by Web3Forms and never emails anyone. That file only exists inside the container; it isn't in `dist/` or the repo. `.htaccess` still refuses `/.env` in the preview, the same as live.

To run more than one preview at once, give each its own name and port:

```sh
PREVIEW_NAME=techlake-other PREVIEW_PORT=8081 npm run preview
PREVIEW_NAME=techlake-other npm run preview:stop
```

## How CI/CD works

Everything runs in `.github/workflows/ci.yml`.

1. **Check** runs on every pull request and every push to `main`. It installs with `npm ci`, runs `npm run check` and a build, then runs the guards in `scripts/ci/guards.sh`. They fail the build if:
   - a required file or page is missing from the source or `dist/`
   - any PHP file has a syntax error
   - `.env` or `js/config.js` is tracked
   - any Markdown file other than this README is tracked or reaches `dist/`
   - an `ibraheem/` folder exists
   - a UUID-shaped key or the placeholder phone number appears in HTML, JS, TS, Astro, CSS, PHP or `.env.example`
   - a retired file (`form-handler.php`) comes back in the source or `dist/`
   - a server-only file (`.env`, `deploy.php`, logs) ends up in `dist/`

   It then saves `dist/` for the deploy.
2. **Test** runs Playwright in three browsers at three sizes, then Lighthouse CI against the preview. Form submissions are mocked, so CI never sends a real enquiry. Reports and screenshots are uploaded as artifacts, even when a test fails.
3. **Deploy** runs on a push to `main` only, and only when check and test have passed. It writes the commit SHA to `version.txt` and commits the contents of `dist/` to the `deploy` branch. The server pulls that branch and nothing else.
4. **Smoke** waits for `https://techlake.co/version.txt` to show the new SHA, then checks every page returns 200, `config.php` is served as JavaScript, the old admin area and `form-handler.php` return 404, `env-loader.php` is refused, and `.env` and `.git` can't be read.

Deploys never overlap. A second push to `main` waits for the first deploy to finish.

## Switching deploys on

Deploy and smoke are off until the server is pulling the `deploy` branch. To switch them on, go to the repository's **Settings > Secrets and variables > Actions > Variables** and add a repository variable `DEPLOY_ENABLED` with the value `true`. Delete it, or set it to anything else, to switch them off again.

## Rolling back

Each deploy is one commit on the `deploy` branch, so a rollback is a revert. Do it in a separate worktree so your working copy stays as it is:

```sh
git fetch origin deploy
git worktree add -B deploy ../techlake-deploy origin/deploy
cd ../techlake-deploy
git revert --no-edit HEAD    # undoes the latest deploy
git push origin deploy
cd - && git worktree remove ../techlake-deploy
```

The push triggers the server to pull, and `https://techlake.co/version.txt` goes back to the previous SHA. To go back further, revert each deploy commit from newest to oldest.

Then fix or revert the change on `main` too. Otherwise the next push to `main` deploys it again.
