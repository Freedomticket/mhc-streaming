// Optional Prisma client loader to avoid breaking dev when engines/client aren't generated
// Falls back gracefully so pages can render with static content/fallbacks.
let PrismaClient: any
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  PrismaClient = require('@prisma/client').PrismaClient
} catch {
  PrismaClient = null
}

const globalForPrisma = global as unknown as { prisma: any }

function makeClient(): any {
  if (!PrismaClient) return null
  try {
    return globalForPrisma.prisma ?? new PrismaClient({ log: ['error', 'warn'] })
  } catch {
    // Client not generated (e.g. build without `prisma generate`): never crash the build
    return null
  }
}

const client = makeClient()

export const prisma: any = client
  ? client
  : new Proxy(
      {},
      {
        get() {
          throw new Error('PRISMA_UNAVAILABLE')
        },
      }
    )

if (process.env.NODE_ENV !== 'production' && client) globalForPrisma.prisma = prisma
