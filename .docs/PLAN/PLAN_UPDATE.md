# Plan: Multi-User Home-Links-Verwaltung mit Backend, Websocket, Drag'n'Drop

**Status:** Plan (nicht implementiert)
**Basis-Projekt:** `/home/mk/projects/rag-qdrant-mcp/` (Struktur-/Musterbeispiel)
**Zielprojekt:** `/home/mk/servant/home`

---

## 1. Zielbild

Die bestehende Lan-Homepage erhält einen vollwertigen, **mehrbenutzerfähigen** Backend-Kern:

- **Per-User Daten:** Jeder Benutzer hat eine eigene Verzeichnis-Datei
  (`<userFolder>/<hash>.json`), in der seine Links (bisher `home_links.json`) und seine
  User-Settings (Name, Rundheit, Primärfarbe, Sekundärfarbe, Hintergrundbild, Avatar)
  liegen. Der `hash` wird zufällig beim Erzeugen des Benutzers erzeugt — die Datei trägt
  genau diesen Namen. Der Folder ist konfigurierbar (`paths.userFolder`, Env
  `HOME_USER_FOLDER`, Default `data/`).
- **Benutzer-Registry:** `data/users.json` (konfigurierbar via Env `HOME_USERS_PATH`,
  Config `paths.usersFile`, Default `data/users.json`) — die verwalteten Benutzer (id, hash,
  isAdmin, createdBy, createdAt). Kein Plain-Text-Passwort; die Auswahl des Benutzers ist
  bewusst bewusst-los/leichtgewichtig (LAN, kein Authentifizierungssystem — siehe auch §13).
- **System-Konfiguration:** `data/config.json` (konfigurierbar via Env `HOME_CONFIG_PATH`,
  Config `paths.configFile`, Default `data/config.json`) — System-Settings (Server, Health,
  Limits). Jeder System-Admin kann sie ändern. Kein Secret vorhanden/geplant.
- **Konfig-Pfade:** Alle Dateipfade (User-Folder, users-config-datei, system-config-datei)
  sind per Env und per Config-Datei änderbar — in der Settings-UI nur als
  **read-only** angezeigt (nicht editierbar in der UI).
- **Config-Dateien bei Start erzeugen:** Ist eine Config-Datei (`data/config.json`,
  `data/users.json`) nicht vorhanden, wird sie beim Start automatisch
  angelegt (Defaults bzw. `[]` → dann initialer Admin-Benutzer).
- **Fonts:** Schriften aus `/home/mk/projects/rag-qdrant-mcp/frontend` übernommen —
  **Sofia Sans** (`--font-sans`), **JetBrains Mono** (`--font-mono`), **Sora** (verfügbare
  Familie, datei-/var-seitig ergänzt), inklusive `@font-face`-Deklarationen und `.woff2`-Dateien.
- **System-Settings vs. User-Settings:** Zwei getrennte Ebenen.
  - System-Settings (Admin): Port, Debug, Health-Check, Limits.
  - User-Settings (Eigentümer): Name, Rundheit, Primärfarbe, Sekundärfarbe, Hintergrundbild, Avatar.
- **Benutzererstellung:** Nur Admins dürfen Benutzer anlegen (wie bestätigt). Beim ersten
  Start (`users.json` fehlt/leer) wird automatisch ein erster Benutzer erzeugt
  (Default: Admin-Benutzer, Name via `HOME_INITIAL_USER_NAME`, Default `"Admin"`).
  Der initiale Benutzer startet **bewusst leer** (`links: []`) — kein Seed aus der
  Alt-Datei (Entscheidung).
- **Admin-Rechte:** Jeder Benutzer kann Admin sein (`isAdmin`-Flag). Nur Admins dürfen:
  System-Settings ändern und Benutzer anlegen. Weitere Editoren (nur Eigentümer;
  Benutzer-Settings-Änderungen nie durch andere).
- **Lösch-Regel:** Nur der Ersteller eines Benutzers darf diesen wieder löschen
  (parent/child). Admins sind von dieser Regel ausgeschlossen (kein Löschen fremder
  Benutzer). Der initiale Benutzer (createdBy = null) ist nicht löschbar.
- **Auswahl:** Beim Betreten der Seite ist der Benutzer zuerst auszuwählen.
  Die Auswahl wird pro Tag im Browser gespeichert (localStorage, Tag-Schlüssel);
  die Auswahl findet somit pro Tag nur einmal statt.
- **Health-Checks** laufen serverseitig — ein Loop pro Link, nur für Benutzer mit aktivem WS-Client (nur eigene Links)
  und werden per **Websocket** (scope: Benutzer) an die Clients gepusht — kein
  clientseitiges 5-Sekunden-Polling mehr.
- **Drag'n'Drop** der Links (Reihenfolge inkl. verschachtelter Kinder) sowie
  Hinzufügen/Bearbeiten/Löschen von Links — pro Benutzer.
- **Struktur** wie in `rag-qdrant-mcp`: `server/src/` (Config, Server, Router, WebSocket,
  Services, Store, Utils) + React-Frontend (Vite, React 19) served vom Server
  (Vite-Middleware in Dev, statisch in Prod) + `.env` / Settings-UI.

---

## 2. Aktueller Stand

### 2.1 Backend (`server/`)

| Bereich | Datei | Zustand |
|---|---|---|
| Einstieg | `server/index.js` → `app.js` | Start, globale Init-Sequenz |
| Globale Infrastruktur | `lib/Global/Globals.js` | `global.LOG`, `global.CONFIG`, `global.PACKAGE`, `module`-Klasse |
| Config | `lib/Global/Config.js` | Liest `.env` + `config/{ENVIRONMENT}.conf` + `types.json`; Proxy mit Typkonvertierung; keine Persistenz; schreibt alle Properties auf `global` |
| Store | `lib/Store/HomeStore.js` + `Store.js` | Lädt `config/items/**/*.json` rekursiv; **keine Persistenz**; **IDs bei jedem Load neu zufällig** (`sha256(label+Date.now())`); schreibt unter `state[url]` |
| Webserver | `lib/Server/index.js` | Express + `express-ws`; statisch aus `../legacy/frontend-vanilla/public` (via `SERVER_FRONTEND_PATH`); `/live` WS; `receiveMessage` schreibt **jedwede** WS-Nachricht ungeprüft in den Store |
| Routen | `lib/Server/routes/Home.js`, `Metrics.js` | `/` (Test-Response), `/restart` (unauthentifiziert), `POST /metrics` (HTTP-Status-Check einer URL, 5 s Timeout) |

