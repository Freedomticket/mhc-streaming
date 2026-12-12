import { PrismaClient } from '@prisma/client';

const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export * from '@prisma/client';

/**
 * Ownership check for artist profiles (e.g. ISM, NO FM, Bezalel Collective).
 * Only the account set as Artist.ownerUserId, or an admin, may act on an artist.
 * Anything not explicitly owned is denied.
 */
export async function canActForArtist(
  user: { userId: string; role: string } | undefined,
  artistId: string
): Promise<boolean> {
  if (!user || !artistId) return false;
  if (user.role === 'ADMIN') return true;
  const artist = await prisma.artist.findUnique({ where: { id: artistId }, select: { ownerUserId: true } });
  return !!artist && artist.ownerUserId === user.userId;
}
