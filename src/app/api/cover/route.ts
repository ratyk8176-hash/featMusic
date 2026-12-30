import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h === "localhost." ||
    h.endsWith(".localhost") ||
    h === "0.0.0.0" ||
    h === "::" ||
    h === "::1" ||
    h.startsWith("::ffff:127.") ||
    h.startsWith("::ffff:10.") ||
    h.startsWith("::ffff:192.168.") ||
    h.startsWith("::ffff:169.254.") ||
    /^::ffff:172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    (h.startsWith("fc") && h.includes(":")) ||
    (h.startsWith("fd") && h.includes(":")) ||
    h.startsWith("fe80:") ||
    h.startsWith("127.") ||
    h.startsWith("10.") ||
    h.startsWith("192.168.") ||
    h.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)
  );
}

/**
 * Same-origin CORS-safe cover image proxy strictly for palette extraction via fast-average-color.
 */
export async function GET(req: NextRequest) {
  const raw = new URL(req.url).searchParams.get("url")?.trim() || "";
  if (!raw) return NextResponse.json({ error: "missing url" }, { status: 400 });

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return NextResponse.json({ error: "invalid url" }, { status: 400 });
  }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || isPrivateHost(parsed.hostname)) {
    return NextResponse.json({ error: "blocked host" }, { status: 403 });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        Accept: "image/*",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!upstream.ok) return new NextResponse(null, { status: upstream.status });

    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    if (!contentType.toLowerCase().startsWith("image/")) {
      return NextResponse.json({ error: "not an image" }, { status: 415 });
    }
    const contentLength = Number(upstream.headers.get("content-length") || 0);
    if (contentLength > 4 * 1024 * 1024) {
      return NextResponse.json({ error: "image too large" }, { status: 413 });
    }
    const buf = await upstream.arrayBuffer();
    if (buf.byteLength > 4 * 1024 * 1024) {
      return NextResponse.json({ error: "image too large" }, { status: 413 });
    }

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
        "Access-Control-Allow-Origin": "*",
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
