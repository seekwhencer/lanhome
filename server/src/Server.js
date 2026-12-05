import express from 'express';
import { createServer as createHttpServer } from 'node:http';
import { FrontendRouter } from './routers/FrontendRouter.js';

/**
 * HTTP-Server (Express + httpServer) um eine expressApp herum.
 * Kapselt Security-Header, JSON-Body-Limit, API-Router, FrontendRouter,
 * Upgrade-Routing, 404/500-Handler und den Port-Listener.
 */
export class Server {
    /**
     * @param {import('express').Express} expressApp - bereits zusammengesetzte App (API-Routen dabei)
     * @param {{ config?: import('./Config.js').Config, logger?: import('./Logger.js').Logger, apiRouter?: import('express').Router, linksSocket?: import('./websocket/LinksWebSocket.js').LinksWebSocket, healthService?: import('./services/HealthService.js').HealthService, port?: number, registerSignals?: boolean }} [options]
     */
    constructor(expressApp, { config, logger, apiRouter, linksSocket, healthService, port, registerSignals = true } = {}) {
        this.label = '[Server]';
        this.log = logger || { log: () => { }, error: () => { } };
        this.app = expressApp;
        this.config = config;
        this.apiRouter = apiRouter;
        this.linksSocket = linksSocket;
        this.healthService = healthService;
        this.port = port;

        this.#applyAppMiddleware();

        this.httpServer = createHttpServer(this.app);
        // Kleiner Zustands-Marker für den upgrade-Handler (wird in start() gesetzt).
        this.serverRef = { viteServer: null };
        this.upgradedSockets = new Set();
        this.#registerUpgradeRouting();

        if (registerSignals) {
            this.#registerSignals();
        }
    }

    get viteServer() {
        return this.serverRef.viteServer;
    }

    #applyAppMiddleware() {
        // security headers auf jeder Antwort (deckt auch 404/500 ab)
        this.app.use((req, res, next) => {
            res.setHeader('X-Frame-Options', 'SAMEORIGIN');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            if (process.env.NODE_ENV === 'production') {
                res.setHeader('Content-Security-Policy', "default-src 'self'");
            }
            next();
        });

        // JSON-Body-Limit (256 KB)
        this.app.use(express.json({ limit: '256kb' }));

        // API-Router (vor dem Frontend, damit /api/* nie in die SPA abfällt)
        if (this.apiRouter) this.app.use(this.apiRouter);
    }

    #registerUpgradeRouting() {
        // Zentrales Upgrade-Routing auf dem gemeinsamen httpServer.
        this.httpServer.on('upgrade', (request, socket, head) => {
            this.upgradedSockets.add(socket);
            socket.on('close', () => this.upgradedSockets.delete(socket));

            let pathname;
            try {
                pathname = new URL(request.url, `http://${request.headers.host || 'localhost'}`).pathname;
            } catch {
                socket.destroy();
                return;
            }

            if (pathname === '/links') {
                // WebSocket-Links (user-scoped, /links?user=<id>) — LinksWebSocket noServer.
                if (this.linksSocket) {
                    this.linksSocket.handleUpgrade(request, socket, head);
                } else {
                    this.log.log(this.label, '[LinksWS] Upgrade erhalten, aber kein LinksWebSocket verdrahtet — wird geschlossen');
                    socket.destroy();
                }
                return;
            }
            // Alle anderen Upgrades (Vite HMR) übernimmt Vites eigener selektiver Listener —
            // in Dev bewusst nichts tun, in Prod ist kein Vite aktiv → Socket schließen.
            if (process.env.NODE_ENV === 'production' || !this.serverRef.viteServer) {
                socket.destroy();
            }
        });
    }

    #registerSignals() {
        const shutdownSignal = async () => {
            try {
                await this.shutdown();
            } catch (e) {
                this.log.error(this.label, 'Shutdown error:', e.message);
            } finally {
                process.exit(0);
            }
        };
        process.once('SIGTERM', shutdownSignal);
        process.once('SIGINT', shutdownSignal);
    }

    /**
     * Start: FrontendRouter einbinden → 404/500 → listen.
     * @returns {Promise<void>}
     */
    async start() {
        const frontendRouter = new FrontendRouter({ config: this.config, logger: this.log, httpServer: this.httpServer });
        await frontendRouter.init();
        this.serverRef.viteServer = frontendRouter.viteServer;
        this.app.use(frontendRouter.router);

        // 404 (nach Frontend, sieht auch /api/*-Fallbacks, die bewusst durchgelassen werden)
        this.app.use((req, res) => {
            res.status(404).json({ error: 'Not found', code: 'not_found' });
        });

        // 500
        this.app.use((error, req, res, next) => {
            this.log.error(this.label, 'Unhandled error', { error: error.message });
            res.status(error.status || 500).json({ error: 'Internal server error', code: 'internal_error' });
        });

        return new Promise((resolve, reject) => {
            const listenPort = this.port !== undefined ? this.port : (this.config ? this.config.server.port : (parseInt(process.env.SERVER_PORT, 10) || 3100));
            this.httpServer.once('error', reject);
            this.httpServer.listen(listenPort, () => {
                this.httpServer.removeListener('error', reject);
                const boundPort = this.httpServer.address()?.port ?? listenPort;
                this.log.log(this.label, `lanhome running on port ${boundPort}`);
                this.log.log(this.label, `mode: ${process.env.NODE_ENV === 'production' ? 'production' : 'development'}`);
                resolve();
            });
        });
    }

    /**
     * Clean-Shutdown: Health-Loops stoppen, WS schließen, alle offenen Sockets destroyen, httpServer schließen.
     * @returns {Promise<void>}
     */
    async shutdown() {
        this.log.log(this.label, 'Shutting down...');
        try { this.healthService?.stop(); } catch (e) { this.log.error(this.label, 'HealthService shutdown error:', e.message); }
        try { this.linksSocket?.close(); } catch (e) { this.log.error(this.label, 'LinksWebSocket close error:', e.message); }

        for (const socket of this.upgradedSockets) {
            try { socket.destroy(); } catch { /* ignore */ }
        }
        this.upgradedSockets.clear();
        if (this.serverRef.viteServer) {
            try { await this.serverRef.viteServer.close(); } catch { /* ignore */ }
        }
        await new Promise((resolve) => {
            this.httpServer.close(() => resolve());
            this.httpServer.closeAllConnections?.();
        });
    }

    getPort() {
        return this.httpServer.address()?.port ?? 0;
    }
}

/**
 * @deprecated Factory-Wrapper für `new Server(...)` — bitte direkt `new Server()` verwenden.
 * @param {import('express').Express} expressApp
 * @param {object} [options] - siehe Server-Constructor
 * @returns {Server}
 */
export function createServer(expressApp, options) {
    return new Server(expressApp, options);
}

export default Server;