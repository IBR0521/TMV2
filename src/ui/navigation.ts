import type { ComponentType } from "react";
import {
  IconBilling, IconCosts, IconCustomers, IconDispatch, IconFleet, IconLoads, IconPay, IconReports, IconSettings, IconToday,
} from "./icons";

export type Role = "owner" | "dispatcher" | "accounting" | "driver";

export type NavKey =
  | "today" | "loads" | "dispatch" | "billing" | "pay" | "fleet" | "costs" | "customers" | "reports" | "settings";

export type NavItemDef = { key: NavKey; label: string; href: string; icon: ComponentType<{ size?: number; className?: string }> };

/** The office menu, in order. Settings is drawn apart from the rest. */
export const NAV_ITEMS: NavItemDef[] = [
  { key: "today", label: "Today", href: "/today", icon: IconToday },
  { key: "loads", label: "Loads", href: "/loads", icon: IconLoads },
  { key: "dispatch", label: "Dispatch", href: "/dispatch", icon: IconDispatch },
  { key: "billing", label: "Billing", href: "/billing", icon: IconBilling },
  { key: "pay", label: "Driver pay", href: "/pay", icon: IconPay },
  { key: "fleet", label: "Fleet", href: "/fleet", icon: IconFleet },
  { key: "costs", label: "Costs", href: "/costs", icon: IconCosts },
  { key: "customers", label: "Customers", href: "/customers", icon: IconCustomers },
  { key: "reports", label: "Reports", href: "/reports", icon: IconReports },
  { key: "settings", label: "Settings", href: "/settings", icon: IconSettings },
];

/**
 * Who sees what (docs/spec/screens.md). Hidden sections are left out, never greyed.
 * Settings is always shown; what's inside it depends on the role.
 */
export const MENU_BY_ROLE: Record<Role, NavKey[]> = {
  owner: ["today", "loads", "dispatch", "billing", "pay", "fleet", "costs", "customers", "reports", "settings"],
  dispatcher: ["today", "loads", "dispatch", "fleet", "customers", "settings"],
  accounting: ["today", "loads", "billing", "pay", "fleet", "costs", "customers", "reports", "settings"],
  // A driver on the website (owner's decision, 15 December 2026): their own
  // loads, their own pay, their own account. The same sections a driver has in
  // the phone app, laid out as the website; the installed app keeps its screens.
  driver: ["today", "loads", "pay", "settings"],
};

/** What a section is called in a driver's menu, where it differs. */
const DRIVER_LABELS: Partial<Record<NavKey, string>> = { pay: "Pay" };

export function menuFor(role: Role): NavItemDef[] {
  const allowed = new Set(MENU_BY_ROLE[role]);
  const items = NAV_ITEMS.filter((i) => allowed.has(i.key));
  if (role !== "driver") return items;
  return items.map((i) => ({ ...i, label: DRIVER_LABELS[i.key] ?? i.label }));
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  dispatcher: "Dispatcher",
  accounting: "Accounting",
  driver: "Driver",
};
