const fs = require('fs');
const { execSync } = require('child_process');
const { Client } = require('pg');

if (!process.env.DUMP_DIR) throw new Error("DUMP_DIR is not set");
if (!process.env.DB_URL) throw new Error("DB_URL is not set");
if (!process.env.CONTAINER_NAME) throw new Error("CONTAINER_NAME is not set");
if (!process.env.DB_PORT) throw new Error("DB_PORT is not set");
if (!process.env.REHEARSAL_ID) throw new Error("REHEARSAL_ID is not set");

const DUMP_DIR = process.env.DUMP_DIR;
const DB_URL = process.env.DB_URL;
const CONTAINER_NAME = process.env.CONTAINER_NAME;
const DB_PORT = process.env.DB_PORT;
const REHEARSAL_ID = process.env.REHEARSAL_ID;
const STEP_TIMEOUT_MS = Number.parseInt(process.env.STEP_TIMEOUT_MS || '600000', 10);
const FIXTURES_ONLY_DIAGNOSTIC = process.env.FIXTURES_ONLY_DIAGNOSTIC === '1';
const INTERNAL_CONNECTION_PROBE = process.env.INTERNAL_CONNECTION_PROBE === '1';
const INTERNAL_EXPORT_COORDINATED = process.env.INTERNAL_EXPORT_COORDINATED === '1';

const TOC_FILE = `${DUMP_DIR}/restauracao.list`;
const FILTERED_TOC = `${DUMP_DIR}/restauracao_filtrada.list`;
const ACLS_TOC = `${DUMP_DIR}/acls_owners.list`;
const ACLS_JSON = `${DUMP_DIR}/acls_baseline.json`;

function log(msg) { console.log(`[Rehearsal] ${msg}`); }
async function waitForFile(filePath, failurePath) {
    const deadline = Date.now() + STEP_TIMEOUT_MS;
    while (Date.now() < deadline) {
        if (failurePath && fs.existsSync(failurePath)) {
            throw new Error(`Coordinated step failed: ${fs.readFileSync(failurePath, 'utf8').trim()}`);
        }
        if (fs.existsSync(filePath)) return;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`Timed out waiting for coordinated file: ${filePath}`);
}

function run(cmd, inherit = false) {
    const res = execSync(cmd, {
        encoding: 'utf8',
        stdio: inherit ? 'inherit' : 'pipe',
        timeout: STEP_TIMEOUT_MS
    });
    return res ? res.trim() : '';
}

