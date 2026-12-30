import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Серверная проверка Google Identity Services ID-токена (если задан NEXT_PUBLIC_GOOGLE_CLIENT_ID).
 * Без настроенного Client ID возвращает 501, чтобы клиент честно показал локальный вход по Gmail.
 */
export async function POST(req: NextRequest) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return NextResponse.json(
      { ok: false, configured: false, error: "GOOGLE_CLIENT_ID не задан — используется локальный профиль Gmail" },
      { status: 501 }
    );
  }

  try {
    const body = (await req.json()) as { credential?: string };
    const token = body?.credential?.trim();
    if (!token) {
      return NextResponse.json({ ok: false, error: "Пустой Google ID токен" }, { status: 400 });
    }

    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(6000), cache: "no-store" }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: "Google отклонил токен" }, { status: 401 });
    }

    const info = (await res.json()) as {
      aud?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      sub?: string;
    };

    if (info.aud !== clientId) {
      return NextResponse.json({ ok: false, error: "Неверный audience токена" }, { status: 401 });
    }
    const verified = info.email_verified === true || info.email_verified === "true";
    if (!info.email || !verified) {
      return NextResponse.json({ ok: false, error: "Почта Gmail не подтверждена" }, { status: 401 });
    }

    return NextResponse.json({
      ok: true,
      user: {
        id: `google_${info.sub || info.email}`,
        email: info.email.toLowerCase(),
        name: info.name || info.email.split("@")[0],
        picture: info.picture || "",
        authMethod: "google-oauth",
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Ошибка проверки Google токена" }, { status: 502 });
  }
}
