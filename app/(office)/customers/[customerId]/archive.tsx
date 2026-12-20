import { ArchiveButton } from '../../_archive/archive-button';

/** The customer's Archive button; the shared one says what archiving means. */
export function ArchiveCustomer({ customerId, name }: { customerId: string; name: string }) {
  return <ArchiveButton kind="customer" id={customerId} name={name} back="/customers" />;
}