**Probleme:** statische Links-Daten; `HomeLink.jsx` pollt clientseitig jeden Link alle 5 s;
keine Persistenz; keine Multi-User-Fähigkeit; WS ohne Server-Validierung.

### 2.2 Frontend (`frontend/`)

- React 19 + Vite 5, `App.jsx` mit `PageProvider` (Icons, i18n, WS), `Home.jsx`,
  `HomeLink.jsx` (Baum-Rendering, Gesundheits-Icon).
- `Topics.jsx`/`Topic.jsx` sind nicht verdrahtet (Alt-Code).
- `sortablejs` + `lucide-react` + `marked` installiert, aber ungenutzt.
- `public/config/icons.json`, `languages.json`, `translations/*.json` sind aktive Assets.
- `legacy/frontend-vanilla/` (Vanilla) parallel — wird ersetzt.

### 2.3 Compose / Build

- `docker-compose-server.yml` + `docker-compose-frontend.yml`: getrennte Container;
  Frontend-Container nur `tail -f`; Server bedient statisch über `SERVER_FRONTEND_PATH`.

---

## 3. Zielarchitektur

```
home/
├── .env / .env.example              # Env (SERVER_*, HEALTH_*, HOME_CONFIG_PATH/USERS_PATH/USER_FOLDER, HOME_INITIAL_USER_NAME)
├── .docs/PLAN/PLAN_UPDATE.md        # dieser Plan
├── data/                             # DATEN (Docker-Volume, bind-mount)
│   ├── config.json                  # SYSTEM-KONFIG (gitignored, vom Server persistiert)
│   ├── users.json                   # Benutzer-Registry: [{ id, hash, isAdmin, createdBy, createdAt }]
│   ├── <hash-1>.json                # User-Datei: User-Settings + Links (per-Benutzer)
│   ├── <hash-2>.json
│   └── …
├── server/
│   ├── package.json
│   ├── Dockerfile
│   ├── index.js                     # Einstieg
│   └── src/
│       ├── Config.js                # System-Settings: Param-Table, Env-Locks, Validierung, Change-Events
│       ├── Logger.js
│       ├── Server.js                # Express + httpServer + zentrales Upgrade-Routing
│       ├── utils/
│       │   ├── validate.js          # Schema-Validierung (Links, User-Settings)
│       │   ├── atomicWrite.js       # tmp+rename
│       │   └── hash.js              # hash-Erzeugung / File-Name-Helper
│       ├── stores/
│       │   ├── UsersStore.js        # users.json lesen/validieren/atomar schreiben
│       │   ├── UserFileStore.js     # per-user <hash>.json lesen/schreiben/validieren
│       │   └── SystemConfigStore.js # siehe Config.js (ggf. vereinfacht in Config.js)
│       ├── services/
│       │   └── HealthService.js     # Serverseitiger HTTP-Check (ein Loop pro Link, pro beobachtetem Benutzer)
│       ├── websocket/
│       │   └── LinksWebSocket.js    # noServer, pro Benutzer scoped, Snapshot + Updates
│       └── routers/
│           ├── index.js             # Aggregation + Init-Orchestration
│           ├── FrontendRouter.js    # Prod: statisch · Dev: Vite-Middleware
│           ├── HealthRouter.js      # GET /api/health
│           ├── LinksRouter.js       # GET/POST/PUT/DELETE/PATCH /api/links*
│           ├── UsersRouter.js       # /api/users (CRUD-lite, Admin/Parent-Rules)
│           ├── SettingsRouter.js    # GET/PUT /api/settings (System, Admin-only PUT)
│           └── UserRouter.js        # GET/PUT /api/me (User-Settings, Eigentümer)
├── frontend/                        # React-App (aus frontend-react/ umbenannt)
│   ├── index.html  package.json  vite.config.js
│   ├── public/config/icons.json languages.json translations/{de,en}.json
│   ├── public/fonts/                 # Sofia Sans + JetBrains Mono + Sora (aus rag-qdrant-mcp, woff2)
│   └── src/style/                    #   --font-sans/--font-mono/--font-sora + @font-face
│   └── src/
│       ├── main.jsx  App.jsx
│       ├── router/                 # react-router-dom (/home, /settings, /picker)
│       ├── api/links.js  api/settings.js  api/users.js
│       ├── hooks/useLinksStream.js  useSettings.js  useEditLinks.js  useUser.js
│       ├── components/
│       │   ├── PickerScreen.jsx     # Benutzerauswahl (Tag-Zustand)
│       │   ├── TopNav.jsx           # Brand, Avatar, Edit-Toggle, Picker-Button
│       │   ├── HomePage.jsx         # Baum-Rendering + Edit-Mode-Layer
│       │   ├── HomeLink.jsx         # Baum-Rendering (read-only + Edit-Layer)
│       │   ├── EditLinkForm.jsx     # Modal: Label/URL/Icon/Children
│       │   ├── DeleteConfirm.jsx
│       │   ├── TreeSortableNode.jsx # Sortable pro Container
│       │   ├── SettingsPage.jsx     # /settings (System / User / Users)
│       │   ├── UserForm.jsx         # Metapfad: User-Einstellungen bearbeiten
│       │   └── ui/btn/modal/toast
│       └── services/theme.js        # Apply-User-Theme (CSS-Vars + backgroundImage)
├── compose.yml  compose-dev.yml     # 1 Service: Server (Dev: Vite-Middleware)
└── .docs/PLAN/PLAN_UPDATE.md
```

**Legacy-Hinweis:** `legacy/` (Vanilla-Altfrontend `frontend-vanilla/` + alte Server-Dateien) wird in Phase 5/6 ersetzt — siehe §12.

---

## 4. Die JSON-Dateien

Drei JSON-Arten (statt zweier, durch den Multi-User-Ausbau):

### 4.1 `data/config.json` (System-Settings, admin-only)

```json
{
  "server": { "port": 3100, "debug": true, "publicPath": "/" },
  "health": { "enabled": true, "intervalSec": 30, "timeoutMs": 10000, "concurrency": 8 },
  "limits": { "maxDepth": 4, "maxEntries": 500, "maxUsers": 50 },
  "paths": {
    "configFile": "data/config.json",
    "usersFile": "data/users.json",
    "userFolder": "data"
  }
}
```

