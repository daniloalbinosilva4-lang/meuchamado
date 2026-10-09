const fs = require('fs');
const { Client } = require('pg');

if (!process.env.DUMP_DIR) throw new Error("DUMP_DIR is not set");
if (!process.env.DB_URL) throw new Error("DB_URL is not set");

const DUMP_DIR = process.env.DUMP_DIR;
const DB_URL = process.env.DB_URL;

function log(msg) { console.log(`[Rehearsal] ${msg}`); }

async function validate() {
    let client = null;
    try {
        log('1. Connecting to Lab B and asserting counts');
        const expectedCounts = JSON.parse(fs.readFileSync(`${DUMP_DIR}/counts.json`, 'utf8'));

        client = new Client({ connectionString: DB_URL });
        await client.connect();

        let divergence = false;
        for (const [table, expected] of Object.entries(expectedCounts)) {
            try {
                const res = await client.query(`SELECT count(*) FROM ${table}`);
                const actual = parseInt(res.rows[0].count, 10);
                if (actual !== expected) {
                    log(`ERROR: Table ${table} count mismatch! Expected ${expected}, got ${actual}`);
                    divergence = true;
                } else {
                    log(`Table ${table} count matched: ${actual}`);
                }
            } catch (e) {
                log(`ERROR: Could not query table ${table}: ${e.message}`);
                divergence = true;
            }
        }

        if (divergence) throw new Error("Data divergence detected!");

        log('2. Automated RLS Tests (Positive and Negative)');
        await client.query('BEGIN');
        await client.query("SET LOCAL ROLE authenticated;");
        await client.query("SET LOCAL request.jwt.claims TO '{\"sub\":\"00000000-0000-0000-0000-000000000001\"}';");

        const rlsPos = await client.query("SELECT count(*) FROM public.people WHERE church_id = '11111111-1111-1111-1111-111111111111';");
        if (parseInt(rlsPos.rows[0].count, 10) === 2) {
            log('RLS Positive: User 1 sees 2 records in Church A (Success)');
        } else {
            throw new Error(`RLS Positive failed. Got: ${rlsPos.rows[0].count}`);
        }

        const rlsNeg = await client.query("SELECT count(*) FROM public.people WHERE church_id = '22222222-2222-2222-2222-222222222222';");
        if (parseInt(rlsNeg.rows[0].count, 10) === 0) {
            log('RLS Negative: User 1 sees 0 records in Church B (Success)');
        } else {
            throw new Error(`RLS Negative failed. Got: ${rlsNeg.rows[0].count}`);
        }
        await client.query('ROLLBACK');

        log('3. Recomposition and comparison of owners/ACLs');
        const baselineACLs = JSON.parse(fs.readFileSync(`${DUMP_DIR}/acls_baseline.json`, 'utf8'));

        let aclDivergence = false;

        // Check schemas
        const q = await client.query("SELECT n.nspname AS schema_name, pg_catalog.pg_get_userbyid(n.nspowner) AS owner FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public', 'private', 'backup');");
        for (const r of q.rows) {
            const expectedOwner = baselineACLs.schemas[r.schema_name];
            if (r.owner !== expectedOwner) {
                log(`ERROR: Schema ${r.schema_name} owner mismatch! Expected ${expectedOwner}, got ${r.owner}`);
                aclDivergence = true;
            } else {
                log(`Schema ${r.schema_name} owner matched: ${r.owner}`);
            }
        }

        // Check tables
        for (const table of Object.keys(expectedCounts)) {
            if (!baselineACLs.tables[table]) continue; // No baseline captured?
            const [schema, name] = table.split('.');
            const tableAclRes = await client.query(`
                SELECT pg_catalog.pg_get_userbyid(c.relowner) AS owner, c.relacl::text AS acl
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = $1 AND c.relname = $2
            `, [schema, name]);

            if (tableAclRes.rows.length === 0) {
                log(`ERROR: Table ${table} not found in destination for ACL check!`);
                aclDivergence = true;
                continue;
            }

            const r = tableAclRes.rows[0];
            const exp = baselineACLs.tables[table];
            if (r.owner !== exp.owner) {
                log(`ERROR: Table ${table} owner mismatch! Expected ${exp.owner}, got ${r.owner}`);
                aclDivergence = true;
            } else if (r.acl !== exp.acl) {
                log(`ERROR: Table ${table} ACL mismatch! Expected ${exp.acl}, got ${r.acl}`);
                aclDivergence = true;
            } else {
                log(`Table ${table} Owner & ACL matched: ${r.owner}`);
            }
        }

        if (aclDivergence) throw new Error("ACL/Owner divergence detected!");

        log('All validations passed!');
    } finally {
        if (client) {
            await client.query('ROLLBACK').catch(() => {});
            await client.end();
        }
    }
}

validate().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
