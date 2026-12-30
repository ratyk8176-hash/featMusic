import { NextRequest, NextResponse } from "next/server";
import { compositeCatalog } from "@/lib/audio/composite";
import { getCountryOption } from "@/lib/countries";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const country = getCountryOption(searchParams.get("country")).code;
  const seedsRaw = searchParams.get("seeds") || "";
  const excludeRaw = searchParams.get("exclude") || "";
  const penalizeRaw = searchParams.get("penalize") || "";
  const refresh = searchParams.get("refresh") === "1";

  const seeds = seedsRaw
    .split("|")
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 8);

  const exclude = excludeRaw
    .split("|")
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 120);

  const penalizedArtists = penalizeRaw
    .split("|")
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 20);

  const feed = await compositeCatalog.getHomeFeed(country, seeds, {
    exclude,
    penalizedArtists,
    refresh,
  });
  return NextResponse.json(feed);
}