**Konfig-Pfade** — drei Dateipfade, alle per Env ODER Config änderbar, in der Settings-UI
sauft **nur angezeigt** (read-only, nicht editierbar):

| Key | Env-Override | Default |
|---|---|---|
| `paths.configFile` (system-config-datei) | `HOME_CONFIG_PATH` | `data/config.json` |
| `paths.usersFile` (user-config-datei, Registry) | `HOME_USERS_PATH` | `data/users.json` |
| `paths.userFolder` (UserFileStore-folder) | `HOME_USER_FOLDER` | `data` |

Regeln:
- Pfade sind **relativ zum Projekt-Root** (das Verzeichnis mit `server/` und `frontend/`),
  absoluate Pfade werden ebenfalls akzeptiert (per `path.resolve` aufgelöst).
- UI zeigt die **aufgelösten absoluten Pfade** (read-only Info-Zeile) + den effektiven
  Quelle-Badge (`env`/`config`/`default`).
- Env-gelockt (UI read-only): `SERVER_PORT`, `SERVER_DEBUG`; Pfade: per Env fixierbar, per Config fixierbar, **gar nicht in der UI editierbar**.
- Runtime-änderbar (wirken sofort): `health.*`, `limits.*`.
- Restart-Pflicht: `server.port`, `server.publicPath`.
- Persistenz: `atomicWrite`; die Datei ist gitignored.
- `Config` emittiert `change` (`{changed: [...]}`).
- **Erzeugung beim Start:** Ist `data/config.json` (d. h. der aufgelöste `paths.configFile`)
  nicht vorhanden, wird er beim Bootstrap mit Defaults **anlegt** (inkl. Eltern-Verzeichnissen).
  Ist eine Env gesetzt, gilt die Env-Pfade-Sicht (Config wird nicht überschrieben).

### 4.2 `data/users.json` (Benutzer-Registry, Pfad = `paths.usersFile`)

```json
[
  {
    "id": "<uuid>",
    "hash": "a1b2c3d4e5f60718",
    "isAdmin": true,
    "createdBy": null,
    "createdAt": "2026-12-03T18:00:00.000Z"
  }
]
```

Der Pfad ist konfigurierbar (`HOME_USERS_PATH` / `paths.usersFile`, Default `data/users.json`).
**Fehlt die Datei beim Start, wird sie automatisch mit `[]` erzeugt** (gleiche
Erzeugungsstrategie wie config.json) — anschließend legt der Bootstrap den initialen
Admin-Benutzer an.

Regeln:
- id: `crypto.randomUUID()`; hash: `crypto.randomBytes(8).toString('hex')` (16 Zeichen).
- `createdBy`: `id` des Erstellers oder `null` für den initialen Benutzer.
- api-Sicht für Picker (nicht-admin): `{ id, name, avatar, isAdmin, createdBy, createdAt }` —
  **hash versteckt** für alle außer Admins; Admins sehen es zusätzlich.

### 4.3 `<userFolder>/<hash>.json` (User-Datei: User-Settings + Links)

Pfad: `paths.userFolder` (`HOME_USER_FOLDER`, Default `data/`). Der Folder wird beim
Bootstrap automatisch erstellt (`mkdir -p`), falls fehlt.

```json
{
  "id": "<uuid>",
  "name": "Admin",
  "avatar": "",
  "backgroundImage": "",
  "radius": 10,
  "primaryColor": "#3b82f6",
  "secondaryColor": "#60a5fa",
  "links": [
    {
      "id": "<uuid>",
      "label": "AI",
      "icon": "box",
      "url": "http://ai.home",
      "expanded": true,
      "children": [
        { "id": "<uuid>", "label": "Open Web UI", "url": "http://ai.home", "children": [] }
      ]
    }
  ]
}
```

Regeln:
- Das Format der Links-Liste ist identisch zum bisherigen `legacy/frontend-vanilla/public/config/home_links.json`
  (label/url/icon/expanded/children), plus stabile `id`.
- User-Settings-Felder:
  - `name`: 1–64 Zeichen, required.
  - `avatar`: optional; entweder SVG-Icon-Name aus `icons.json` ODER Bild-URL (http/https, max 512 Zeichen).
  - `backgroundImage`: optional; http/https-URL oder leer, max 512 Zeichen.
  - `radius`: int 0–30 (Default 10).
  - `primaryColor` / `secondaryColor`: hex `#rrggbb` (Default: `#3b82f6` / `#60a5fa`).
- Unbekannte Felder werden erhalten, aber nicht verändert.
- Keine Zyklen (baumartig).
- `links` darf leer sein; max. `limits.maxEntries`, max. Depth `limits.maxDepth`.
- Schreibzugriff: nur der Owner (sonst 403); der initiale Benutzer bleibt nicht löschbar.

---

## 5. Backend-Implementation

### 5.1 Config (`src/Config.js`) — Env > config.json > Defaults

- Param-Tabelle: `server` (port, debug, publicPath), `health` (enabled, intervalSec, timeoutMs, concurrency),
  `limits` (maxDepth, maxEntries, maxUsers), `paths` (configFile, usersFile, userFolder).
- `parseEnvValue` (boolean/int/number/string), `envLocked` (z. B. SERVER_PORT → lock);
  Env-Overrides für Pfade: `HOME_CONFIG_PATH`, `HOME_USERS_PATH`, `HOME_USER_FOLDER`.
- Pfade werden beim Resolve absolut relativ zum Projekt-Root aufgelöst und
  auf `valid` (non-empty string) geprüft.
- `getSettings()` → Validated Snapshot inklusive `paths` (aufgelöste absolute Pfade +
  effektiver Quelle-Badge (`env`/`config`/`default`)) — Pfade werden **immer** angezeigt,
  aber nie aus der UI editierbar.
- `updateSettings(patch)`: strip Env-gelockte Felder + strip Pfade (immer verworfen, UI-read-only) → merge → validate → persist (atomic) → emit `change` → `{ applied, restartRequired }`.
- **Bootstrap-Phase (beim Start):** ist die aufgelöste config-datei nicht vorhanden →
  Default-config.json mit Defaults anlegen. ist `paths.usersFile` fehlt → `[]` anlegen.
  sind (beide) vorhanden → normal laden.
