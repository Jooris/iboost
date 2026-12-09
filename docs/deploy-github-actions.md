# Deploying with GitHub Actions

Every push and pull request is tested on GitHub's own machines. A push to `main` that passes is
then deployed to the home server by a **self-hosted runner**: a small GitHub program on the
server that connects out to GitHub and waits for jobs. No port is opened, just as with the
Cloudflare Tunnel.

```
git push main ─▶ GitHub: API tests + web tests ─▶ (both pass) ─▶ runner on the home server:
                                                                   git checkout <commit>
                                                                   sh scripts/deploy.sh
                                                                   check /api/health
```

The workflow is `.github/workflows/ci-deploy.yml`; the deploy step is `scripts/deploy.sh`
(build, migrate, restart), the same script you use by hand.

Set up the server first with [Running ImmoBoost on a home server](deploy-home.md): the
deployment folder `/opt/immoboost` with its `.env`, and the app started at least once.

## 1. Decide: public or private repository

A self-hosted runner runs whatever a workflow tells it to, with access to Docker, which means
full control of the server. In a **public** repository anyone can open a pull request, and a
pull request can change the workflow. The workflow only deploys `main`, but a changed workflow
in a pull request could still ask for your runner.

- **Recommended: make the repository private** (Settings → General → Danger Zone → Change
  visibility). Only you can then start workflows. GitHub's free plan includes 2,000 minutes a
  month of its own machines for private repositories; one test run takes a few minutes.
- If it stays public: Settings → Actions → General → *Fork pull request workflows from outside
  collaborators* → **Require approval for all external contributors**, and never approve a run
  from someone you don't know.

## 2. Install the runner on the server

On the server, as the user that owns `/opt/immoboost`. That user must be in the `docker`
group (`sudo usermod -aG docker $USER`, then log out and back in).

1. On GitHub: repository **Settings → Actions → Runners → New self-hosted runner**, Linux, x64.
2. Run the **Download** commands it shows, in a folder of its own, for example
   `~/actions-runner` (not inside `/opt/immoboost`).
3. Configure it with the token from that page, and the label the workflow asks for:

   ```bash
   ./config.sh --url https://github.com/<owner>/<repository> --token <token> \
     --name homeserver --labels iboost-prod --unattended
   ```

4. Install it as a service, so it starts at boot:

   ```bash
   sudo ./svc.sh install "$USER"
   sudo ./svc.sh start
   ```

The runner now shows as **Idle** under Settings → Actions → Runners.

If the deployment folder is not `/opt/immoboost`, add a repository variable `DEPLOY_DIR` with
the right path (Settings → Secrets and variables → Actions → Variables).

Secrets stay on the server, in `.env`. GitHub doesn't need any of them.

## 3. Deploy

- **Automatically:** push or merge to `main`. Follow it under the **Actions** tab; the
  *Deploy to home server* job shows the build and the final health check.
- **Again, without a new commit:** Actions → *CI and deploy* → **Run workflow** on `main`.
- Pushes to other branches and pull requests are only tested, never deployed.

Two deploys never run at the same time: a newer one waits until the running one is done.

## When something goes wrong

- **Tests fail:** nothing is deployed; the server keeps the version it has.
- **A migration fails:** the API isn't restarted, so the previous version keeps running. The
  job log shows the error; also `docker compose logs migrate` on the server.
- **Going back to an earlier version:** revert the commit on `main` and push. Or by hand on the
  server: `git checkout <older commit> && sh scripts/deploy.sh`. A database migration isn't
  undone by this; an older version usually works on a newer database, but check first.
- **The runner is offline** (server off, runner stopped): the job waits up to 24 hours and
  starts when the runner comes back. `sudo ./svc.sh status` in `~/actions-runner` shows it.
- **Updating the runner:** it updates itself.
