import { prisma } from '@mhc/database';

/** True when this user may download the track's file: they made it, or a paid purchase covers it
 *  (the track itself, or an album that contains it). Refunded and pending purchases do not count. */
export async function ownsTrack(userId: string, track: { id: string; userId: string }): Promise<boolean> {
  if (track.userId === userId) return true;
  const direct = await prisma.purchase.findFirst({ where: { buyerId: userId, status: 'paid', trackId: track.id }, select: { id: true } });
  if (direct) return true;
  const inAlbums = await prisma.albumTrack.findMany({ where: { trackId: track.id }, select: { albumId: true } });
  if (inAlbums.length === 0) return false;
  const viaAlbum = await prisma.purchase.findFirst({
    where: { buyerId: userId, status: 'paid', albumId: { in: inAlbums.map((a: any) => a.albumId) } },
    select: { id: true },
  });
  return !!viaAlbum;
}
