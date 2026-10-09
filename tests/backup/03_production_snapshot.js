'use strict';

const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const { X509Certificate } = require('node:crypto');
const { Client } = require('pg');

const requiredEnvironment = [
    'BACKUP_DIR',
    'PGHOST',
    'PGPORT',
    'PGDATABASE',
    'PGUSER',
    'PGPASSFILE',
    'PGSSLMODE',
    'PGSSLROOTCERT',
    'BACKUP_CA_SHA256'
];

for (const name of requiredEnvironment) {
    if (!process.env[name]) throw new Error(`${name} is required`);
}

if (process.env.PGPASSWORD) {
    throw new Error('PGPASSWORD is not allowed; use PGPASSFILE');
}

if (process.env.PGSSLMODE !== 'verify-full') {
    throw new Error('PGSSLMODE must be verify-full');
}

const pgPort = Number.parseInt(process.env.PGPORT, 10);
if (!Number.isSafeInteger(pgPort) || pgPort < 1 || pgPort > 65535) {
    throw new Error('PGPORT must be an integer between 1 and 65535');
}

const sslRootCertPath = path.resolve(process.env.PGSSLROOTCERT);
if (!fs.statSync(sslRootCertPath).isFile()) {
    throw new Error('PGSSLROOTCERT must be a readable certificate file');
}

const expectedCaFingerprint = process.env.BACKUP_CA_SHA256.replaceAll(':', '').toUpperCase();
if (!/^[0-9A-F]{64}$/.test(expectedCaFingerprint)) {
    throw new Error('BACKUP_CA_SHA256 must be a SHA-256 fingerprint');
}

const sslRootCert = fs.readFileSync(sslRootCertPath, 'utf8');
const caCertificate = new X509Certificate(sslRootCert);
const actualCaFingerprint = caCertificate.fingerprint256.replaceAll(':', '').toUpperCase();

if (actualCaFingerprint !== expectedCaFingerprint) {
    throw new Error('PGSSLROOTCERT fingerprint does not match BACKUP_CA_SHA256');
}

if (!caCertificate.ca || caCertificate.subject !== caCertificate.issuer) {
    throw new Error('PGSSLROOTCERT must be a self-issued CA certificate');
}

const now = Date.now();
if (now < Date.parse(caCertificate.validFrom) || now > Date.parse(caCertificate.validTo)) {
    throw new Error('PGSSLROOTCERT is not currently valid');
}

const backupDir = path.resolve(process.env.BACKUP_DIR);
const coordinationTimeoutMs = Number.parseInt(
    process.env.COORDINATION_TIMEOUT_MS || '1800000',
    10
);

if (!Number.isSafeInteger(coordinationTimeoutMs) || coordinationTimeoutMs < 1000) {
    throw new Error('COORDINATION_TIMEOUT_MS must be an integer greater than or equal to 1000');
}

if (!fs.statSync(backupDir).isDirectory()) {
    throw new Error('BACKUP_DIR must be an existing directory');
}

const files = {
    snapshotReady: path.join(backupDir, 'snapshot.ready.json'),
    dumpComplete: path.join(backupDir, 'dump.complete'),
    dumpFailed: path.join(backupDir, 'dump.failed'),
    counts: path.join(backupDir, 'counts.json'),
    catalog: path.join(backupDir, 'catalog.json'),
    coordinatorComplete: path.join(backupDir, 'coordinator.complete')
};

for (const filePath of Object.values(files)) {
    if (fs.existsSync(filePath)) {
        throw new Error(`Coordination file already exists: ${path.basename(filePath)}`);
    }
}

