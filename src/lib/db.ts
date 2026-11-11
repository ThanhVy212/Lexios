import dns from "node:dns";
import mongoose from "mongoose";

const MONGODB_URI = process.env.MONGODB_URI;

let dnsFallbackApplied = false;

const FALLBACK_DNS = ["8.8.8.8", "1.1.1.1"];

function dnsServers() {
  return process.env.MONGODB_DNS_SERVERS?.split(",")
    .map((server) => server.trim())
    .filter(Boolean);
}

function isSrvDnsError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /querySrv|queryTxt|ECONNREFUSED|ENOTFOUND|ESERVFAIL|EREFUSED/i.test(message);
}

/**
 * Atlas URIs need an SRV lookup. Some Windows setups inherit a loopback stub
 * resolver that refuses those queries, so retry once against public DNS.
 * Set MONGODB_DNS_SERVERS (comma separated) to override.
 */
function applyDnsFallback() {
  if (dnsFallbackApplied) return;
  dnsFallbackApplied = true;
  const servers = dnsServers()?.length ? dnsServers()! : FALLBACK_DNS;
  try {
    dns.setServers(servers);
    console.warn(`[lexio] MongoDB SRV lookup retried with DNS servers ${servers.join(", ")}`);
  } catch (error) {
    console.error("[lexio] Could not set DNS servers:", error instanceof Error ? error.message : error);
  }
}

async function connectWithFallback(uri: string) {
  const options = { bufferCommands: false, serverSelectionTimeoutMS: 8000 };
  const servers = dnsServers();
  if (servers?.length) dns.setServers(servers);
  try {
    return await mongoose.connect(uri, options);
  } catch (error) {
    if (!uri.startsWith("mongodb+srv://") || !isSrvDnsError(error)) throw error;
    applyDnsFallback();
    return mongoose.connect(uri, options);
  }
}

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  failed: boolean;
};

const globalForMongoose = globalThis as unknown as { __lexioMongoose?: MongooseCache };

const cache: MongooseCache =
  globalForMongoose.__lexioMongoose ?? (globalForMongoose.__lexioMongoose = {
    conn: null,
    promise: null,
    failed: false,
  });

export function isDbConfigured() {
  return Boolean(MONGODB_URI);
}

export async function connectDB(): Promise<typeof mongoose | null> {
  if (!MONGODB_URI || cache.failed) return null;
  if (cache.conn) return cache.conn;

  if (!cache.promise) {
    cache.promise = connectWithFallback(MONGODB_URI)
      .then((instance) => {
        cache.conn = instance;
        return instance;
      })
      .catch((error) => {
        cache.failed = true;
        cache.promise = null;
        console.error("[lexio] MongoDB connection failed:", error instanceof Error ? error.message : error);
        throw error;
      });
  }

  return cache.promise;
}
