import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
const content = fs.readFileSync(schemaPath, 'utf8');

const updated = content.replace(
  /provider\s*=\s*"sqlite"/,
  'provider = "postgresql"',
);

if (updated === content && !content.includes('provider = "postgresql"')) {
  throw new Error(`Could not switch datasource provider to postgresql in ${schemaPath}`);
}

fs.writeFileSync(schemaPath, updated, 'utf8');
console.log('Configured Prisma schema datasource provider = "postgresql".');
