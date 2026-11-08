/* eslint-disable no-console -- a command-line tool that reports to the person running it */
import { PrismaPg } from '@prisma/adapter-pg';
import { platformRoleSchema } from '@zewarhub/contracts';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadEnv } from '../platform/config/config.module.js';

/**
 * Gives an existing user a platform role. There is deliberately no API for this: only someone with
 * shell access to a server can create the first admin. The change is written to the audit log.
 *
 *   pnpm --filter @zewarhub/api platform-role <email> <NONE|REVIEWER|ADMIN>
 */
const [email, roleArg] = process.argv.slice(2);
const role = platformRoleSchema.safeParse(roleArg);
if (!email || !role.success) {
  console.error('Usage: platform-role <email> <NONE|REVIEWER|ADMIN>');
  process.exit(2);
}

const env = loadEnv();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });

try {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) {
    console.error('No user has that email address. They must sign up first.');
    process.exit(1);
  }
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { platformRole: role.data } }),
    // Every session is ended, so the new role applies from the next sign-in.
    prisma.session.deleteMany({ where: { userId: user.id } }),
    prisma.auditLog.create({
      data: {
        action: 'platform.role_changed',
        outcome: 'success',
        actorUserId: null,
        metadata: { userId: user.id, from: user.platformRole, to: role.data, via: 'cli' },
      },
    }),
  ]);
  console.log(`${user.email} is now ${role.data}.`);
  if (role.data !== 'NONE' && !user.twoFactorEnabled) {
    console.log('They must turn on two-step verification before staff tools will open.');
  }
} finally {
  await prisma.$disconnect();
}
