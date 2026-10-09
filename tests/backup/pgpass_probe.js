'use strict';

const { Client } = require('pg');

if (!process.env.PGPASSFILE) throw new Error('PGPASSFILE is required');
if (process.env.PGPASSWORD) throw new Error('PGPASSWORD is not allowed');

async function probe() {
    const client = new Client({ application_name: 'pgpass-node-validation' });
    try {
        await client.connect();
        const result = await client.query('SELECT 1 AS value');
        if (result.rows[0].value !== 1) throw new Error('Unexpected SELECT result');
        console.log('NODE_PGPASS_VALID authentication=ok select=ok');
    } finally {
        await client.end().catch(() => {});
    }
}

probe().catch((error) => {
    console.error(`NODE_PGPASS_FAILED: ${error.message}`);
    process.exitCode = 1;
});
