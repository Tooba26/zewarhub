/** Liveness of the web process alone, so an API outage does not restart the frontend. */
export function GET() {
  return Response.json({ status: 'ok' }, { headers: { 'cache-control': 'no-store' } });
}
