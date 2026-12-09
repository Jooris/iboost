# Running ImmoBoost on a home server

ImmoBoost runs in Docker on one machine. A Cloudflare Tunnel makes it reachable at an
`https://` address without opening any port on your router.

```
phone / browser ──HTTPS──▶ Cloudflare ──tunnel──▶ cloudflared ─▶ web (Caddy) ─┬─▶ app files
                                                                               └─▶ /api ─▶ api ─▶ db
                                                                                           ├─▶ osrm   (travel times)
                                                                                           └─▶ photon (address search)
```

| Container | What it does |
| --- | --- |
| `cloudflared` | Keeps an outgoing connection to Cloudflare and brings visitors to `web` |
| `web` | Caddy: serves the web app and passes `/api` on to the API, so both share one address |
| `api` | The ImmoBoost API |
| `migrate` | Runs at every start: applies new database migrations, then exits |
| `db` | PostgreSQL with PostGIS; data in the `db-data` volume |
| `osrm` | Route server for the planner (optional, profile `routing`) |
| `photon` | Address search (optional, profile `geocoding`) |

Photos are kept in the `photos` volume (or on S3, if configured).

## What you need

- **The server:** an x86 machine with at least 8 GB of memory (OSRM and Photon use most of it)
  and about 25 GB of free disk. It must stay on: no sleep or hibernation.
- **Software on the server:** Docker Engine with the Compose plugin (`docker compose version`
  works), and git.
- **A domain at Cloudflare:** a domain whose DNS is managed by Cloudflare. The free plan is
  enough. The app will run on a subdomain, for example `app.yourdomain.be`.
- **Gmail app password:** a Gmail account with 2-step verification and an
  [app password](https://myaccount.google.com/apppasswords), so the app can send invitations.

Node.js is not needed on the server: everything is built inside Docker.

## 1. Create the tunnel in Cloudflare

1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels** and choose **Create a
   tunnel**, type **Cloudflared**. Give it a name, e.g. `immoboost`. Cloudflare moves menus now
   and then; if you can't find it, search the dashboard for "Tunnels".
2. On the install step, copy the token: the long string after `--token` in any of the install
   commands. You don't run those commands; Docker runs cloudflared for you.
3. Add a public hostname (also called a published application route):
   - Subdomain `app`, domain `yourdomain.be`.
   - Service type `HTTP`, URL `web:80`.

## 2. Get the code and fill in the settings

```bash
sudo mkdir -p /opt/immoboost && sudo chown "$USER" /opt/immoboost
git clone <your repository> /opt/immoboost
cd /opt/immoboost
cp .env.production.example .env
chmod 600 .env
openssl rand -hex 24          # use as POSTGRES_PASSWORD
nano .env
```

In `.env`, fill in:

| Setting | Value |
| --- | --- |
| `POSTGRES_PASSWORD` | the random string from above |
| `APP_URL` | `https://app.yourdomain.be` (exactly the tunnel's hostname, without a trailing `/`) |
| `CLOUDFLARE_TUNNEL_TOKEN` | the token from step 1 |
| `SMTP_URL`, `MAIL_FROM` | the Gmail address and app password (the `@` in the address is written `%40`) |

`COMPOSE_FILE` in `.env` makes every `docker compose` command in this folder use
`docker-compose.prod.yml`. Run all commands below from `/opt/immoboost`.

## 3. Download the road and address data

Run these once; they take a few minutes each:

```bash
sh scripts/osrm-prepare.sh       # roads of Belgium for travel times (~600 MB download)
sh scripts/photon-prepare.sh     # Belgian addresses for the search box (~450 MB download)
```

To run without them, remove `routing` and/or `geocoding` from `COMPOSE_PROFILES` and empty
`OSRM_URL` and/or `PHOTON_URL` in `.env`. The planner then estimates travel times in straight
lines, and addresses are typed in full.

## 4. Build and start

```bash
sh scripts/deploy.sh
```

This builds the images and starts everything. Before the API starts, the one-off `migrate`
container creates the tables and default lists. At the end, `docker compose ps` shows every
container "running" (api and web "healthy") and `migrate` "exited (0)".

Open `https://app.yourdomain.be`: you should see the sign-in page.

## 5. Create the first admin

```bash
docker compose run --rm api node dist/cli/create-admin.js \
  --email you@yourdomain.be --first-name Your --last-name Name
```

The link to choose a password arrives by e-mail. If it doesn't arrive, check
`docker compose logs api` for a mail error. Fix `SMTP_URL` in `.env`, then run
`docker compose up -d api`, and use **Forgot password** on the sign-in page with the same address.

After that, invite everyone else from **Beheer → Gebruikers** (Administration → Users).

## Updating to a new version

To deploy automatically on every push to `main`, see
[Deploying with GitHub Actions](deploy-github-actions.md). By hand:

```bash
cd /opt/immoboost
git pull
sh scripts/deploy.sh      # rebuilds, migrates (only what is new), restarts what changed
```

If a migration fails, the API isn't restarted: the previous version keeps running. Read the
error with `docker compose logs migrate`.

## Backups

`scripts/backup.sh` writes a database dump and a photos archive into `backups/` and keeps 14
days. Schedule it daily with `crontab -e`:

```
30 2 * * * cd /opt/immoboost && sh scripts/backup.sh >> backups/backup.log 2>&1
```

A backup on the same disk doesn't survive a broken disk or a stolen server. Copy `backups/` to
another place every day, for example a NAS or USB disk (`rsync`), or cloud storage (`rclone`).

**Restoring** (try it once, so you know it works):

```bash
docker compose stop api
docker compose exec -T db pg_restore -U immoboost -d immoboost --clean --if-exists < backups/db-YYYY-MM-DD_HHMM.dump
docker compose start api
docker compose exec -T api tar -xzf - -C /app/var < backups/photos-YYYY-MM-DD_HHMM.tar.gz
```

## Keeping roads and addresses current

Every month or so:

```bash
sh scripts/osrm-prepare.sh && docker compose restart osrm
sh scripts/photon-prepare.sh && docker compose up -d photon
```

## Good to know

- **Security:** only `cloudflared` talks to the outside, and it connects outward. No ports are
  open on your router, and the database is not reachable from outside Docker. Keep the server's
  operating system updated, and keep `.env` private: it holds every password.
- **Upload speed:** installers upload photos (up to 20 MB each) through your home connection's
  upload speed. Cloudflare's free plan accepts uploads up to 100 MB.
- **Map tiles:** the maps come from OpenStreetMap's public tile server, which is fine for light
  use like this. With many daily users, switch to a tile provider.
- **Logs:** `docker compose logs -f api` (or `web`, `cloudflared`, …).
- **Monitoring:** to see errors and slow requests in NestJS Observe, run
  `npx @nestjs/observe link` on your development machine, then copy `OBSERVE_APP_KEY` and
  `OBSERVE_APP_SECRET` from that `.env` into the server's `.env` and run `docker compose up -d api`.
- **Unexpected power-off:** containers restart by themselves when Docker starts (`restart:
  unless-stopped`). Make sure Docker starts at boot: `sudo systemctl enable docker`.