- `.env` korrigiert: entfernt `MQTT_*` (ungenutzt), `FRONTEND_SERVER_PORT`, `UI_DEV_PORT`,
  `SERVER_FRONTEND_PATH`, `HOME_LINKS_ROOT` (ersetzt durch `HOME_USER_FOLDER`),
  neu: `HOME_CONFIG_PATH`, `HOME_USERS_PATH`, `HOME_USER_FOLDER`, `HOME_INITIAL_USER_NAME`,
  `HEALTH_ENABLED`, `HEALTH_INTERVAL_SEC`, `HEALTH_TIMEOUT_MS`, `HEALTH_CONCURRENCY`.

### 5.2 UsersStore (`src/stores/UsersStore.js`)

- `load()` → read `paths.usersFile` (defensive: fehlend → `[]`, corrupt → error-log, `[]`).
- `create({ name }, creatorId)` → unter `limits.maxUsers`: generiere `id`, `hash`, `createdAt` →
  erstelle `<userFolder>/<hash>.json` mit Defaults (`links: []`) → persist (atomic) → emit `change`.
- `delete(id)` → nur wenn `createdBy === creatorId` (bzw. wenn id === initial → verboten) — else `403`.
- `update(id, { isAdmin })` → nur Admins ändern `isAdmin` (Admin-Toggle, Restart NICHT nötig).
- `getAll()` → validated Liste (ohne hash für Nicht-Admins).
- Rollback-Strategie: alle Writes atomic; bei Fehlern die alte Datei erhalten.

### 5.3 UserFileStore (`src/stores/UserFileStore.js`)

- `load(userId)` → validiert `<userFolder>/<hash>.json` über UsersStore → validated Snapshot;
  korrupt → error-log + Default-Objekt (kein Crash).
- `save(userId, next)` → validiert (Schema × limits) → atomic write → in-memory state → emit `change`.
- Baum-Helfer: `getLinks(userId)`, `getById(userId, linkId)`, `findParent`, `walk` —
  **alle Schreibzugriffe über LinksStore** (kein direkter Direktzugriff außerhalb dieses File).

### 5.4 HealthService (`src/services/HealthService.js`)

**Kern-Garantie: Kein Client pollt jemals. Das Polling findet ausschließlich serverseitig statt — und dort pro Link, nicht pro Benutzer.**
Unter keinen Umständen läuft ein Polling-Loop auf Benutzerebene, noch einmal pro Browser-Tab oder -Instanz. Die Client-seitigen 5-Sekunden-Polls des heutigen `HomeLink.jsx` (`POST /metrics`) werden vollständig entfernt; der Browser erhält seine Status ausschließlich als Websocket-Nachrichten.

- **Eines Loop pro Link** — jeder Link mit konfigurierter URL erhält einen eigenen Loop
  (`linkId → { timer, nextFireAt, status, checkedAt }`), der alle `health.intervalSec`
  (Default 30 s) prüft. Kein User-Loop iteriert alle Links, keine Tab-Anzahl multipliziert Loops.
- **Lebenszyklus an die Aufgabensicht gebunden, nicht an Tabs:** ein Benutzer gilt als
  „beobachtet“, solange mindestens ein WS-Client mit ihm verbunden ist. Für jeden so
  beobachteten Benutzer werden die Links-Loops der aktuell sichtbaren Links erzeugt
  (`watch(userId)`); beim ersten WS-Close eines Users (`connections` → 0) werden **alle**
  Links-Loops dieses Users gestoppt (`stop()`). Weitere Tabs/Instanzen erhöhen nur
  den Verbindungs-Zähler — **keinen** eigenen Loop, **kein** zusätzliches Polling.
  Ein Tag mit 20 offenen Tabs = exakt **n Links** Loops, nicht 20n.
- **Straggler-Jitter pro Link:** jedes Links-Loop startet leicht versetzt
  (`intervalSec + (hash(linkId) % intervalSec)` Sekunden), damit beim ersten
  Connect nicht alle Links gleichzeitig feuern.
- **Link-Erzeugung/-Verbrauch:** ein neuer Link (Reorder/Update/Add per
  REST) startet seine Links-Loops sofort (sofortiger Check beim Erzeugen); ein
  gelöschter/geänderter Link stoppt sein Loop und ggf. neu an.
- **Asynchron in der Loop-Runde:** jeder Loop-Check ist pro Link unabhängig
  (eigene Timeouts via `AbortController` mit `health.timeoutMs`, Default 10000 ms,
  mehrere Links dürfen parallel prüfen). Drosselung über global max parallele
  Checks (`health.concurrency`, Default 8) als Semaphore — verhindert eine
  Link-Flut (z. B. 50 Links eines Users) gleichzeitig.
- Status = `up` (Antwort empfangen, Status < 400) / `down` (timeout/error/≥400) / `unknown` (in-flight).
- Dedup: nur wenn sich `status` dieses Link gegenüber dem letzten Cache ändert,
  wird ein `update`-Event emittiert (kein Flackern). Der Snapshot beim Connect enthält
  die gecachten Statuses (`this.status`).
- `start()` / `stop()` meistern das komplette Set der Links-Loops; `stop()` beim
  Shutdown clearn alle Timer.

### 5.5 LinksWebSocket (`src/websocket/LinksWebSocket.js`)

- `WebSocketServer({ noServer: true })` — zentrales Upgrade-Routing in `Server.js` (`/links?user=<id>`).
- On connect: `{ type: 'snapshot', data: { userId, settings, links, health } }`.
- Auf Changes für diese Benutzer → `{ type: 'links', data: { userId, settings, links, health } }` broadcast.
- Health-Updates → `{ type: 'health', data: { userId, links: { [id]: { status, checkedAt } } } }`.
- Clients eines Users sind nie an anderen Users gebunden (Scoping).
- Graceful close (terminate + wss.close).

### 5.6 Routers

**LinksRouter** (`/api/links`) — user-scoped (header `X-User-Id`):

| Methode | Route | Body | Quelle |
|---|---|---|---|
| GET | `/api/links` | — | Links-Liste für den selektierten Benutzer |
| POST | `/api/links` | `{ label, url?, icon?, expanded?, children? }` | Root-Eintrag |
| POST | `/api/links/:id/children` | `{ label, url?, icon?, expanded?, children? }` | Kind-Eintrag |
| PUT | `/api/links/:id` | `{ label?, url?, icon?, expanded?, children? }` | Partial-Update (inkl. Children-Merge) |
| DELETE | `/api/links/:id` | — | 204 |
| POST | `/api/links/reorder` | `{ items: [...] }` | Vollbaum im neuen Zustand |

