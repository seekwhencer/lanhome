import express from 'express';
import pkg from '../../package.json' with { type: 'json' };

/**
 * HealthRouter — GET /api/health
 * Liefert aliveness + Aggregat:
 *   { alive, uptimeSec, version, watchedUsers, links, health: { enabled, intervalSec, concurrency } }
 */
class HealthRouter {
    /**
     * @param {import('../Logger.js').Logger} [logger]
     * @param {{ healthService?: import('../services/HealthService.js').HealthService, config?: import('../Config.js').Config }} [options]
     */
    constructor(logger, options = {}) {
        this.label = '[HealthRouter]';
        this.logger = logger || { log: () => { }, error: () => { } };
        this.healthService = options.healthService ?? null;
        this.config = options.config ?? null;
        this.startedAt = Date.now();

        this.router = express.Router();
        this.define();
    }

    define() {
        this.router.get('/api/health', (req, res) => {
            const health = this.config?.health ?? { enabled: true, intervalSec: 30, concurrency: 8 };
            let watchedUsers = 0;
            let links = 0;
            if (this.healthService) {
                try { watchedUsers = this.healthService.getWatchedUserCount(); } catch { /* ignore */ }
                try { links = this.healthService.getWatchedLinksCount(); } catch { /* ignore */ }
            }
            res.status(200).json({
                alive: true,
                uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
                version: pkg.version,
                watchedUsers,
                links,
                health: {
                    enabled: health.enabled,
                    intervalSec: health.intervalSec,
                    concurrency: health.concurrency
                }
            });
        });
    }
}

export { HealthRouter };
