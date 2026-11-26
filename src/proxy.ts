import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Proxy de Seguridad (Next.js 16) - Protección de Rutas Privadas y Cabeceras OWASP / ISO 27001 A.8.20
 * Garantiza que solo usuarios autenticados accedan al Muro de Publicaciones (/dashboard)
 * y aplica políticas de defensa en profundidad en vistas y endpoints API (/api/:path*).
 */
function applySecurityHeaders(
  response: NextResponse,
  requestOrigin?: string
): NextResponse {
  const allowedOrigin =
    requestOrigin === 'http://localhost:3000'
      ? 'http://localhost:3000'
      : 'https://inacadt-prototipo.vercel.app';

  // Cabeceras de Seguridad OWASP Top 10 (A05:2021) e ISO/IEC 27001 (A.8.20 / A.8.24)
  response.headers.set('Access-Control-Allow-Origin', allowedOrigin);
  response.headers.set(
    'Access-Control-Allow-Methods',
    'GET, POST, PATCH, PUT, DELETE, OPTIONS'
  );
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  response.headers.set(
    'Strict-Transport-Security',
    'max-age=63072000; includeSubDomains; preload'
  );
  response.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self';"
  );
  response.headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()'
  );
  return response;
}

export function proxy(request: NextRequest) {
  const { pathname, origin } = request.nextUrl;

  const sessionCookie = request.cookies.get('inacadt_session')?.value;
  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') && c.name.endsWith('-auth-token'));

  const isAuthenticated = Boolean(sessionCookie) || hasSupabaseCookie;

  // Proteger la ruta privada /dashboard (Muro de Publicaciones)
  if (pathname.startsWith('/dashboard') && !isAuthenticated) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return applySecurityHeaders(NextResponse.redirect(loginUrl), origin);
  }

  // Si ya está autenticado y visita /login, redirigir al muro (/dashboard)
  if (pathname === '/login' && isAuthenticated) {
    return applySecurityHeaders(
      NextResponse.redirect(new URL('/dashboard', request.url)),
      origin
    );
  }

  return applySecurityHeaders(NextResponse.next(), origin);
}

export const config = {
  matcher: ['/', '/dashboard/:path*', '/login', '/api/:path*'],
};