**UsersRouter** (`/api/users`) — Admin-only auf mutierende Endpunkte:

| Methode | Route | Body | Quelle |
|---|---|---|---|
| GET | `/api/users` | — | Picker-Liste (id, name, avatar, isAdmin, createdAt, isCreator) — hash only Admins; `isAdmin-und abgeleitet` sichtbar |
| POST | `/api/users` | `{ name }` | **nur Admin** → erzeugt Benutzer + `<hash>.json` (Defaults) |
| DELETE | `/api/users/:id` | — | **nur der Ersteller** → löscht User-Datei + Registry-Eintrag |
| PUT | `/api/users/:id` | `{ isAdmin }` | **nur Admin** → Admin-Toggle |

**UserRouter** (`/api/me`) — Eigentümer-only:

| Methode | Route | Body | Quelle |
|---|---|---|---|
| GET | `/api/me` | — | `{ id, name, avatar, isAdmin, settings: {...}, links: [...] }` |
| PUT | `/api/me` | `{ name?, avatar?, backgroundImage?, radius?, primaryColor?, secondaryColor? }` | Eigentümer-Update von User-Settings |

**SettingsRouter** (`/api/settings`) — system settings:
- GET: alle System-Settings (ohne envLocked-Werte wie sie gesetzt sind).
- PUT: nur-Admin; Restart-Pflicht-Felder auswerten (`{ applied, restartRequired }`).

**HealthRouter** — `GET /api/health`: `{ alive, uptimeSec, version }`.

**FrontendRouter** — Prod: `express.static(dist)` + SPA-Fallback; Dev: Vite middlewareMode.

### 5.7 Server (`src/Server.js`)

- `createServer(expressApp)` + zentrales `upgrade`-Event: `/links` → LinksWebSocket, sonst → Vite HMR delegiert.
- Middleware: JSON Limit 256 KB; FrontendRouter zuletzt; 404/500-Handler (`{ error, code }`).
- Security-Header wie Referenz (X-Frame-Options, X-Content-Type-Options, in Prod CSP).
- Init-Flow: `Config.bootstrap()` (erzeugt fehlende Config-Dateien, dann `Config.load()`) →
  `UsersStore.init()` (User-Folder `mkdir -p`, initialer-Start-Bootstrap) → `Server` listen → Vite HMR nur in Dev.
- Startup (Bootstrap) — **Config-Dateien erzeugen bei Start**:
  1. **System-config.json fehlt** → Defaults anlegen (mit `paths`), atomic write, Parent-Dirs erstellen.
  2. **users.json fehlt** → mit `[]` anlegen (atomic). Danach:
     Benutzer anlegen (leer/nicht dahin vorhanden):
     - Initialen Benutzer anlegen falls leer: Name aus `HOME_INITIAL_USER_NAME`, Default `"Admin"`,
       isAdmin = true, createdBy = null, bei existierenden Einträgen bleibt alles unverändert.
     - Initialen User-Datei (`<userFolder>/<hash>.json`) anlegen mit Default-Settings.
     - Falls Legacy-`legacy/frontend-vanilla/public/config/home_links.json` vorhanden: Links (mit stabilen
       IDs) in die erste User-Datei kopieren.
  3. User-Folder falls fehlt → `mkdir -p`.
  4. Frontend ausliefern.

---

## 6. Frontend-Implementation

### 6.1 Picker-Screen & Tag-Speicherung (neu)

- Beim App-Start: `localStorage['lanhome.user'] = { id, date }` lesen.
  - `date === heute (browser-lokal)` → Benutzer automatisch ausgewählt; App-Rendering sofort.
  - Sonst → **PickerScreen** (full-screen): "Wer bist du?" mit Benutzer-Liste
    (Name + Avatar-SVG + "Admin"-Badge). Klick → `localStorage` schreiben,
    Activity/Theme anwenden, App rendern.
  - "Benutzer wechseln": Button im TopNav (Avatar-Dropdown) → Picker öffnet → Wechsel
    löscht den Tag-Schlüssel oder überschreibt ihn mit neuen id.
- Picker-Zustand blockiert alles andere (z. B. in `/home` nicht renderbar ohne Auswahl).
- Benutzerliste wird via `GET /api/users` (mit `createdBy` nicht sichtbar für Picker-Pfad) geladen.

### 6.2 TopNav / Theme

- TopNav zeigt, wenn ausgewählt: Avatar (aus `avatar`-Feld), Name, Edit-Mode-Toggle,
  User-Picker-Button, Theme-Toggle, Language-Switcher.
- Theme (CSS-Vars) aus dem User-Datei-Snapshot (`useThemeFromUserSettings`):
  - `--color-primary` setzt aus `primaryColor` (saturation fixed wie in Rag-MCP),
  - `--color-secondary` aus `secondaryColor`,
  - `--radius` aus `radius`,
  - `background-image`-CSS aus `backgroundImage` (Body::before mit `cover` + Overlay).
- Theme wird von der User-Datei abgeleitet (`useTheme`) — gespeichert nur im Snapshot.

### 6.3 HomePage / Edit-Mode / Drag'n'Drop / Forms

- HomePage hängt `useLinksStream(selectedUserId)` ein; `items` und `health` aus dem Hook.
- Edit-Mode (Toggle im TopNav): jeder Knoten bekommt: Drag-Handle, ✏️ Bearbeiten, 🗑 Löschen, **+** Kind.
- Stattdessen sind in read-only Modi kein Edit-Layer sichtbar.
- Sortier-Ansicht: ein Sortable-Container pro Liste (Root + Kinder), `sortablejs` mit `handle: '.sortable-handle'`.
- Reorder-POST mit dem kompletten neuen Baum (`{ items }`) nach `onEnd` —
  Optimistischer Vorlauf; WS-Snapshot setzt autoritative Daten.
- EditLinkForm: Modal; Felder Label/URL/Icon (Select aus icons.json)/Children-readonly.
- DeleteConfirm: Bestätigung mit Label + Anzahl Kinder; bei Löschen eines Kindes mit weiterführenden Children
  wird aufgelistet, was mitgelöscht wird.
