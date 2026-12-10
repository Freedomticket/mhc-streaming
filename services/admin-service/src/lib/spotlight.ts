import { prisma } from '@mhc/database';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ArtistGrowth {
  plays30d: number;
  playsPrev30d: number;
  growthPct: number;
}

/** Qualified, unflagged plays: last 30 days vs the 30 days before that. */
export async function getArtistGrowth(artistId: string, now: Date = new Date()): Promise<ArtistGrowth> {
  const t30 = new Date(now.getTime() - 30 * DAY_MS);
  const t60 = new Date(now.getTime() - 60 * DAY_MS);
  const base = { artistId, qualified: true, flagged: false };

  const [plays30d, playsPrev30d] = await Promise.all([
    prisma.playEvent.count({ where: { ...base, playedAt: { gte: t30, lte: now } } }),
    prisma.playEvent.count({ where: { ...base, playedAt: { gte: t60, lt: t30 } } }),
  ]);

  const growthPct =
    playsPrev30d === 0 ? (plays30d > 0 ? 100 : 0) : ((plays30d - playsPrev30d) / playsPrev30d) * 100;

  return { plays30d, playsPrev30d, growthPct: Math.round(growthPct * 10) / 10 };
}

export function qualifiesForAuto(
  g: ArtistGrowth,
  rule: { autoMinPlays: number; autoMinGrowth: number }
): boolean {
  return g.plays30d >= rule.autoMinPlays && g.growthPct >= rule.autoMinGrowth;
}

/**
 * Artists currently shown in the front-page rotation.
 * Always requires isPublic. 'manual' is always shown; 'auto' only when growth qualifies.
 */
export async function getFrontPageRotation(limit = 8) {
  const candidates = await prisma.artist.findMany({
    where: { isPublic: true, spotlightMode: { in: ['manual', 'auto'] } },
    select: {
      id: true, name: true, slug: true, bio: true, theme: true,
      spotlightMode: true, autoMinPlays: true, autoMinGrowth: true,
    },
  });

  const scored = await Promise.all(
    candidates.map(async (a) => {
      const growth = await getArtistGrowth(a.id);
      return { a, growth };
    })
  );

  return scored
    .filter(({ a, growth }) => a.spotlightMode === 'manual' || qualifiesForAuto(growth, a))
    .sort((x, y) => {
      if (x.a.spotlightMode !== y.a.spotlightMode) return x.a.spotlightMode === 'manual' ? -1 : 1;
      return y.growth.growthPct - x.growth.growthPct;
    })
    .slice(0, limit)
    .map(({ a, growth }) => ({
      id: a.id, name: a.name, slug: a.slug, bio: a.bio, theme: a.theme,
      spotlightMode: a.spotlightMode, growth,
    }));
}
