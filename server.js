const express = require('express');
const mineflayer = require('mineflayer');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;

const SHARED_CONFIG = {
    host: '148.113.0.9',
    port: 25565,
    username: 'SodiumGhost',
    version: '1.21.1',
    checkTimeoutInterval: 30000
};

const TARGETS = [
    {
        id: 'main-smp',
        name: 'Main SMP',
        serverDomain: 'sodium.mcsh.gg',
        reconnectDelay: 10000,
        startDelay: 0
    },
    {
        id: 'skyblock-100',
        name: 'Skyblock 100 Days',
        serverDomain: 'minecraftskyblock.mcsh.gg',
        reconnectDelay: 15000,
        startDelay: 3000
    }
];

function log(label, msg) {
    const time = new Date().toLocaleTimeString();
    console.log(`[${time}] [KeepAliveBot:${label}] ${msg}`);
}

process.on('uncaughtException', (err) => {
    log('Process', `Uncaught exception kept alive: ${err && err.message ? err.message : err}`);
});

process.on('unhandledRejection', (reason) => {
    log('Process', `Unhandled rejection kept alive: ${reason}`);
});

function createBotController(target) {
    const state = {
        id: target.id,
        name: target.name,
        serverDomain: target.serverDomain,
        username: SHARED_CONFIG.username,
        status: 'Initializing',
        connected: false,
        lastConnectedAt: null,
        lastError: null,
        reconnectAttempts: 0,
        bot: null,
        keepAliveTimer: null,
        reconnectTimer: null
    };

    function scheduleReconnect() {
        if (state.reconnectTimer) return;
        state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            connect();
        }, target.reconnectDelay);
    }

    function cleanupAndReconnect() {
        state.connected = false;
        if (state.keepAliveTimer) {
            clearInterval(state.keepAliveTimer);
            state.keepAliveTimer = null;
        }
        const activeBot = state.bot;
        state.bot = null;
        if (activeBot) {
            try { activeBot.removeAllListeners(); } catch (e) {}
            try {
                if (activeBot._client && typeof activeBot._client.end === 'function') {
                    activeBot._client.end();
                }
            } catch (e) {}
            try { activeBot.quit(); } catch (e) {}
        }
        scheduleReconnect();
    }

    function connect() {
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }

        state.reconnectAttempts += 1;
        state.connected = false;
        state.status = `Connecting to ${target.serverDomain}...`;
        log(target.name, `Attempting connection to ${target.serverDomain} (${SHARED_CONFIG.host}:${SHARED_CONFIG.port}) as ${SHARED_CONFIG.username}...`);

        let bot;
        try {
            bot = mineflayer.createBot({
                host: SHARED_CONFIG.host,
                port: SHARED_CONFIG.port,
                fakeHost: target.serverDomain,
                username: SHARED_CONFIG.username,
                version: SHARED_CONFIG.version,
                checkTimeoutInterval: SHARED_CONFIG.checkTimeoutInterval
            });
            state.bot = bot;
        } catch (err) {
            state.lastError = err.message;
            state.status = `Create error: ${err.message}`;
            log(target.name, `Create error: ${err.message}. Retrying in ${target.reconnectDelay / 1000}s...`);
            scheduleReconnect();
            return;
        }

        bot.once('spawn', () => {
            if (state.bot !== bot) return;
            state.connected = true;
            state.lastError = null;
            state.reconnectAttempts = 0;
            state.lastConnectedAt = new Date().toISOString();
            state.status = 'ONLINE & Connected (Server Held Awake 24/7)';
            log(target.name, `Successfully logged in and spawned! ${target.serverDomain} is now held awake 24/7.`);

            if (state.keepAliveTimer) clearInterval(state.keepAliveTimer);
            state.keepAliveTimer = setInterval(() => {
                if (state.bot === bot && bot.entity) {
                    try {
                        bot.swingArm('right');
                    } catch (e) {}
                }
            }, 60000);
        });

        bot.on('kicked', (reason) => {
            if (state.bot !== bot) return;
            let reasonStr = '';
            try {
                reasonStr = typeof reason === 'string' ? reason : JSON.stringify(reason);
            } catch (e) {
                reasonStr = String(reason);
            }
            state.lastError = reasonStr;
            state.status = `Kicked: ${reasonStr}`;
            log(target.name, `Kicked / Disconnected: ${reasonStr}`);
            cleanupAndReconnect();
        });

        bot.on('end', (reason) => {
            if (state.bot !== bot) return;
            state.status = `Disconnected (${reason || 'ended'})`;
            log(target.name, `Connection closed (${reason || 'ended'}). Reconnecting in ${target.reconnectDelay / 1000}s...`);
            cleanupAndReconnect();
        });

        bot.on('error', (err) => {
            if (state.bot !== bot) return;
            state.lastError = err.message;
            state.status = `Socket error: ${err.message}`;
            log(target.name, `Socket / Protocol error: ${err.message}`);
            cleanupAndReconnect();
        });
    }

    function start() {
        if (target.startDelay > 0) {
            state.status = `Waiting ${target.startDelay / 1000}s before initial connect...`;
            setTimeout(connect, target.startDelay);
        } else {
            connect();
        }
    }

    function snapshot() {
        return {
            id: state.id,
            name: state.name,
            server: state.serverDomain,
            botUser: state.username,
            connected: state.connected,
            status: state.status,
            lastConnectedAt: state.lastConnectedAt,
            lastError: state.lastError,
            reconnectAttempts: state.reconnectAttempts
        };
    }

    return { start, snapshot };
}

const controllers = TARGETS.map(createBotController);
for (const controller of controllers) {
    controller.start();
}

app.get('/', (req, res) => {
    const bots = controllers.map((c) => c.snapshot());
    const connectedCount = bots.filter((b) => b.connected).length;
    res.json({
        service: 'SodiumSMP 24/7 Keep-Alive Ghost Bot',
        status: `${connectedCount}/${bots.length} servers held awake 24/7`,
        botUser: SHARED_CONFIG.username,
        server: bots.map((b) => b.server).join(', '),
        bots,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString()
    });
});

app.get('/health', (req, res) => {
    res.status(200).send('OK');
});

app.listen(PORT, () => {
    log('HTTP', `Web health server listening on port ${PORT}`);

    // Self-ping every 8 minutes to keep Render free tier awake 24/7 (15-minute idle limit)
    const SELF_URL = process.env.RENDER_EXTERNAL_URL || 'https://sodium-keepalive-bot.onrender.com';
    setInterval(() => {
        try {
            https.get(`${SELF_URL}/health`, (res) => {
                res.resume();
                log('HTTP', `Self-ping keep-alive status: ${res.statusCode}`);
            }).on('error', (err) => {
                log('HTTP', `Self-ping error: ${err.message}`);
            });
        } catch (e) {
            log('HTTP', `Self-ping exception: ${e.message}`);
        }
    }, 8 * 60 * 1000);
});
