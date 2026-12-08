// Deletes the orders the last load test created.
import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rowCount } = await client.query('DELETE FROM orders');
console.log(`deleted ${rowCount} orders`);
await client.end();
