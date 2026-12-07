// Connectivity checks must not depend on the database or an authenticated session.
export function GET() {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store", "X-OITS-Connection": "ok" },
  });
}
