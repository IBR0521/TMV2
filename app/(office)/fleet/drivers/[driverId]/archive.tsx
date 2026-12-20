import { ArchiveButton } from '../../../_archive/archive-button';

/** The driver's Archive button; the shared one says what archiving means. */
export function ArchiveDriver({ driverId, name }: { driverId: string; name: string }) {
  return <ArchiveButton kind="driver" id={driverId} name={name} back="/fleet" />;
}
