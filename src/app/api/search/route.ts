import { NextRequest, NextResponse } from "next/server";
import { compositeCatalog } from "@/lib/audio/composite";
import { getCountryOption } from "@/lib/countries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  const limit = Math.min(Math.max(Number(searchParams.get("limit")) || 24, 1), 40);
  const country = getCountryOption(searchParams.get("country")).code;
  const onlyFullTracks = searchParams.get("full") === "1";
  const includeMeta = searchParams.get("meta") === "1";

  if (!q) {
    return NextResponse.json({ tracks: [], artists: [], albums: [], topResult: null });
  }

  if (includeMeta) {
    const result = await compositeCatalog.searchAll(q, {
      limit,
      country,
      onlyFullTracks,
    });
    return NextResponse.json(result);
  }

  const tracks = await compositeCatalog.searchTracks(q, {
    limit,
    country,
    onlyFullTracks,
  });
  return NextResponse.json({ tracks });
}
