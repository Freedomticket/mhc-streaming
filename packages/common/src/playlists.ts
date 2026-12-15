// ── Playlists & saved library ────────────────────────────────────────────────
// Pure rules shared by media-service and tests: limits, input cleaning, ordering checks.

export const PLAYLIST_LIMITS = {
  maxPlaylistsPerUser: 100,
  maxTracksPerPlaylist: 500,
  maxSavedTracks: 5000,
  maxSavedPlaylists: 1000,
  nameMax: 100,
  descriptionMax: 500,
} as const;

/** Prisma cuid / uuid style ids only: stops odd strings reaching queries and logs. */
export function isValidId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
}

function cleanLine(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // drop control characters, collapse whitespace
  return v.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export interface PlaylistInput {
  name?: string;
  description?: string | null;
  isPublic?: boolean;
}

export type PlaylistInputResult = { ok: true; value: PlaylistInput } | { ok: false; error: string };

function toBool(v: unknown): boolean | undefined {
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  return undefined;
}

/** create: name required. update (partial): only the fields that are present are returned. */
export function cleanPlaylistInput(body: any, opts: { partial: boolean }): PlaylistInputResult {
  const b = body && typeof body === 'object' ? body : {};
  const out: PlaylistInput = {};

  if (b.name !== undefined || !opts.partial) {
    const name = cleanLine(b.name, PLAYLIST_LIMITS.nameMax);
    if (!name) return { ok: false, error: 'Playlist name is required.' };
    out.name = name;
  }
  if (b.description !== undefined) {
    if (b.description !== null && typeof b.description !== 'string') {
      return { ok: false, error: 'Description must be text.' };
    }
    const d = cleanLine(b.description, PLAYLIST_LIMITS.descriptionMax);
    out.description = d || null;
  }
  if (b.isPublic !== undefined) {
    const p = toBool(b.isPublic);
    if (p === undefined) return { ok: false, error: 'isPublic must be true or false.' };
    out.isPublic = p;
  }
  if (opts.partial && Object.keys(out).length === 0) return { ok: false, error: 'Nothing to update.' };
  return { ok: true, value: out };
}

/** A reorder request must list exactly the tracks currently in the playlist, once each. */
export function validatePlaylistOrder(
  current: string[],
  requested: unknown
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(requested) || requested.some((x) => typeof x !== 'string')) {
    return { ok: false, error: 'trackIds must be a list of track ids.' };
  }
  const req = requested as string[];
  if (req.length !== current.length || new Set(req).size !== req.length) {
    return { ok: false, error: 'trackIds must list each track in the playlist exactly once.' };
  }
  const have = new Set(current);
  if (req.some((id) => !have.has(id))) {
    return { ok: false, error: 'trackIds must list each track in the playlist exactly once.' };
  }
  return { ok: true, value: req };
}
