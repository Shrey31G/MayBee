// Helpers for talking about a Postgres connection string without printing it.
// Only the host, port and database name ever leave this file, never the password.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function parts(connectionString) {
    const url = new URL(connectionString);
    const host = url.hostname.toLowerCase();
    return {
        host,
        // localhost, 127.0.0.1 and ::1 are the same machine, so compare them as one
        hostKey: LOCAL_HOSTS.has(host) ? "localhost" : host,
        port: url.port || "5432",
        // with no database in the URL, Postgres uses the user name
        database: decodeURIComponent(url.pathname.replace(/^\//, "")) || decodeURIComponent(url.username),
    };
}

// For log lines: "maybee_dev" at localhost:5433
export function describeDatabase(connectionString) {
    const { host, port, database } = parts(connectionString);
    return `"${database}" at ${host}:${port}`;
}

// True when two connection strings point to the same database on the same server.
export function isSameDatabase(a, b) {
    if (a === b) return true;
    try {
        const x = parts(a);
        const y = parts(b);
        return x.hostKey === y.hostKey && x.port === y.port && x.database === y.database;
    } catch {
        return false;
    }
}
