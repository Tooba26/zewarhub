import { connection } from 'next/server';
import { fetchApiStatus } from '@/lib/api-status';

export default async function HomePage() {
  // Status must reflect this moment, so the page is never prerendered at build time.
  await connection();
  const status = await fetchApiStatus(process.env['API_INTERNAL_URL']);

  return (
    <main>
      <h1>ZewarHub</h1>
      <p>A marketplace for verified jewellery and artifact stores.</p>
      <p role="status" data-testid="api-status">
        {status.state === 'connected'
          ? `API connected, release ${status.meta.release}`
          : 'API unavailable'}
      </p>
    </main>
  );
}
