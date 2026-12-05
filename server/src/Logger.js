/** Formatiert Logger-Argumente: Strings bleiben, Objekte/Errors werden lesbar. */
function formatArgs(args) {
    return args
        .map((a) => {
            if (typeof a === 'string') return a;
            if (a instanceof Error) return a.stack || a.message;
            try {
                return JSON.stringify(a);
            } catch {
                return String(a);
            }
        })
        .join(' ');
}

/**
 * Kleine konsolen-basierte Logger.
 * `log` nur bei aktiviertem Debug-Logging, `error` immer.
 */
class Logger {
    constructor({ verbose = process.env.SERVER_DEBUG === 'true' } = {}) {
        this.verbose = verbose;
    }

    log(label, ...args) {
        if (!this.verbose) return;
        const message = `${label} ${formatArgs(args)}`;
        console.log(`${new Date().toISOString()} ${message}`);
    }

    error(label, ...args) {
        const message = `${label} ${formatArgs(args)}`;
        console.error(`${new Date().toISOString()} ${message}`);
    }
}

/** Kurzer Log-Helper mit ISO-Zeitstempel (Console-basiert). */
function LOG(...args) {
    if (process.env.SERVER_DEBUG === 'false') return false;
    const ts = new Date().toISOString();
    console.log(`${ts} ${formatArgs(args)}`);
    return true;
}

export { Logger, LOG, formatArgs };
