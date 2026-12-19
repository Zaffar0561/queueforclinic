// Backup export: dumps all tables to JSON via Prisma. Run: DATABASE_URL=... node scripts/backup-export.mjs [out.json]
// Restore: review JSON, re-import with a one-off script; test restore on a copy DB first.
import { PrismaClient } from '@prisma/client';
import { writeFileSync } from 'fs';
const db = new PrismaClient();
const models = ['clinic','clinicModule','user','rolePermission','userPermission','doctor','patient','queueToken','invoice','auditLog','paymentIntent','webhookEvent'];
const out = {};
for (const m of models) {
  if (db[m]?.findMany) { out[m] = await db[m].findMany(); console.log(m, out[m].length); }
}
const file = process.argv[2] || `backup-${new Date().toISOString().slice(0,10)}.json`;
writeFileSync(file, JSON.stringify(out, null, 2));
console.log('Wrote', file);
await db.$disconnect();
