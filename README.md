# lanhome — Multi-User Home-Links-Verwaltung

A small LAN home-links manager: a multi-user backend (Express + WebSocket)
that serves a React frontend. Each user keeps their own link tree (label / URL /
icon / nested children) plus their own theme (radius, primary/secondary color,
background image, avatar). System-wide settings are admin-only.

In development, `FrontendRouter` starts Vite in `middlewareMode` instead of
serving static files.

## Screenshots

| Dark | Light |
|:---:|:---:|
| ![Picker (dark)](.docs/screenshots/picker-dark.png) | ![Picker (light)](.docs/screenshots/picker-light.png) |
| ![Home (dark)](.docs/screenshots/home-dark.png) | ![Home (light)](.docs/screenshots/home-light.png) |
| ![Edit mode (dark)](.docs/screenshots/edit-mode-dark.png) | ![Edit mode (light)](.docs/screenshots/edit-mode-light.png) |
| ![Edit link modal (dark)](.docs/screenshots/ai-edit-dark.png) | ![Edit link modal (light)](.docs/screenshots/ai-edit-light.png) |
| ![Profile (dark)](.docs/screenshots/profile-dark.png) | ![Profile (light)](.docs/screenshots/profile-light.png) |
| ![Settings: Paths (dark)](.docs/screenshots/settings-paths-dark.png) | ![Settings: Paths (light)](.docs/screenshots/settings-paths-light.png) |
| ![Settings: System (dark)](.docs/screenshots/settings-system-dark.png) | ![Settings: System (light)](.docs/screenshots/settings-system-light.png) |
| ![Settings: Users (dark)](.docs/screenshots/settings-users-dark.png) | ![Settings: Users (light)](.docs/screenshots/settings-users-light.png) |

## Data files & paths

Resolved relative to the project root (absolute paths also accepted):

| Env override | Meaning | Default |
|---|---|---|
| `HOME_CONFIG_PATH` | System config file | `data/config.json` |
| `HOME_USERS_PATH` | User registry file | `data/users.json` |
| `HOME_USER_FOLDER` | Folder for per-user `<hash>.json` files | `data` |

## Environment (`.env`, gitignored)

```
# globals
PROJECT_NAME=lanhome
HOST_IP=192.168.178.34
HOST_NAME=servant

# Server
# SERVER_DEBUG=true
# SERVER_PORT=3100
# SERVER_WEBSERVER_ENABLE=true

# Frontend (Vite Dev-Server) — comma-separated allowed hosts (empty = Vite default)
# VITE_ALLOWED_HOSTS=

# App paths (relative to project root, absolute also accepted)
# HOME_CONFIG_PATH=data/config.json
# HOME_USERS_PATH=data/users.json
# HOME_USER_FOLDER=data
# HOME_INITIAL_USER_NAME=Admin

# Health
# HEALTH_ENABLED=true
# HEALTH_INTERVAL_SEC=30
# HEALTH_TIMEOUT_MS=10000
# HEALTH_CONCURRENCY=8
```

`.env` is **not** copied into the Docker image (`.dockerignore`); the compose
setup mounts the whole project at `/app`, so the file is available at
`/app/.env`. Node does not auto-load `.env`, so the service must be started
with `node --env-file=../.env index.js` (cwd `/app/server`) for the variables
to take effect — adjust the compose `command` accordingly if you rely on
`.env`.

## Run

### Development (host)

```sh
cd server && npm start      # → http://localhost:3100 (Vite middleware, /home after picker)
```

Requires `node` ≥ 22 and `npm install` in `server/` and `frontend/`
(the repo ships `node_modules`; `server` needs only `express` and `ws`).

### Production (Docker)

```sh
docker compose up --build      # prod: static frontend build from frontend/
# open http://localhost:${SERVER_PORT} (default 3100) → Picker → /home
```

The image (`server/Dockerfile`) builds the frontend and installs both
`package.json`s; the bind mount `.:/app` + `./data:/app/data` keeps the live
repo (data persisted in host `./data`).

### Development (Docker)

```sh
docker compose -f compose-dev.yml up --build   # NODE_ENV=development (Vite middleware)
```

### Tests

```sh
cd server && npm test          # backend suite (36 tests)
cd frontend && npm test        # frontend suite (25 tests, node --test on src/utils)
```

## Notes / deviations

- `proxy_default` (external reverse-proxy network) is only used by
  `compose-dev-server.yml` (`VIRTUAL_HOST`, `VIRTUAL_PORT`,
  `VITE_ALLOWED_HOSTS`); it does not exist in this environment, so that file
  is for the LAN deployment behind the proxy.
- `compose.yml` maps `${SERVER_PORT}:${SERVER_PORT}` and runs with
  `NODE_ENV=production` (`node index.js`, cwd `/app/server`).
- `legacy/` is kept for reference only — nothing in `server/src/` or
  `frontend/` imports from it.
