import { NextRequest, NextResponse } from "next/server";
import { compositeCatalog } from "@/lib/audio/composite";
import type { Track } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      track?: Track;
      limit?: number;
    };
    if (!body.track?.artist || !body.track?.title) {
      return NextResponse.json({ tracks: [] });
    }
    const limit = Math.min(Math.max(Number(body.limit) || 8, 1), 16);
    const tracks = await compositeCatalog.getSimilar(body.track, limit);
    return NextResponse.json({ tracks });
  } catch {
    return NextResponse.json({ tracks: [] });
  }
}
