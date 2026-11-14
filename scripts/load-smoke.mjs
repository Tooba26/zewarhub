#!/usr/bin/env node
/**
 * Load smoke test (M11): a short burst of realistic public traffic against a running stack, to
 * catch slow queries, leaks and crashes before release. It is a smoke test, not a capacity plan.
 *
 *   node scripts/load-smoke.mjs --store=<storeId> --product=<productId> [--base=http://localhost:3000]
 *        [--seconds=30] [--concurrency=10] [--think=400]
 *
 * Each virtual visitor has its own browser string and loops over the public store page, its
 * product page, the API's product JSON (through the web app's /api proxy) and the health check.
 * Responses of 429 are counted separately: the public read limit is per address and every visitor
 * here shares one. It fails (exit 1) if more than 1% of requests error or p95 exceeds the budget.
 */
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([a-z]+)=(.*)$/.exec(a);
    return m ? [m[1], m[2]] : [a, 'true'];
  }),
);
const base = args.base ?? 'http://localhost:3000';
const seconds = Number(args.seconds ?? 30);
const concurrency = Number(args.concurrency ?? 10);
const p95BudgetMs = Number(args.p95 ?? 800);
/** Average pause between one visitor's requests, as a person reading a page would take. */
const thinkMs = Number(args.think ?? 400);
if (!args.store || !args.product) {
  console.error('Usage: load-smoke.mjs --store=<storeId> --product=<productId> [--base=...]');
  process.exit(2);
}

const targets = [
  { name: 'store page', path: `/en/stores/${args.store}` },
  { name: 'product page', path: `/en/stores/${args.store}/products/${args.product}` },
  { name: 'product API', path: `/api/v1/public/stores/${args.store}/products/${args.product}` },
  { name: 'health', path: `/api/health/live` },
];

const results = new Map(targets.map((t) => [t.name, { times: [], errors: 0, limited: 0 }]));
const deadline = Date.now() + seconds * 1000;

async function visitor(id) {
  const agent = `ZewarHubLoadSmoke/1.0 (visitor ${String(id)})`;
  // Locally nothing sits in front of the web app, so this header stands in for the address a
  // production proxy would append: each virtual visitor gets its own (documentation range).
  const address = `203.0.113.${String((id % 250) + 1)}`;
  let i = id;
  while (Date.now() < deadline) {
    const target = targets[i % targets.length];
    i += 1;
    const entry = results.get(target.name);
    const started = performance.now();
    try {
      const res = await fetch(base + target.path, {
        headers: { 'user-agent': agent, 'x-forwarded-for': address },
        signal: AbortSignal.timeout(10_000),
      });
      await res.arrayBuffer();
      const ms = performance.now() - started;
      if (res.status === 429) entry.limited += 1;
      else if (res.status >= 400) entry.errors += 1;
      else entry.times.push(ms);
    } catch {
      entry.errors += 1;
    }
    await new Promise((resolve) => setTimeout(resolve, thinkMs * (0.5 + Math.random())));
  }
}

const pct = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;

console.log(`Load smoke: ${String(concurrency)} visitors for ${String(seconds)} s against ${base}`);
const t0 = Date.now();
await Promise.all(Array.from({ length: concurrency }, (_, i) => visitor(i)));
const elapsed = (Date.now() - t0) / 1000;

let total = 0;
let errors = 0;
let worstP95 = 0;
console.log('\n target          requests  req/s   p50 ms  p95 ms  p99 ms  errors  limited');
for (const [name, r] of results) {
  const sorted = [...r.times].sort((a, b) => a - b);
  const count = sorted.length + r.errors + r.limited;
  total += count;
  errors += r.errors;
  const p95 = pct(sorted, 95);
  worstP95 = Math.max(worstP95, p95);
  console.log(
    ` ${name.padEnd(15)} ${String(count).padStart(8)} ${(count / elapsed).toFixed(1).padStart(6)} ${pct(sorted, 50).toFixed(0).padStart(8)} ${p95.toFixed(0).padStart(7)} ${pct(sorted, 99).toFixed(0).padStart(7)} ${String(r.errors).padStart(7)} ${String(r.limited).padStart(8)}`,
  );
}
const errorRate = total ? errors / total : 1;
console.log(
  `\n ${String(total)} requests, ${(total / elapsed).toFixed(1)} req/s, error rate ${(errorRate * 100).toFixed(2)}%, worst p95 ${worstP95.toFixed(0)} ms (budget ${String(p95BudgetMs)} ms)`,
);
if (errorRate > 0.01 || worstP95 > p95BudgetMs) {
  console.log('LOAD SMOKE FAILED');
  process.exit(1);
}
console.log('Load smoke passed.');
