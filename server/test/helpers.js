import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Config } from '../src/Config.js';
import { HealthService } from '../src/services/HealthService.js';
import { LinksWebSocket } from '../src/websocket/LinksWebSocket.js';
import { createServer } from '../src/Server.js';
import { AppServer } from '../index.js';

export const silentLogger = { log() {}, error() {} };

export function makeTempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'home-phase3-test-'));
}

export function makeEnv(tmp, extra = {}) {
    return {
        HOME_CONFIG_PATH: path.join(tmp, 'config.json'),
        HOME_USERS_PATH: path.join(tmp, 'users.json'),
        HOME_USER_FOLDER: path.join(tmp, 'userfolder'),
        HOME_INITIAL_USER_NAME: 'Admin',
        SERVER_DEBUG: 'false',
        ...extra
    };
}

/**
 * Bootet den echten App-Stack auf einem ephemen Port (0) im \"production\"-Modus
 * (kein Vite), mit isoliertem Temp-Datenverzeichnis.
 */
export async function createTestApp(tmp, { env = {} } = {}) {
    process.env.NODE_ENV = 'production';
    const fullEnv = makeEnv(tmp, env);
    const config = new Config(fullEnv);
    const { logger, usersStore, userFileStore } = await config.bootstrapEnv({ logger: silentLogger });

    const healthService = new HealthService({ config, logger: silentLogger, usersStore, userFileStore });
    const linksSocket = new LinksWebSocket({ config, logger: silentLogger, usersStore, userFileStore, healthService });

    const app = express();
    const apiRouter = new AppServer().createApiRouter({ config, logger: silentLogger, usersStore, userFileStore, healthService, linksSocket });
    const server = createServer(app, {
        config,
        logger: silentLogger,
        apiRouter,
        linksSocket,
        healthService,
        port: 0,
        registerSignals: false
    });

    healthService.start();
    await server.start();

    const port = server.getPort();
    return {
        tmp,
        env: fullEnv,
        config,
        logger: silentLogger,
        usersStore,
        userFileStore,
        healthService,
        linksSocket,
        server,
        app,
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        initialUserId: usersStore.load()[0].id,
        async shutdown() {
            await server.shutdown();
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    };
}

export async function api(app, method, path, body, userId) {
    const res = await fetch(`${app.baseUrl}${path}`, {
        method,
        headers: {
            'content-type': 'application/json',
            ...(userId ? { 'x-user-id': userId } : {})
        },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    let json = null;
    const text = await res.text();
    if (text) { try { json = JSON.parse(text); } catch { json = text; } }
    return { status: res.status, body: json, raw: text };
}