- HomeLink: neues Rendering-Pattern ohne `setInterval`-Polling:
  - Health-Icon-Farbe aus `health[id].status` (grün/rot/grau).
  - Tooltip zeigt Checked-At.
  - Expanded/Collapsed-Toggle bleibt per Klick.

### 6.4 Settings-Seite (neu)

`/settings` mit Drei-Tab-System:

- **System (Admin-only):** Server-Port (Restart), Debug, PublicPath (Restart), Health
  (enabled/interval/timeout/concurrency), Limits (maxDepth/maxEntries/maxUsers).
  Env-Lock-Badges zeigen Quelle (z. B. `SERVER_PORT`).
- **Dateipfade (read-only, für alle):** `paths.configFile` (system-config-datei),
  `paths.usersFile` (user-config-datei, Registry), `paths.userFolder` (UserFileStore-folder)
  → aufgelöste absolute Pfade als Info-Zeilen + Env-Badge, **nicht editierbar**.
  Änderungen nur über Env (`HOME_CONFIG_PATH` / `HOME_USERS_PATH` / `HOME_USER_FOLDER`)
  oder manuelle `data/config.json`-Bearbeitung.
- **User (Eigentümer):** Name, Rundheit (range 0–30), Primärfarbe, Sekundärfarbe (ColorPicker),
  Hintergrundbild (URL + Vorschau), Avatar (Icon-Picker aus icons.json + URL-Fallback).
  → gespeichert per `PUT /api/me`.
- **Benutzer (Admin):** Liste mit `+ Benutzer hinzufügen`-Button (Name-Feld),
  Admin-Toggle pro Benutzer, Löschen-Button nur für die eigenen (createdBy === mich)
  Kinder (parent/child) — im UI als "Nur Ersteller darf löschen". Eigene+initiale Einträge nicht löschbar.

### 6.5 API-Client — aus Section 6 abgeleitet (quasi fix)

- `api/links.js`: alle Links-CRUD + reorder, user-scoped (Header `X-User-Id`).
- `api/users.js`: `getUsers()`, `createUser({ name })` (admin), `deleteUser(id)` (owner), `updateUser(id, { isAdmin })` (admin).
- `api/me.js`: `getMe()`, `updateMe({ name, avatar, backgroundImage, radius, primaryColor, secondaryColor })`.
- `api/settings.js`: `getSettings()` (admin-only GET für nur-System-Info; Picker braucht nicht).
- Errors in einer `ApiError`-Klasse auswerten.

### 6.6 Sprache / CSS / Fonts (aus rag-qdrant-mcp übernommen)

- **Fonts:** komplette Font-Dateien aus `/home/mk/projects/rag-qdrant-mcp/frontend/src/style/fonts/`
  ins React-Frontend kopieren (`frontend/public/fonts/`) mit:
  - `@font-face` für **Sofia Sans** (latin, gewichte 100/200/300/regular/500/600/700/800/900)
    und **JetBrains Mono** (100/200/300/regular/500/600/700/800) — beides wie in der Referenz;
  - **Sora** (100/200/300/regular/500/600/700/800) — als CSS-Variable verdrahtet (`--font-sora`),
    auch wenn sie (wie in der Referenz) aktuell kein Element bindet;
  - CSS-Variablen (wie in der Referenz):
    `--font-sans: "Sofia Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;`
    `--font-mono: "JetBrains Mono", ui-monospace, "SF Mono", "SFMono-Regular", Menlo, Consolas, monospace;`
    `--font-sora: "Sora", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;`
  - Bestehende Font-Assoziationen (Inter/Rubik/etc.) aus dem Alt-Frontend entfernt —
    der Alt-Font-Satz (`Rubik` + eigene woff2) wird durch die Referenz-Fonts ersetzt.
- i18n-Keys erweitern: `picker.title`, `picker.selectUser`, `picker.currentUser`,
  `picker.dayReminder`, `settings.system`, `settings.user`, `settings.users`,
  `settings.restartRequired`, `settings.envLocked`, `settings.dangerDelete` (Löschen),
  `home.addChild`, `home.editLink`, `home.deleteLink`, `home.confirmDelete`, `home.exitEdit`,
  etc. — de/en parallel.
- CSS: Picker-Screens, Settings-Pages, Edit-Mode-Buttons, Sortable-Handles, Background-Image
  Overlay, Status-Farbe, Font-Variables (s. o.).

---

## 7. Websocket-Protokoll (user-scoped)

```jsonc
// Client → Server: kein Commanding — nur Connection-String: /links?user=<id>
// Server → Client (Snapshot auf Connect)
{ "type": "snapshot", "data": { "userId": "<id>", "settings": { "name": "...", "radius": 10, "primaryColor": "#...", "secondaryColor": "#...", "backgroundImage": "...", "avatar": "..." }, "links": [...], "health": { "<id>": { "status": "up|down|unknown", "checkedAt": "..." } } } }

// Server → Client (Links-Änderung)
{ "type": "links", "data": { "userId": "<id>", "settings": {...}, "links": [...], "health": {...} } }

// Server → Client (User-Settings-Änderung)
{ "type": "settings", "data": { "userId": "<id>", "settings": {...}, "links": [...] } }

// Server → Client (Health-Status-Änderung)
{ "type": "health", "data": { "userId": "<id>", "health": { "<id>": { "status": "up|down|unknown", "checkedAt": "..." } } } }
```

Regeln:
- Snapshot nur auf Connect, nicht pro heartbeat.
- Health nur bei Änderung → kein Push-Flackern.
- Keine Client-→-Server-Events per WS — alle Writes via REST.
- Beim disconnect eines Users: Health-Polling nur stoppen, wenn kein anderer WS verbunden.
- Alle WS-Messages tragen die `userId` (für Debugging und Verifikation).

---

## 8. Bootstrap / Migration

**Keine Auto-Migration aus der Alt-Datei (Entscheidung: Initial leer).** Der initiale
Benutzer startet bewusst mit leerem `links: []`. Die bisherige
`legacy/frontend-vanilla/public/config/home_links.json` bleibt unverändert liegen (wird nicht
übernommen, nicht entfernt, nicht in den initialen Benutzer übernommen).

Beim ersten Start (`users.json` fehlt/leer) — vorher erzeugen:
1. `data/config.json` fehlt → Defaults anlegen (atomic write, `paths` enthalten).
2. `data/users.json` fehlt → mit `[]` anlegen (atomic write).
3. `data/` (userFolder) fehlt → `mkdir -p`.