function writeExclusive(filePath, contents) {
    fs.writeFileSync(filePath, contents, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
}

function quoteIdentifier(identifier) {
    return `"${identifier.replaceAll('"', '""')}"`;
}

function tableIsInSelectiveRestoreScope(schemaName, tableName) {
    if (['public', 'private', 'backup'].includes(schemaName)) return true;
    if (schemaName === 'auth' && tableName === 'users') return true;
    return schemaName === 'storage' && ['buckets', 'objects'].includes(tableName);
}

function buildClientConfig() {
    return {
        host: process.env.PGHOST,
        port: pgPort,
        database: process.env.PGDATABASE,
        user: process.env.PGUSER,
        application_name: 'meu-chamado-production-backup-coordinator',
        connectionTimeoutMillis: 15000,
        ssl: {
            ca: sslRootCert,
            rejectUnauthorized: true,
            checkServerIdentity: tls.checkServerIdentity
        }
    };
}

function validateClientConfiguration() {
    const config = buildClientConfig();
    const client = new Client(config);
    const effective = client.connectionParameters;

    if (Object.hasOwn(config, 'connectionString')) {
        throw new Error('Production backup client must not use a connection string');
    }

    if (
        effective.host !== process.env.PGHOST ||
        effective.port !== pgPort ||
        effective.database !== process.env.PGDATABASE ||
        effective.user !== process.env.PGUSER
    ) {
        throw new Error('Effective connection parameters differ from the explicit configuration');
    }

    if (
        !effective.ssl ||
        effective.ssl.ca !== sslRootCert ||
        effective.ssl.rejectUnauthorized !== true ||
        effective.ssl.checkServerIdentity !== tls.checkServerIdentity
    ) {
        throw new Error('Effective TLS configuration is not verify-full equivalent');
    }

    console.log('[Production backup] TLS configuration validated: trusted CA and hostname verification enabled');
}

async function waitForDump() {
    const deadline = Date.now() + coordinationTimeoutMs;

    while (Date.now() < deadline) {
        if (fs.existsSync(files.dumpFailed)) {
            throw new Error('pg_dump reported failure; inspect the local orchestrator log');
        }
        if (fs.existsSync(files.dumpComplete)) return;
        await new Promise((resolve) => setTimeout(resolve, 250));
    }

    throw new Error('Timed out while waiting for pg_dump completion');
}

async function run() {
    const client = new Client(buildClientConfig());
    let transactionOpen = false;

    try {
        await client.connect();
        await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        transactionOpen = true;

        const settings = await client.query(`
            SELECT
                current_setting('transaction_isolation') AS isolation_level,
                current_setting('transaction_read_only') AS read_only
        `);
        const transaction = settings.rows[0];
        if (transaction.isolation_level !== 'repeatable read' || transaction.read_only !== 'on') {
            throw new Error('Database transaction is not REPEATABLE READ READ ONLY');
        }

        const snapshotResult = await client.query('SELECT pg_export_snapshot() AS snapshot_id');
        writeExclusive(
            files.snapshotReady,
            `${JSON.stringify({ snapshotId: snapshotResult.rows[0].snapshot_id })}\n`
        );
        console.log('[Production backup] Read-only snapshot is ready; waiting for pg_dump');

        await waitForDump();

        const catalogResult = await client.query(`
            SELECT
                n.nspname AS schema_name,
                c.relname AS table_name,
                pg_catalog.pg_get_userbyid(c.relowner) AS owner,
                c.relacl::text AS acl,
                c.relrowsecurity AS rls_enabled,
                c.relforcerowsecurity AS rls_forced
            FROM pg_catalog.pg_class AS c
            JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
            WHERE c.relkind IN ('r', 'p')
              AND n.nspname IN ('public', 'private', 'backup', 'auth', 'storage')
            ORDER BY n.nspname, c.relname
        `);

        const selectedTables = catalogResult.rows.filter((row) =>
            tableIsInSelectiveRestoreScope(row.schema_name, row.table_name)
        );
        const counts = {};

        for (const table of selectedTables) {
            const qualifiedName = `${quoteIdentifier(table.schema_name)}.${quoteIdentifier(table.table_name)}`;
            const countResult = await client.query(`SELECT count(*)::text AS row_count FROM ${qualifiedName}`);
            counts[`${table.schema_name}.${table.table_name}`] = countResult.rows[0].row_count;
        }

        writeExclusive(files.counts, `${JSON.stringify(counts, null, 2)}\n`);
        writeExclusive(
            files.catalog,
            `${JSON.stringify({
                restoreScope: {
                    fullSchemas: ['public', 'private', 'backup'],
                    dataOnlyTables: ['auth.users', 'storage.buckets', 'storage.objects']
                },
                tables: selectedTables
            }, null, 2)}\n`
        );

        await client.query('ROLLBACK');
        transactionOpen = false;
        writeExclusive(files.coordinatorComplete, 'ok\n');
        console.log(`[Production backup] Snapshot and counts completed for ${selectedTables.length} tables`);
    } finally {
        if (transactionOpen) await client.query('ROLLBACK').catch(() => {});
        await client.end().catch(() => {});
    }
}

if (require.main === module) {
    const command = process.env.BACKUP_VALIDATE_CONFIG_ONLY === '1'
        ? Promise.resolve().then(validateClientConfiguration)
        : run();

    command.catch((error) => {
        const code = typeof error?.code === 'string' ? error.code : 'COORDINATOR_ERROR';
        console.error(`[Production backup] Failed (${code}): ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { buildClientConfig, validateClientConfiguration };
