// Connectivity checks must not depend on the database or an authenticated session.
export function GET() {
  return new Response(null, {
    // A 200 also supports Next.js prerendering, which buffers the response body.
    status: 200,
    headers: { "Cache-Control": "no-store", "X-OITS-Connection": "ok" },
  });
}
