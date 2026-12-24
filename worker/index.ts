import { createServer } from 'node:http';
import { config as loadEnv } from 'dotenv';
import { run, type Runner } from 'graphile-worker';
import { connectionString } from './db';
import { startHeartbeat } from './heartbeat';
import { applyDriverFacts } from './tasks/apply-driver-facts';
import { checkComplianceExpiry } from './tasks/check-compliance-expiry';
import { checkMaintenanceDue } from './tasks/check-maintenance-due';
import { closeTheQuarter } from './tasks/close-the-quarter';
import { closeTheWeek } from './tasks/close-the-week';
import { checkOverdueInvoices } from './tasks/check-overdue-invoices';
import { geocodeFacilities } from './tasks/geocode-facilities';
import { processEvent } from './tasks/process-event';
import { sendWeeklyDigest } from './tasks/send-weekly-digest';
import { sweepEvents } from './tasks/sweep-events';
import { sweepPositions } from './tasks/sweep-positions';

/**
 * The worker: a plain Node process that reads jobs from Postgres and applies
 * the automation rules (docs/spec/architecture.md, System overview). It runs on
 * its own small VPS from phase 3; in development `pnpm worker` is enough.
 *
 * Starting it also installs the graphile_worker schema, which is what gives the
 * database triggers their add_job() function.
 */
loadEnv({ path: ['.env.local', '.env'] });

const HEALTH_PORT = Number(process.env.WORKER_HEALTH_PORT ?? 8081);

async function main(): Promise<void> {
  const runner: Runner = await run({
    connectionString: connectionString(),
    concurrency: Number(process.env.WORKER_CONCURRENCY ?? 5),
    noHandleSignals: true,
    taskList: {
      process_event: processEvent,
      sweep_events: sweepEvents,
      sweep_positions: sweepPositions,
      check_compliance_expiry: checkComplianceExpiry,
      check_maintenance_due: checkMaintenanceDue,
      send_weekly_digest: sendWeeklyDigest,
      geocode_facilities: geocodeFacilities,
      apply_driver_facts: applyDriverFacts,
      check_overdue_invoices: checkOverdueInvoices,
      close_the_week: closeTheWeek,
      close_the_quarter: closeTheQuarter,
    },
    // Scheduled tasks replace cron (CLAUDE.md, rule 4). The expiry check runs
    // at 11:00 UTC: before the working day starts anywhere in the US, so a
    // card about a medical card expiring this week is on Today when the
    // office opens rather than halfway through the morning.
    crontab: [
      '*/5 * * * * sweep_events',
      '0 11 * * * check_compliance_expiry',
      // Just after it, for the same reason: on Today when the office opens.
      '15 11 * * * check_overdue_invoices',
      // The trigger queues this the moment a facility is saved; the schedule
      // is for rows saved while the worker was down.
      '*/15 * * * * geocode_facilities',
      // Facts a phone sent while the worker was down. The insert queues this
      // too, so in normal running it has nothing to do.
      '*/5 * * * * apply_driver_facts',
      // Every hour, because every carrier closes their week on their own
      // clock: the job works out whose week has just ended and builds only
      // those. It builds nothing twice.
      '20 * * * * close_the_week',
      // Daily, just after the compliance check. On eighty-nine days of the
      // quarter it finds a draft already there and does nothing.
      '30 11 * * * close_the_quarter',
      // And after that: what the shop is owed, on Today with the rest of
      // the morning's post.
      '45 11 * * * check_maintenance_due',
      // Every hour, every day: the job itself decides whose Monday morning it
      // is, in their own zone, and skips a carrier whose week is covered.
      '5 * * * * send_weekly_digest',
      // Truck locations older than 30 days, as the privacy page promises.
      // Hourly rather than nightly, so a worker that was off at one hour
      // catches up at the next.
      '40 * * * * sweep_positions',
    ].join('\n'),
  });

  // Something has to be able to say "the worker is alive" — the health check
  // its VPS and the end-to-end tests both wait on. It answers 503 the moment
  // the runner stops, because a health endpoint that keeps saying "ok" after
  // the worker has died is worse than none: the tests waited on it, and the
  // jobs it promised to run were never going to run.
  let consuming = true;
  let stopping = false;

  const health = createServer((request, response) => {
    if (request.url?.startsWith('/health')) {
      const status = consuming ? 200 : 503;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          status: consuming ? 'ok' : 'stopped',
          tasks: [
            'process_event',
            'sweep_events',
            'sweep_positions',
            'check_compliance_expiry',
            'geocode_facilities',
            'apply_driver_facts',
            'check_overdue_invoices',
            'check_maintenance_due',
            'send_weekly_digest',
          ],
        }),
      );
      return;
    }
    response.writeHead(404).end();
  });
  // The same fact, for the website: the office shows "paused" when it stops.
  const stopBeating = startHeartbeat(() => consuming && !stopping);

  health.listen(HEALTH_PORT, '127.0.0.1', () => {
    console.log(`worker: ready, health on http://127.0.0.1:${HEALTH_PORT}/health`);
  });

  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`worker: ${signal}, finishing the job in hand`);
    stopBeating();
    health.close();
    await runner.stop();
  };

  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));

  try {
    await runner.promise;
  } finally {
    consuming = false;
    stopBeating();
    health.close();
  }

  if (!stopping) {
    // The runner ended without being asked to: a database that went away, or
    // a graphile_worker schema it refuses to run against. Say so and exit
    // non-zero instead of lingering as a process that answers requests but
    // does no work.
    console.error('worker: the job runner stopped on its own');
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  console.error('worker: stopped', error);
  process.exit(1);
});
