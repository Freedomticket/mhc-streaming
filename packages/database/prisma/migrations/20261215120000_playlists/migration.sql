-- Playlists and saved library (additive, idempotent)
CREATE TABLE IF NOT EXISTS "Playlist" (
  "id" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isPublic" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Playlist_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PlaylistTrack" (
  "id" TEXT NOT NULL,
  "playlistId" TEXT NOT NULL,
  "trackId" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlaylistTrack_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "SavedPlaylist" (
  "userId" TEXT NOT NULL,
  "playlistId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SavedPlaylist_pkey" PRIMARY KEY ("userId","playlistId")
);
CREATE TABLE IF NOT EXISTS "SavedTrack" (
  "userId" TEXT NOT NULL,
  "trackId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SavedTrack_pkey" PRIMARY KEY ("userId","trackId")
);

CREATE INDEX IF NOT EXISTS "Playlist_ownerId_idx" ON "Playlist"("ownerId");
CREATE INDEX IF NOT EXISTS "Playlist_isPublic_updatedAt_idx" ON "Playlist"("isPublic", "updatedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "PlaylistTrack_playlistId_trackId_key" ON "PlaylistTrack"("playlistId", "trackId");
CREATE INDEX IF NOT EXISTS "PlaylistTrack_playlistId_position_idx" ON "PlaylistTrack"("playlistId", "position");
CREATE INDEX IF NOT EXISTS "PlaylistTrack_trackId_idx" ON "PlaylistTrack"("trackId");
CREATE INDEX IF NOT EXISTS "SavedPlaylist_playlistId_idx" ON "SavedPlaylist"("playlistId");
CREATE INDEX IF NOT EXISTS "SavedTrack_userId_createdAt_idx" ON "SavedTrack"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "SavedTrack_trackId_idx" ON "SavedTrack"("trackId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PlaylistTrack_playlistId_fkey') THEN
    ALTER TABLE "PlaylistTrack" ADD CONSTRAINT "PlaylistTrack_playlistId_fkey"
      FOREIGN KEY ("playlistId") REFERENCES "Playlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SavedPlaylist_playlistId_fkey') THEN
    ALTER TABLE "SavedPlaylist" ADD CONSTRAINT "SavedPlaylist_playlistId_fkey"
      FOREIGN KEY ("playlistId") REFERENCES "Playlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
