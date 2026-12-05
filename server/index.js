import express from 'express';
import { pathToFileURL } from 'node:url';
import { Config } from './src/Config.js';
import { Server } from './src/Server.js';
import { HealthService } from './src/services/HealthService.js';
import { LinksWebSocket } from './src/websocket/LinksWebSocket.js';
import { HealthRouter } from './src/routers/HealthRouter.js';
import { LinksRouter } from './src/routers/LinksRouter.js';
import { SettingsRouter } from './src/routers/SettingsRouter.js';
import { UsersRouter } from './src/routers/UsersRouter.js';
import { UserRouter } from './src/routers/UserRouter.js';

/**
 * AppServer — Kompositions-Root der Anwendung:
 *   importiert Config, Logger und die Stores einmalig, baut sie einmalig auf
 *   und reicht sie an Server und API-Router durch.
 */
class AppServer {
    /**
     * @param {{ env?: Record<string, string | undefined>, port?: number, logger?: { log: Function, error: Function } }} [options]
     */
    constructor({ env = process.env, port, logger } = {}) {
        this.env = env;
        this.port = port;
        this.logger = logger;
    }

    /**
     * Aggregation der API-Router.
     * HealthRouter und die Phase-3-Router (Links, Settings, Users, me) werden hier eingehängt.
     * @param {{ config: import('./src/Config.js').Config, logger: import('./src/Logger.js').Logger, usersStore: import('./src/stores/UsersStore.js').UsersStore, userFileStore: import('./src/stores/UserFileStore.js').UserFileStore, healthService?: import('./src/services/HealthService.js').HealthService, linksSocket?: import('./src/websocket/LinksWebSocket.js').LinksWebSocket }} options
     * @returns {import('express').Router}
     */
    createApiRouter({ config, logger, usersStore, userFileStore, healthService, linksSocket } = {}) {
        const router = express.Router();
        router.use(new HealthRouter(logger, { healthService, config }).router);
        if (usersStore && userFileStore) {
            router.use(new LinksRouter({ config, logger, usersStore, userFileStore }).router);
            router.use(new SettingsRouter({ config, logger, usersStore }).router);
            router.use(new UsersRouter({ config, logger, usersStore, userFileStore }).router);
            router.use(new UserRouter({ config, logger, usersStore, userFileStore }).router);
        }
        return router;
    }

    /**
     * Init-Orchestration:
     *   bootstrapEnv() (Config + Stores + initialer Admin-Benutzer)
     *   → HealthService + LinksWebSocket → Server start.
     * @returns {Promise<Server>}
     */
    async start() {
        const config = new Config(this.env);
        const { logger: appLogger, usersStore, userFileStore, initialUserCreated } =
            await config.bootstrapEnv({ logger: this.logger });

        const healthService = new HealthService({ config, logger: appLogger, usersStore, userFileStore });
        const linksSocket = new LinksWebSocket({ config, logger: appLogger, usersStore, userFileStore, healthService });

        const app = express();
        const server = new Server(app, {
            config,
            logger: appLogger,
            apiRouter: this.createApiRouter({ config, logger: appLogger, usersStore, userFileStore, healthService, linksSocket }),
            linksSocket,
            healthService,
            port: this.port,
            registerSignals: true
        });

        server.usersStore = usersStore;
        server.userFileStore = userFileStore;
        server.healthService = healthService;
        server.linksSocket = linksSocket;
        server.initialUserCreated = initialUserCreated;

        healthService.start();
        await server.start();
        return server;
    }
}

export { AppServer };

// Einstiegspunkt: nur beim direkten Start (node index.js), nicht beim Import (z. B. Tests).
const isEntryPoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntryPoint) {
    const app = new AppServer();
    await app.start();
}