Danach (`users.json` fehlt/leer):
1. Initialen Benutzer anlegen:
   - `id = randomUUID`, `hash = 16-char hex`, `isAdmin = true`, `createdBy = null`, `createdAt = now`.
   - Name aus `HOME_INITIAL_USER_NAME` (Default `"Admin"`).
2. User-Datei `<userFolder>/<hash>.json` erzeugen: Default-Settings, **`links: []` (initial leer)**.
3. Wechselartiges Fallback-Logging beim Lesen fehlender/korrupter Files.

Für **neue** Benutzer: User-Datei mit leerer `links: []` und Default-Settings (kein Migration).

---

## 9. Benutzermodell & Berechtigungen

**Berechtigungsmatrix:**

| Aktion | Admin | Eigentümer | anderer User |
|---|---|---|---|
| Eigene Links/User-Settings lesen | ✓ | ✓ | — |
| Eigene Links/User-Settings bearbeiten | ✓ (für sich selbst) | ✓ | ✗ (403) |
| Benutzer anlegen | ✓ | ✗ | ✗ |
| Benutzer löschen (createdBy = mich) | ✓ (nur eigenes Kind) | ✓ (nur eigenes Kind) | ✗ |
| Benutzer anlegen (erstellen) | ✓ | ✗ | ✗ |
| isAdmin ändern | ✓ (nur Admin) | ✗ | ✗ |
| System-Settings ändern | ✓ | ✗ | ✗ |
| Benutzerliste lesen (Picker) | ✓ | ✓ (ohne hash) | ✓ (ohne hash) |
| Namen anderer ändern | ✗ | ✗ | ✗ |

**Regeln (server-seitig erzwungen):**
- `X-User-Id` Header aus dem Client, validiert serverseitig gegen `users.json`.
- User-Identity wird über den Header transportiert (kein Auth-System). Die Picker-Auswahl
  ist Soft-UX; die Server-weite Security ist nicht vollständig — gleiche
  Annahmen wie Dashboard-Bereich (LAN-Proxy mit Auth vor dem Proxy schützt den Server).
- Keine Passworte — siehe §13.

**Initialer Benutzer:**
- Immer Admin (Gründung-Schritt); createdBy = null; nicht löschbar.

**Day-based Browser-Auswahl:**
- localStorage-Key `lanhome.user` mit `{ id, date }` (`date` = browser-lokaler ISO-Tag).
- Beim App-Start: wenn `date === heute` → Auto-Select, sonst Picker.
- Bei Picker-Wechsel: localStorage neu schreiben (überschrieben heute).

---

## 10. Env / .env / .env.example

- `.env` (repo-root, gitignored):
  - `SERVER_DEBUG=true`, `SERVER_PORT=3100`, `SERVER_WEBSERVER_ENABLE=true`
  - `HOME_CONFIG_PATH=data/config.json` (system-config-datei)
  - `HOME_USERS_PATH=data/users.json` (user-config-datei / Registry)
  - `HOME_USER_FOLDER=data` (UserFileStore-folder)
  - `HOME_INITIAL_USER_NAME=Admin` (Default — nur Initialisierung)
  - `HEALTH_ENABLED=true`, `HEALTH_INTERVAL_SEC=30`, `HEALTH_TIMEOUT_MS=10000`, `HEALTH_CONCURRENCY=8`
  - `VITE_WS_HOST`, `VIRTUAL_HOST`, `VIRTUAL_PORT` (behalten)
- `.env.example` (Commit): dokumentierte Version (gleicher Key-Satz mit Defaults kommentiert).
- `config/types.json` / `default.conf`: entfernen (ersetzt durch Config.js-Param-Table).
- `MQTT_*`, `FRONTEND_SERVER_PORT`, `UI_DEV_PORT`, `SERVER_FRONTEND_PATH`: entfernen.
- `update_indentation.js`: entfernen.

---

## 11. Docker / Compose / Legacy

- **`compose.yml` (prod)**: 1 Service `home_server` — Build `server/Dockerfile`,
  `command: node --env-file=../.env index.js`, `NODE_ENV=production`,
  Volumes `.:/app`, `./data:/app/data`, `proxy_default` (ext.).
  - Port: `${SERVER_PORT}:${SERVER_PORT}`.
- **`compose-dev.yml`**: gleiche Service-Definition, aber `NODE_ENV=development`
  (Vite als Middleware im Server), kein eigener Frontend-Container.
- `server/Dockerfile` + `docker-compose-server.yml` neu (Prod/Dev geteilt).
- `frontend/Dockerfile` + `docker-compose-frontend.yml` löschen.
- `legacy/frontend-vanilla/` Vanilla-Altfrontend (js/css/fonts/images/public) — nach erfolgreicher
  Verifizierung durch React-App löschen.

---

## 12. Phasen & Sub-Agent-Workflow (SEQUENZIELL)

Die Implementierung läuft über **sequentielle Sub-Agenten**. Prozessregel:
- **Schritt N beginnt erst, wenn Schritt N-1 erfolgreich abgeschlossen und verifiziert ist.**
- Jeder Schritt hat eine feste Aufgabe samt Definition of Done.
- Verzögerung/Blockade → Subagent berichtet es → Plan angepasst.

> **Phase 0 entfällt** — der initiale Benutzer startet bewusst leer (Entscheidung: kein Seed aus der Alt-Datei). Es wird kein Migration-Skript benötigt.