async function orchestrate() {
    if (INTERNAL_CONNECTION_PROBE) {
        const probeClient = new Client({
            connectionString: DB_URL,
            application_name: 'phase2j-internal-connection-probe',
            connectionTimeoutMillis: 5000
        });
        try {
            await probeClient.connect();
            await probeClient.query('SELECT 1');
            log('Internal connection probe: connect + SELECT 1 succeeded');
        } finally {
            await probeClient.end().catch(() => {});
        }
        return;
    }

    if (FIXTURES_ONLY_DIAGNOSTIC || INTERNAL_EXPORT_COORDINATED) {
        log('1. Internal network transport mode');
    } else {
        log('1. Checking versions & Network blocking');
        const pgDumpVer = run(`docker run --rm --label phase2j.rehearsal=${REHEARSAL_ID} postgres:17 pg_dump --version`);
        log(`pg_dump version: ${pgDumpVer}`);
        const digest = run('docker image inspect postgres:17 --format "{{.Id}}"');
        log(`postgres:17 digest: ${digest}`);

        try {
            log('Testing external network access (should fail if blocked)...');
            execSync(`docker exec ${CONTAINER_NAME} curl -I --connect-timeout 2 https://1.1.1.1`, { stdio: 'pipe', timeout: STEP_TIMEOUT_MS });
            throw new Error('Container has outbound network access! Validation failed.');
        } catch (e) {
            if (e.message.includes('Container has outbound network access')) throw e;
            if (e.status === 7 || e.status === 28) {
                log('Container outbound network access is effectively blocked.');
            } else {
                throw new Error(`Unexpected error checking network or curl missing: ${e.message}`);
            }
        }
    }

    let clientA = null;
    try {
        log('2. Inserting fixtures into Lab A');
        const fixturesSql = fs.readFileSync('tests/backup/fixtures.sql', 'utf8');
        clientA = new Client({
            connectionString: DB_URL,
            application_name: (FIXTURES_ONLY_DIAGNOSTIC || INTERNAL_EXPORT_COORDINATED) ? 'phase2j-fixtures-diagnostic' : undefined,
            connectionTimeoutMillis: 5000
        });
        await clientA.connect();

        if (FIXTURES_ONLY_DIAGNOSTIC || INTERNAL_EXPORT_COORDINATED) {
            const backend = await clientA.query('SELECT pg_backend_pid() AS backend_pid');
            log(`Connection established after isolation; backend_pid=${backend.rows[0].backend_pid}`);

            for (let attempt = 1; attempt <= 5; attempt += 1) {
                await clientA.query('SELECT 1');
                log(`Connection stability probe ${attempt}/5 succeeded`);
                await new Promise(resolve => setTimeout(resolve, 300));
            }

            const fixtureStatements = fixturesSql
                .split(';')
                .map(statement => statement.trim())
                .filter(Boolean);

            await clientA.query('BEGIN');
            try {
                for (let index = 0; index < fixtureStatements.length; index += 1) {
                    const statement = fixtureStatements[index];
                    const target = statement.match(/INSERT\s+INTO\s+([a-zA-Z0-9_.]+)/i)?.[1] || 'unknown';
                    log(`Fixture instruction ${index + 1}/${fixtureStatements.length} start: INSERT ${target}`);
                    await clientA.query(statement);
                    log(`Fixture instruction ${index + 1}/${fixtureStatements.length} completed: INSERT ${target}`);
                }
                await clientA.query('COMMIT');
            } catch (error) {
                log(`Fixture instruction failed: code=${error.code || 'none'} message=${error.message}`);
                await clientA.query('ROLLBACK').catch(() => {});
                throw error;
            }

            log('All fixture instructions completed successfully');
            if (FIXTURES_ONLY_DIAGNOSTIC) return;
        } else {
            await clientA.query(fixturesSql);
        }

        log('3. Exporting snapshot and data');
        await clientA.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const snapRes = await clientA.query('SELECT pg_export_snapshot() AS snap_id');
        const snapId = snapRes.rows[0].snap_id;
        log(`Snapshot ID obtained: ${snapId}`);

        if (INTERNAL_EXPORT_COORDINATED) {
            fs.writeFileSync(`${DUMP_DIR}/snapshot.ready.json`, JSON.stringify({ snapId }));
            log('Snapshot exported; waiting for coordinated pg_dump');
            await waitForFile(`${DUMP_DIR}/dump.complete`, `${DUMP_DIR}/dump.failed`);
            log('Coordinated pg_dump completed while snapshot remained open');
        } else {
            log('Running pg_dump with snapshot (exit code 0 expected)...');
            run(`docker run --rm --label phase2j.rehearsal=${REHEARSAL_ID} -v "${process.env.HOST_DUMP_DIR}:/dump" -e PGPASSWORD=postgres --network ${process.env.DB_NETWORK} postgres:17 pg_dump -h ${CONTAINER_NAME} -p 5432 -U postgres -d postgres -F c --snapshot="${snapId}" -f "/dump/prod_snapshot.backup"`, true);
        }

        log('Collecting all selected tables for validation...');
        const tablesQuery = `
            SELECT n.nspname AS schema, c.relname AS table_name
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.relkind = 'r'
              AND n.nspname IN ('public', 'private', 'backup', 'auth', 'storage')
        `;
        const tablesRes = await clientA.query(tablesQuery);
        const expectedCounts = {};
        for (const row of tablesRes.rows) {
            const t = `${row.schema}.${row.table_name}`;
            const res = await clientA.query(`SELECT count(*) FROM ${t}`);
            expectedCounts[t] = parseInt(res.rows[0].count, 10);
        }
        log(`Collected counts for ${Object.keys(expectedCounts).length} tables.`);
        fs.writeFileSync(`${DUMP_DIR}/counts.json`, JSON.stringify(expectedCounts, null, 2));

        log('Extracting Owners and ACLs for Baseline...');
        const schemasRes = await clientA.query(`
            SELECT n.nspname AS schema_name, pg_catalog.pg_get_userbyid(n.nspowner) AS owner
            FROM pg_catalog.pg_namespace n
            WHERE n.nspname IN ('public', 'private', 'backup')
        `);

        const tablesList = Object.keys(expectedCounts).map(t => {
            const [s, n] = t.split('.');
            return `'${s}', '${n}'`;
        });

        const baselineACLs = { schemas: {}, tables: {} };
        for (const r of schemasRes.rows) baselineACLs.schemas[r.schema_name] = r.owner;

        for (const table of Object.keys(expectedCounts)) {
            const [schema, name] = table.split('.');
            const tableAclRes = await clientA.query(`
                SELECT pg_catalog.pg_get_userbyid(c.relowner) AS owner, c.relacl::text AS acl
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = $1 AND c.relname = $2
            `, [schema, name]);
            if (tableAclRes.rows.length > 0) {
                baselineACLs.tables[table] = {
                    owner: tableAclRes.rows[0].owner,
                    acl: tableAclRes.rows[0].acl
                };
            }
        }

        fs.writeFileSync(ACLS_JSON, JSON.stringify(baselineACLs, null, 2));

        await clientA.query('ROLLBACK');
    } finally {
        if (clientA) await clientA.end();
    }

    log('4. Generating and filtering TOC');
    if (!INTERNAL_EXPORT_COORDINATED) {
        run(`docker run --rm --label phase2j.rehearsal=${REHEARSAL_ID} -v "${process.env.HOST_DUMP_DIR}:/dump" postgres:17 pg_restore -l "/dump/prod_snapshot.backup" > "${TOC_FILE}"`);
    } else if (!fs.existsSync(TOC_FILE)) {
        throw new Error('Coordinated pg_restore TOC file was not created');
    }

    const tocRaw = fs.readFileSync(TOC_FILE, 'utf8');
    const lines = tocRaw.split('\n');

    const allowedSchemas = ['public', 'private', 'backup'];
    const dataOnlySchemas = ['auth users', 'storage objects', 'storage buckets'];

    const acls = [];

    const filtered = lines.filter(line => {
        if (line.trim() === '' || line.startsWith(';')) return true;

        if ((line.includes(' ACL ') || line.includes(' OWNER ')) && !line.includes('DEFAULT ACL')) {
            if (allowedSchemas.some(s => line.includes(` ${s} `) || line.endsWith(` ${s}`))) {
                if (!line.includes('unaccent')) {
                    acls.push(line);
                }
            }
            return false;
        }

        if (line.includes(' EXTENSION ') || line.includes(' COMMENT - EXTENSION ')) return false;

        if (line.includes(' SCHEMA ')) {
            if (line.includes(' SCHEMA - private ') || line.includes(' SCHEMA - backup ')) return true;
            return false;
        }

        if (line.includes(' TABLE DATA ')) {
            if (allowedSchemas.some(s => line.includes(` ${s} `) || line.endsWith(` ${s}`))) return true;
            if (dataOnlySchemas.some(s => line.includes(` ${s} `))) return true;
            return false;
        }

        if (allowedSchemas.some(s => line.includes(` ${s} `) || line.endsWith(` ${s}`))) return true;
        return false;
    });

    const preData = [];
    const data = [];
    const postData = [];

    let state = 'PRE';

    for (const line of filtered) {
        if (line.startsWith(';') || line.trim() === '') {
            if (state === 'PRE') preData.push(line);
            else if (state === 'DATA') data.push(line);
            else postData.push(line);
            continue;
        }

        const isData = line.includes(' TABLE DATA ');
        if (state === 'PRE' && isData) state = 'DATA';
        if (state === 'DATA' && !isData) state = 'POST';

        if (state === 'PRE') preData.push(line);
        if (state === 'DATA') data.push(line);
        if (state === 'POST') postData.push(line);
    }

    const dataAuth = data.filter(l => l.includes(' auth users '));
    const dataUserProfiles = data.filter(l => l.includes(' public user_profiles '));
    const dataChurches = data.filter(l => l.includes(' public churches '));
    const dataPeople = data.filter(l => l.includes(' public people '));
    const dataOther = data.filter(l => !l.includes(' auth users ') && !l.includes(' public user_profiles ') && !l.includes(' public churches ') && !l.includes(' public people '));

    const sortedData = [...dataAuth, ...dataUserProfiles, ...dataChurches, ...dataPeople, ...dataOther];
    const finalSorted = [...preData, ...sortedData, ...postData];

    fs.writeFileSync(FILTERED_TOC, finalSorted.join('\n'));
    log('Main TOC filtered and sorted.');

    const aclsSorted = lines.filter(l => l.startsWith(';')).concat(acls);
    fs.writeFileSync(ACLS_TOC, aclsSorted.join('\n'));
    log('ACL/Owner TOC generated.');
}

orchestrate().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
