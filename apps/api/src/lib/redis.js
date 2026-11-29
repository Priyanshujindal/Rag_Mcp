import Redis from "ioredis";
import config from "../config/index.js";
import logger from "../utils/logger.js";

let redisClient = null;
let redisReady = false;
let initAttempted = false;

// In-memory TTL fallback store when Redis is unavailable (local dev / test)
const memoryFallback = new Map();

function pruneExpiredMemory() {
  const now = Date.now();
  for (const [k, entry] of memoryFallback.entries()) {
    if (entry.expiresAt && entry.expiresAt <= now) {
      memoryFallback.delete(k);
    }
  }
}

/**
 * Initialize the singleton ioredis client without blocking server startup.
 * Safe when Redis is not running locally; falls back to in-memory storage.
 */
export async function initRedis() {
  if (initAttempted) return redisClient;
  initAttempted = true;

  // Redis is disabled unless explicitly enabled via REDIS_ENABLED=true
  if (process.env.REDIS_ENABLED !== "true" || config.NODE_ENV === "test" || !config.REDIS_URL) {
    return null;
  }

  try {
    const client = new Redis(config.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2500,
      enableOfflineQueue: false,
      retryStrategy(times) {
        if (times > 3) return null;
        return Math.min(times * 500, 2000);
      },
    });

    client.on("ready", () => {
      redisReady = true;
      logger.info("Redis connected and ready");
    });

    client.on("close", () => {
      redisReady = false;
    });

    client.on("error", (err) => {
      redisReady = false;
      logger.warn({ err: err.message }, "Redis connection warning (using in-memory fallback)");
    });

    redisClient = client;
    await client.connect();
    return client;
  } catch (err) {
    redisReady = false;
    logger.warn({ err: err.message }, "Redis unavailable at startup; using in-memory fallback");
    return null;
  }
}

export function getRedisClient() {
  return redisClient && redisReady ? redisClient : null;
}

export function isRedisReady() {
  return Boolean(redisClient && redisReady);
}

export async function closeRedis() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
    redisReady = false;
  }
}

/**
 * Store a JSON-serializable value with TTL (seconds).
 */
export async function cacheSet(key, value, ttlSeconds = 600) {
  const client = getRedisClient();
  const payload = JSON.stringify(value);

  if (client) {
    try {
      await client.set(key, payload, "EX", ttlSeconds);
      return;
    } catch (err) {
      logger.warn({ err: err.message, key }, "Redis cacheSet failed; falling back to memory");
    }
  }

  pruneExpiredMemory();
  memoryFallback.set(key, {
    value: payload,
    expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  });
}

/**
 * Retrieve a JSON value by key, or null if missing/expired.
 */
export async function cacheGet(key) {
  const client = getRedisClient();

  if (client) {
    try {
      const raw = await client.get(key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      logger.warn({ err: err.message, key }, "Redis cacheGet failed; checking memory fallback");
    }
  }

  const entry = memoryFallback.get(key);
  if (!entry) return null;
  if (entry.expiresAt && entry.expiresAt <= Date.now()) {
    memoryFallback.delete(key);
    return null;
  }
  return JSON.parse(entry.value);
}

/**
 * Delete a cached key.
 */
export async function cacheDel(key) {
  const client = getRedisClient();
  memoryFallback.delete(key);

  if (client) {
    try {
      await client.del(key);
    } catch (err) {
      logger.warn({ err: err.message, key }, "Redis cacheDel failed");
    }
  }
}