| Phase | Subagent-Rolle | Pflichtaufgabe | Definition of Done |
|---|---|---|---|
| **1** Config & Structure | Scaffolding-Agent | `server/src/`-Skelett: `index.js`, `Logger.js`, `Config.js`, `Server.js`, `routers/index.js` + `FrontendRouter.js` + `HealthRouter.js`; neues `Dockerfile`; `update_indentation.js` löschen | `npm run start` (Dev-Mode) startet; `GET /api/health` → `{ alive: true }`; Vite-Middleware in Dev funktioniert; Prod-Build-Path separat prüfbar via `NODE_ENV=production` Build einmalig |
| **2** Users-Core | Users-Agent | `UsersStore.js` (load/create/delete/update/load-after-restart), Initial-User-Bootstrap (`HOME_INITIAL_USER_NAME` default Admin), UserFileStore (Default-File-Erzeugung), `validate.js` (user-settings + links schema), Validation-Tests | `data/users.json` wird bei Erstanlage erzeugt; Startup erzeugt initialen Admin-Benutzer; Unit-Tests grün (CRUD-lite + delete-regel) |
| **3** Links & Health & WS | Backend-Features-Agent | `LinksRouter` (user-scoped CRUD + reorder + children), `HealthService` (ein Loop pro Link, pro beobachtetem Benutzer), `LinksWebSocket` (`/links?user=<id>`), `HealthRouter`-Erweiterung (Aggregate), `Settings-`Router (System-Settings + Admin-Gate), `UserRouter` (me) | Alle Routes via curl: GET/POST/PUT/DELETE; Health-Updates über WS (Client mit `?user=` empfängt Status); Tests (Store, Router, WS) grün |
| **4** Frontend-Base + Picker | Frontend-Base-Agent | Vorlagen-Blaupause aus alten Files übernehmen: `frontend/` aus `frontend-react/` umbenannt (erledigt); `react-router-dom` einrichten; TopNav; Theme-Apply-Service; Picker-Screen + Tag-Storage; `useLinksStream`; Theme-CSS-Vars + Background | `GET /home` (nach Picker) rendert Links einer Selektion; Picker-Screen blockiert `/home` ohne Auswahl; CSS-Vars aus dem User-Datei-Snapshot |
| **5** Edit-Mode + Drag'n'Drop | Edit-Agent | Edit-Layer (Drag-Handle, Edit/Delete/Add-Child Buttons), EditLinkForm + DeleteConfirm, sortablejs (Container pro Node-Liste), Reorder-POST + WS-Resync, Health-Icon-Farben | Eintrag hinzufügen/bearbeiten/löschen/drag-and-drop funktioniert pro Benutzer; WS-Pushen sichtbar; Tests grün |
| **6** Settings-UI + Theme | Settings-Agent | SettingsPage mit 3 Tabs (System/User/Users), ColorPicker/Radius-Slider/Icon-Picker, EnvLockBadge, RestartBanner, User-Name-Form | Settings speichern wirkt (System-Einstellung Restart-Hinweis); User-Settings übernehmen Theme; Picker zeigt aktuelle User-Einstellungen |
| **7** Docker + Legacy-Cleanup | Ops-Agent | `compose.yml` + `compose-dev.yml` ersetzen die alten compose-dateien; `Dockerfile` finalisieren; `legacy/frontend-vanilla/` Vanilla-Alt löschen/verschieben; `README.md` aktualisieren; Final-Verifikation (Build + docker compose up + manueller Test) | `docker compose up` startet eine funktionierende App; Vanilla-Legacy nicht mehr referenziert; Tests grün |

**Wichtig:** Jeder Subagent läuft **einzeln** — der nächste Schritt ist erst
freigegeben, wenn der vorherige definiert abgeschlossen ist. Parallel-Ausführung ist
nicht vorgesehen (verhindert Merge-Konflikte und State-Inkonsistenzen).

---

## 13. Offene Entscheidungen & Verhalten außerhalb

1. **Authentifizierung: ENTSCHIEDEN — keine App-Auth.** Auswahl ist Soft-UX.
   Die WS-Clients sind identisch zu Dashboard-Betrachtungen — wer in dem LAN ist, kann
   die IP erreichen. System-Settings und Benutzer-Verwaltung werden nur serverseitig
   geprüft (Header-Identität). Schutz via LAN-Proxy/Netzwerk-Begrenzung — keine App-Auth trotz administrativem Zugriff auf Konfiguration, da keine Passwörter gewollt sind.
2. **Admin-Löschen:** Admin kann sein **eigenes Kind** (createdBy = mich) löschen; admins
   können niemals fremde Benutzerlöschen (nicht einmal mit Admin-Rolle).
3. **Initialer Benutzer:** `skipbot`-fähig — Name via Env. Immer Admin, createdBy = null,
   unveränderbar (nicht löschbar).
4. **User-Identität über Header** — vergleichbare Zuständigkeiten; kein Passwort-Alignment.
   Wenn Access-Kontrolle gewollt: hinter Proxy mit Auth/TLS.
5. **Dateipfade**: `paths.configFile`/`paths.usersFile`/`paths.userFolder` — via Env (`HOME_CONFIG_PATH`/`HOME_USERS_PATH`/`HOME_USER_FOLDER`) und Config änderbar; in Settings-UI nur read-only angezeigt. Bei fehlender Config-Datei werden alle drei beim Start erzeugt (`config.json` mit Defaults, `users.json` mit `[]`, User-Folder via `mkdir -p`).
6. **Benutzer-Migration aus Alt-Format (ENTSCHIEDEN):** Keine Migration — initialer Benutzer
   startet mit leerem `links: []`; die Altdatei `legacy/frontend-vanilla/public/config/home_links.json` bleibt
   unverändert liegen (kein Transfer, keine Migration).
7. **Reconnect-Semantik:** 2 s-Backoff, hart auf `closed` setzen (kein doppelt öffnen);
   alle asyncronen WS-Updates für denselben Benutzer werden batched (max. 1 Frame per 100 ms).
8. **Legacy-Cleanup:** Alt-`legacy/frontend-vanilla/` nicht mehr referenziert ab letzter Phase —
   behalten (umbenennen) bis USER ab verifiziert.

---

## 14. Definition of Done (abschließend)

- `docker compose up` (Prod) → öffnet `/`, Picker erscheint sofort (heute: Auswahl gespeichert).
- Initial-User-Bootstrap: `users.json` und eine `<hash>.json` existieren nach Start —
  der initiale Benutzer ist Admin mit **leerem `links: []`** (kein Seed aus der Altdatei).
- Eigentümer: Links bearbeiten + Drag'n'Drop speichern → WS pusht Updates (alle Tabs).
- Settings: Admin ändert Health/Limits → persistiert in `data/config.json`;
  Eigentümer ändert Name/Farben/Radius/Background/Avatar → CSS + Background ändern sich.
- Benutzerverwaltung: Nur Admin legt neuen Benutzer an; nur Ersteller löscht;
  nach Neustart löst sich das bestehende Auswahl-Setting sauber (localStorage Tag-Check).
- Health-Service läuft pro active Benutzer (WS-Connect-Trigger); WS-Events zeigen eine
  Statusänderung nur bei Veränderung (kein Flackern).
- Tests: `npm test` (Backend-Suite) grün; mindestens 1 Frontend-Smoke-Test grün.
