# Auto-Syncing GitHub → `https://www.mit.edu/~sdkyuan/`

Every push to `main` runs `.github/workflows/deploy.yml`, which automatically:
1. Builds the MIT subpath bundle (`/~sdkyuan`) and pushes the pure static output to the `mit-deploy` branch.
2. Optionally pings your `scripts.mit.edu` webhook to update `~/www` **instantly**.
3. Deploys **GitHub Pages** (`sdkyuanpanda.github.io`) according to `REDIRECT_GH_TO_MIT` in `.github/workflows/deploy.yml`:
   - `REDIRECT_GH_TO_MIT: 'true'` *(default)*: deploys a lightweight instant redirect stub (`scripts/generate-gh-redirect.mjs`) so `sdkyuanpanda.github.io` and all subpaths (e.g. `/photos/`, `/stuff/hello/`) redirect immediately to `https://www.mit.edu/~sdkyuan/...` while CI builds Astro only once.
   - `REDIRECT_GH_TO_MIT: 'false'`: runs `npm run build:gh` and hosts the full standalone site directly on GitHub Pages (flip this one line later after MIT or when moving to a new domain/school).

---

## Step 0: Enable GitHub Pages (GitHub Actions source)

In your GitHub repo: **Settings → Pages → Source** → choose **GitHub Actions**.

---

## Option A: Instant Auto-Sync via `scripts.mit.edu` (Recommended, 100% Free)

SSH into Athena once (`ssh sdkyuan@athena.dialup.mit.edu`) and run:

```bash
# 1. Sign up your locker for scripts.mit.edu (skip if already enabled)
add scripts
signup-web

# 2. Grant scripts.mit.edu write access to ~/www (including any existing subdirs) and create a hidden mirror folder
mkdir -p ~/.site-mirror ~/www ~/Private/mit-deploy
find ~/www -type d -exec fs sa {} daemon.scripts rlidwk \;
fs sa ~/.site-mirror daemon.scripts rlidwk

# 3. Generate a random webhook secret in a private AFS folder (copy the printed value!)
fs sa ~/Private daemon.scripts l
fs sa ~/Private/mit-deploy system:anyuser none
fs sa ~/Private/mit-deploy daemon.scripts rl
openssl rand -hex 32 > ~/Private/mit-deploy/secret
chmod 600 ~/Private/mit-deploy/secret
cat ~/Private/mit-deploy/secret

# 4. Install deploy.cgi directly from GitHub and run initial sync
curl -fsSL https://raw.githubusercontent.com/sdkyuanpanda/sdkyuanpanda.github.io/main/mit-sync/deploy.cgi -o ~/web_scripts/deploy.cgi
chmod 755 ~/web_scripts/deploy.cgi
git clone --depth 1 --branch mit-deploy https://github.com/sdkyuanpanda/sdkyuanpanda.github.io.git ~/.site-mirror
find ~/.site-mirror -type d -exec fs sa {} daemon.scripts rlidwk \;
rsync -rt --delete --exclude='.git' ~/.site-mirror/ ~/www/
```

Then in GitHub **Settings → Secrets and variables → Actions → New repository secret**, add:
- `MIT_DEPLOY_WEBHOOK_URL`: `https://sdkyuan.scripts.mit.edu/deploy.cgi`
- `MIT_DEPLOY_SECRET`: *(the hex string printed above)*

Done! Now every `git push` to `main` updates both GitHub Pages and `https://www.mit.edu/~sdkyuan/` within ~30 seconds.

---

## Option B: Zero-Webhook Cron Sync (Every 15 Minutes)

If you'd rather not expose a CGI endpoint:

```bash
add scripts
signup-cron
mkdir -p ~/.site-mirror ~/www
fs sa ~/www daemon.scripts rlidwk
fs sa ~/.site-mirror daemon.scripts rlidwk

# Copy mit-sync/sync-cron.sh into ~/cron_scripts/sync-site.sh and chmod +x it,
# then add this line to ~/cron_scripts/crontab and run `cronload`:
#   */15 * * * * $HOME/cron_scripts/sync-site.sh
```

---

## Option C: One-Command Local Deploy (No `scripts.mit.edu` Needed)

From your Mac whenever you want to push manually:

```bash
npm run build:mit
rsync -avz --delete dist/ sdkyuan@athena.dialup.mit.edu:~/www/
```
