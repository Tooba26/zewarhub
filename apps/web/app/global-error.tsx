'use client';

/**
 * Replaces the whole document when the root layout itself fails, so no translations, fonts or
 * styles can be relied on. It therefore shows both languages using inline styles.
 */
export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          textAlign: 'center',
          padding: '1rem',
          background: '#f8f4ec',
          color: '#241728',
          fontFamily: 'Georgia, serif',
        }}
      >
        <main>
          <h1 style={{ fontWeight: 500 }}>Something went wrong</h1>
          <p lang="ur" dir="rtl" style={{ fontSize: '1.25rem' }}>
            کچھ غلط ہو گیا
          </p>
          <button
            type="button"
            onClick={reset}
            style={{ minHeight: '2.75rem', padding: '0 1.25rem', cursor: 'pointer' }}
          >
            Try again / دوبارہ کوشش کریں
          </button>
        </main>
      </body>
    </html>
  );
}
