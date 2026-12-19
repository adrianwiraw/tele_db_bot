import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUsername } from "./lib/admin-auth";

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const action = searchParams.get("action");

  if (pathname === "/api/login-limit") return NextResponse.next();

  if (
    pathname === "/api/admin" &&
    (action === "login" || action === "logout")
  ) {
    return NextResponse.next();
  }

  const username = await getAuthenticatedUsername(request);

  if (pathname.startsWith("/api/")) {
    if (!username) {
      return NextResponse.json(
        { ok: false, error: "Akses admin sudah berakhir. Silakan masuk kembali." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.next();
  }

  if (pathname === "/login") {
    return username
      ? NextResponse.redirect(new URL("/dashboard", request.url))
      : NextResponse.next();
  }

  if (!username) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const headers = new Headers(request.headers);
  headers.set("x-admin-username", username);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/", "/dashboard", "/dashboard/:path*", "/login", "/api/:path*"],
};
