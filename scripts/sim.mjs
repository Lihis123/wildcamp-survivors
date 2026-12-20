import { createServer } from 'vite';

function parseArgs(argv) {
  const opts = {
    seeds: 50,
    startSeed: 1000,
    maxNights: 12,
    json: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--seeds' && argv[i + 1]) {
      opts.seeds = Math.max(1, Number.parseInt(argv[++i], 10) || opts.seeds);
    } else if (arg === '--start-seed' && argv[i + 1]) {
      opts.startSeed = Number.parseInt(argv[++i], 10) || opts.startSeed;
    } else if (arg === '--max-nights' && argv[i + 1]) {
      opts.maxNights = Math.max(1, Number.parseInt(argv[++i], 10) || opts.maxNights);
    } else if (arg === '--json') {
      opts.json = true;
    }
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const server = await createServer({
  logLevel: 'silent',
  server: { middlewareMode: true },
  appType: 'custom'
});

try {
  const { runBalanceBatch, formatBalanceReport } = await server.ssrLoadModule(
    '/src/engine/balanceSim.ts'
  );
  const report = runBalanceBatch({
    seeds: opts.seeds,
    startSeed: opts.startSeed,
    maxNights: opts.maxNights
  });
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatBalanceReport(report));
  }
} finally {
  await server.close();
}
