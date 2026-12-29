import { NextRequest, NextResponse } from "next/server";
import { deezerProvider } from "@/lib/audio/providers/deezer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim() || "";
  if (!id || !/^\d+$/.test(id)) {
    return NextResponse.json({ error: "invalid_artist_id" }, { status: 400 });
  }
  const details = await deezerProvider.getArtistDetails(id);
  if (!details) {
    return NextResponse.json({ error: "artist_not_found" }, { status: 404 });
  }
  return NextResponse.json(details);
}
