import { NextRequest, NextResponse } from "next/server";
import { deezerProvider } from "@/lib/audio/providers/deezer";
import { compositeCatalog } from "@/lib/audio/composite";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("mode") || "";
  const artistId = searchParams.get("artistId")?.trim() || "";
  const artist = searchParams.get("artist")?.trim() || "";
  const title = searchParams.get("title")?.trim() || "";
  const query = searchParams.get("q")?.trim() || "";

  if (mode === "autoplay" || mode === "taste" || mode === "playlist") {
    const seedArtists = (searchParams.get("seeds") || "")
      .split("|")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 8);
    const exclude = (searchParams.get("exclude") || "")
      .split("|")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 160);
    const penalizedArtists = (searchParams.get("penalize") || "")
      .split("|")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 20);
    const rawLimit = Number(searchParams.get("limit") || 14);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 4), 24) : 14;
    const tracks = await compositeCatalog.getAutoplayTracks({
      artist,
      artistId: artistId || undefined,
      title,
      seedArtists,
      exclude,
      penalizedArtists,
      limit,
      prioritizeUserTaste: mode === "taste",
      playlistOnly: mode === "playlist",
    });
    return NextResponse.json({ tracks });
  }

  if (artistId && /^\d+$/.test(artistId)) {
    const tracks = await deezerProvider.getArtistRadio(artistId, 24);
    if (tracks.length > 0) return NextResponse.json({ tracks });
  }

  if (query) {
    const tracks = await compositeCatalog.searchTracks(query, { limit: 24 });
    return NextResponse.json({ tracks });
  }

  return NextResponse.json({ tracks: [] });
}
