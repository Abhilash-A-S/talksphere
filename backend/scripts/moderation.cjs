const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const { loadEnvFile } = require('node:process');
const { PrismaClient } = require('@prisma/client');

for (const path of [resolve('.env'), resolve('../.env')]) {
  if (existsSync(path)) { loadEnvFile(path); break; }
}
const db = new PrismaClient();

async function main() {
  const [action, reportId] = process.argv.slice(2);
  if (action === 'list') {
    const reports = await db.report.findMany({
      where: { status: 'open' }, orderBy: { createdAt: 'asc' }, take: 100,
    });
    console.log(JSON.stringify(reports, null, 2));
    return;
  }
  if (['resolve', 'dismiss'].includes(action) && reportId) {
    const report = await db.report.updateMany({
      where: { id: reportId, status: 'open' }, data: { status: action === 'resolve' ? 'resolved' : 'dismissed' },
    });
    if (!report.count) throw new Error('Open report not found.');
    console.log('Report status updated.');
    return;
  }
  throw new Error('Use: moderation list | moderation resolve <report-id> | moderation dismiss <report-id>');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.$disconnect());
