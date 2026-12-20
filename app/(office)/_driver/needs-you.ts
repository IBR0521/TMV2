import type { DriverLoad } from '@/domain/driver';
import type { MyDocument } from '@/server/services/driver';
import type { MyPaper } from '@/server/services/driver-web';

/**
 * What is waiting on the driver, worked out from their own records: a
 * photograph the office could not use, a delivered load with no POD, and a
 * licence or card running out. The same things the app puts in front of them.
 */
export type NeedsYou = { key: string; title: string; detail: string; href: '/settings' | `/loads/${string}` };

const RECENT_DAYS = 14;

export function lastDeparture(load: DriverLoad): string | null {
  const ordered = [...load.stops].sort((a, b) => a.seq - b.seq);
  return ordered.at(-1)?.departedAt ?? null;
}

export function needsYou(args: {
  loads: readonly DriverLoad[];
  papers: ReadonlyMap<string, readonly MyPaper[]>;
  paperwork: readonly MyDocument[];
  now: Date;
}): NeedsYou[] {
  const items: NeedsYou[] = [];
  const since = args.now.getTime() - RECENT_DAYS * 86_400_000;

  for (const load of args.loads) {
    for (const retake of load.retakes) {
      items.push({
        key: `retake:${retake.documentId}`,
        title: `Send the ${retake.kind.toUpperCase()} on #${load.loadNumber} again`,
        detail: retake.words,
        href: `/loads/${load.id}`,
      });
    }

    const left = lastDeparture(load);
    const papers = args.papers.get(load.id) ?? [];
    if (
      load.status === 'delivered'
      && left !== null
      && Date.parse(left) >= since
      && !papers.some((paper) => paper.kind === 'pod')
    ) {
      items.push({
        key: `pod:${load.id}`,
        title: `No POD on #${load.loadNumber}`,
        detail: 'Delivered, and the signed proof of delivery has not reached the office.',
        href: `/loads/${load.id}`,
      });
    }
  }

  for (const document of args.paperwork) {
    if (document.expiry === null || document.expiry.state === 'ok') continue;
    items.push({
      key: `paperwork:${document.id}`,
      title: `${document.label}: ${document.expiry.label.toLowerCase()}`,
      detail: 'Send the renewed one from Settings and the office puts the new date on it.',
      href: '/settings',
    });
  }

  return items;
}
