# The Portainer stacks

The two stacks the app runs from on the home server (live and beta), how they differ, and
what is still worth changing. Secrets are not here: every value is a `${VARIABLE}` filled in
from the stack's own **Environment variables** in Portainer. The root `docker-compose.yml`
is not one of these stacks: it is the one-container option in [installation.md](installation.md).

- [How a stack works](#how-a-stack-works)
- [Live stack](#live-stack)
- [Beta stack](#beta-stack)
- [What differs](#what-differs)
- [Still worth changing](#still-worth-changing)
- [Order of a release](#order-of-a-release)

---

## How a stack works

Three containers run one after the other, sharing a volume that holds a checkout of the repository:

1. **`*-repo-cloner`** (Alpine + git) clones the branch into the volume, or updates an existing
   checkout, and exits.
2. **`*-frontend-builder`** (Node) runs `npm install && npm run build` in `frontend/`. The build lands in
   `backend/dist` inside the volume. It exits.
3. **`*-backend`** (Python) installs `requirements.txt` and starts `uvicorn`, which serves the API and
   the built frontend from the same volume. This is the only container that keeps running.

`depends_on: condition: service_completed_successfully` makes each step wait for the previous one.
If one step fails, the next never starts.

Consequences worth knowing:

- **There is no image to rebuild.** Code changes go live when the stack is **updated/redeployed**
  (Portainer → Stacks → the stack → *Update the stack*, or *Pull and redeploy*), because that re-runs
  the cloner and the builder. **Restarting only the backend container does not:** it starts `uvicorn`
  on whatever is already in the volume. (The root `Dockerfile` in the repository, which does
  build an image, is a separate option; see [installation.md](installation.md).)
- **`VITE_*` values are read by the builder**, so changing them needs a redeploy of the stack too.
- Every start of the backend runs `apt-get update`, `apt-get install git` and `pip install`, so it needs
  internet and takes a minute or two before the site answers.
- The backend runs as **root** inside its container (the stock Python image), and the checkout, including
  `node_modules`, lives in the volume.

---

## Live stack

As it runs on the server (recorded 2026-12-10).

```yaml
version: '3.8'

services:
  con-repo-cloner:
    image: alpine:latest
    container_name: con-ankerdcon-cloner
    volumes:
      - con_ankerdcon_data:/app
    working_dir: /app
    environment:
      GIT_BRANCH: ${GIT_BRANCH:-main}
    command: sh -c "apk add --no-cache git && git config --global safe.directory '*' && if [ ! -d 'ankerdcon/.git' ]; then rm -rf ankerdcon; git clone -b $$GIT_BRANCH https://github.com/Gavin132/ankerdcon.git; else cd ankerdcon && git fetch origin $$GIT_BRANCH && git checkout -f $$GIT_BRANCH && git reset --hard origin/$$GIT_BRANCH; fi"

  con-frontend-builder:
    image: node:18-alpine
    container_name: con-ankerdcon-frontend-builder
    depends_on:
      con-repo-cloner:
        condition: service_completed_successfully
    volumes:
      - con_ankerdcon_data:/app
    working_dir: /app/ankerdcon/frontend
    environment:
      VITE_SUPABASE_URL: ${VITE_SUPABASE_URL}
      VITE_SUPABASE_PUBLISHABLE_KEY: ${VITE_SUPABASE_PUBLISHABLE_KEY}
      VITE_VAPID_PUBLIC_KEY: ${VITE_VAPID_PUBLIC_KEY}
    command: sh -c "npm install && npm run build"

  con-backend:
    image: python:3.11-slim
    restart: unless-stopped
    container_name: con-backend
    depends_on:
      con-frontend-builder:
        condition: service_completed_successfully
    ports:
      - "8001:8000"
    volumes:
      - con_ankerdcon_data:/app
    working_dir: /app/ankerdcon/backend
    environment:
      DISCORD_WEBHOOK_URL: ${DISCORD_WEBHOOK_URL}
      DISCORD_BOT_TOKEN: ${DISCORD_BOT_TOKEN}
      APP_URL: ${APP_URL}
      CORS_ORIGINS: ${CORS_ORIGINS}
      SUPABASE_URL: ${SUPABASE_URL}
      SUPABASE_SECRET_KEY: ${SUPABASE_SECRET_KEY}
      SUPABASE_JWT_SECRET: ${SUPABASE_JWT_SECRET}
      MINIO_ENDPOINT: ${MINIO_ENDPOINT}
      MINIO_BUCKET: ${MINIO_BUCKET}
      MINIO_SECURE: true
      MINIO_ACCESS_KEY: ${MINIO_ACCESS_KEY}
      MINIO_SECRET_KEY: ${MINIO_SECRET_KEY}
      VAPID_PRIVATE_KEY: ${VAPID_PRIVATE_KEY}
      VAPID_SUBJECT: ${VAPID_SUBJECT}
      VAPID_PUBLIC_KEY: ${VAPID_PUBLIC_KEY}
    command: >
      sh -c "apt-get update && apt-get install -y git &&
             pip install --no-cache-dir -r requirements.txt &&
             uvicorn main:app --host 0.0.0.0 --port 8000"

volumes:
  con_ankerdcon_data:
    name: con_ankerdcon_data
```

## Beta stack

Recorded at 2.0 and not compared with the server since.

```yaml
version: '3.8'

services:
  dev-repo-cloner:
    image: alpine:latest
    container_name: dev-ankerdcon-cloner
    volumes:
      - dev_ankerdcon_data:/app
    working_dir: /app
    environment:
      GIT_BRANCH: ${GIT_BRANCH:-main}
    command: sh -c "apk add --no-cache git && git config --global safe.directory '*' && if [ ! -d 'ankerdcon/.git' ]; then rm -rf ankerdcon; git clone -b $$GIT_BRANCH https://github.com/Gavin132/ankerdcon.git; else cd ankerdcon && git fetch origin $$GIT_BRANCH && git checkout -f $$GIT_BRANCH && git reset --hard origin/$$GIT_BRANCH; fi"
  dev-frontend-builder:
    image: node:18-alpine
    container_name: dev-ankerdcon-frontend-builder
    depends_on:
      dev-repo-cloner:
        condition: service_completed_successfully
    volumes:
      - dev_ankerdcon_data:/app
    working_dir: /app/ankerdcon/frontend
    environment:
      VITE_SUPABASE_URL: ${VITE_SUPABASE_URL}
      VITE_SUPABASE_PUBLISHABLE_KEY: ${VITE_SUPABASE_PUBLISHABLE_KEY}
      VITE_VAPID_PUBLIC_KEY: ${VITE_VAPID_PUBLIC_KEY}
      APP_ENV: dev
    command: sh -c "npm install && npm run build"

  dev-backend:
    image: python:3.11-slim
    container_name: dev-con-backend
    depends_on:
      dev-frontend-builder:
        condition: service_completed_successfully
    ports:
      - "8002:8000"
    volumes:
      - dev_ankerdcon_data:/app
    working_dir: /app/ankerdcon/backend
    environment:
      DISCORD_WEBHOOK_URL: ${DISCORD_WEBHOOK_URL}
      DISCORD_BOT_TOKEN: ${DISCORD_BOT_TOKEN}
      APP_URL: ${APP_URL}
      CORS_ORIGINS: ${CORS_ORIGINS}
      SUPABASE_URL: ${SUPABASE_URL}
      SUPABASE_SECRET_KEY: ${SUPABASE_SECRET_KEY}
      SUPABASE_JWT_SECRET: ${SUPABASE_JWT_SECRET}
      MINIO_ENDPOINT: ${MINIO_ENDPOINT}
      MINIO_BUCKET: ${MINIO_BUCKET}
      MINIO_SECURE: true
      MINIO_ACCESS_KEY: ${MINIO_ACCESS_KEY}
      MINIO_SECRET_KEY: ${MINIO_SECRET_KEY}
    command: >
      sh -c "apt-get update && apt-get install -y git &&
             pip install --no-cache-dir -r requirements.txt &&
             uvicorn main:app --host 0.0.0.0 --port 8000"

volumes:
  dev_ankerdcon_data:
    name: dev_ankerdcon_data
```

---

## What differs

Going by the two files above:

| | Live | Beta | Matters? |
| --- | --- | --- | --- |
| Names, volume, host port | `con-…`, `con_ankerdcon_data`, **8001** | `dev-…`, `dev_ankerdcon_data`, **8002** | intended: the SWAG confs point at these ports |
| Branch (`GIT_BRANCH`) | `main` | `main`, set to `development` in the stack's variables | intended |
| Build variant | none | `APP_ENV: dev` (orange icon and title) | intended: the live build must not have it |
| Restart policy on the backend | `unless-stopped` | none | add it to beta |
| `VAPID_*` on the backend | passed | not passed | without them beta sends no push messages |

---

## Still worth changing

In both stacks, roughly in order. Try each change on beta first.

1. **Node 18 is end-of-life, and the frontend's Supabase packages ask for Node 20 or newer.** `npm install`
   only warns, and the build works today, but use `node:20-alpine`.
2. **`npm install` → `npm ci`.** It installs exactly what `package-lock.json` says, is faster, and never
   rewrites the lockfile.
3. **No health check**, so Portainer cannot tell "still installing" from "running". The backend answers
   `/api/health` a minute or two after start. Add this to the backend service:

   ```yaml
   healthcheck:
     test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"]
     interval: 30s
     timeout: 5s
     retries: 3
     start_period: 180s
   ```

4. `version: '3.8'` is obsolete (compose ignores it with a warning) and `apt-get install git` looks
   unnecessary (nothing in `requirements.txt` comes from git). Both are harmless; drop them when convenient.
5. The backend runs as root here. Fine on a home server behind a proxy, but it is not the "runs as a normal
   user" the root `Dockerfile` has.
6. **Voting in Discord** needs `DISCORD_PUBLIC_KEY: ${DISCORD_PUBLIC_KEY}` and
   `DISCORD_POLL_CHANNEL_ID: ${DISCORD_POLL_CHANNEL_ID}` under the backend's `environment`, which the stacks above do not
   have yet ([installation.md](installation.md#2e-voting-on-ticket-polls-in-discord-optional--discord_public_key-discord_poll_channel_id)).

The `python:3.11-slim` image is older than the 3.12 the app is developed and tested on. Whichever you
pick, keep the two stacks on the same version.

---

## Order of a release

1. **Beta first.** *Update the stack* with `GIT_BRANCH=development`, wait for the backend, and test on
   dev.ankerd.org.
2. **Migrations** from [TODO.md](../TODO.md), following the order and "before/after the deploy" notes in
   [deployment.md](deployment.md#database-migrations). If live and beta **share one Supabase project**,
   everything applied for beta is already live, so check each migration's header against what the live
   version uses before running it.
3. Open the pull request `development` → `main` and merge it.
4. **Live stack:** *Update the stack* (with `GIT_BRANCH=main`). Open the site, hard-refresh, log in.
5. Run any migration that must go **after** the new code.
6. Enter the release notes in Beheer → Inrichten → Wat is nieuw (members see those, not `CHANGELOG.md`).
