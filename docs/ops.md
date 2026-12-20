# Running TruckMates

Three hosts: Vercel for the website, Supabase for the data, and one small
server for the worker (docs/spec/architecture.md). This page is the server.

## Why the worker needs a server

The worker is the half of TruckMates that waits. It reads rate cons, drafts
invoices when a POD arrives, builds pay weeks, applies what drivers' phones
report, and sends the Monday digest. Vercel only answers requests, so a
program that waits cannot live there.

While it is not running, every office screen says **"Automatic steps are
paused"** (it stamps `worker_heartbeat` once a minute; the banner shows after
three silent minutes). Loads can still be typed in by hand.

## Setting the server up (once, about 20 minutes)

1. **Hetzner account.** At hetzner.com, Cloud. It asks for a card and may ask
   for ID; that part is yours.
2. **An SSH key** on your Mac, if you have none:
   `ssh-keygen -t ed25519` and press Enter through the questions. Copy the
   public half with `pbcopy < ~/.ssh/id_ed25519.pub`.
3. **The server.** In the Hetzner Cloud console: New project, Add server.
   - Location: Ashburn or Hillsboro (US), next to where the carriers are.
     The database is in Sydney today; the worker's speed barely depends on
     where it sits, and it moves with the database later.
   - Image: Ubuntu 24.04.
   - Type: the smallest shared one (2 vCPU, 4 GB is plenty). Check the
     monthly price it shows before you create it.
   - SSH key: paste the public half from step 2.
   - Leave the rest; create it and note its IP address.
4. **Install the worker**, from the project folder on your Mac:

   ```bash
   ssh root@<ip> 'bash -s' < scripts/worker-server.sh
   ```

   It installs Node, the code from `main`, and a service that starts on boot
   and restarts if it falls over.
5. **The secrets**, on the server, never in chat or the repository:

   ```bash
   ssh root@<ip>
   nano /etc/truckmates.env
   ```

   Copy each value from your `.env.production.local`: the Supabase URL,
   service-role key and `DATABASE_URL` (the same port-5432 address), the
   Anthropic key, Resend, VAPID and FCM. Save with Ctrl+O, Enter, Ctrl+X.
6. **Start it**, still on the server:

   ```bash
   systemctl start truckmates-worker
   journalctl -u truckmates-worker -n 30
   ```

   The log should end with `worker: ready`. The job queue schema is already
   in the live database, so nothing else needs installing.
7. **Stop the one on your Mac** (Ctrl+C in the window running
   `pnpm worker:live`). Two workers would not double anything — the queue
   hands each job to one — but the laptop one may be running older code.

## Afterwards

- **Is it running?** The office shows no "paused" banner. On the server:
  `systemctl status truckmates-worker`.
- **After a change to `worker/` is merged:** run step 4 again. It pulls
  `main`, reinstalls and restarts the worker on the new code.
- **Logs:** `journalctl -u truckmates-worker -f`.
