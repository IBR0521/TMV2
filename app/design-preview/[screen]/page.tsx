// Put this file at: app/design-preview/[screen]/page.tsx
// It renders the approved screens from kit components so the visual test can compare them.
// It is only reachable when NEXT_PUBLIC_DESIGN_PREVIEW=1 (local dev and CI), never in production.
import { notFound } from "next/navigation";
import { TodayPreview } from "@/ui/previews/TodayPreview";
import { DispatchPreview } from "@/ui/previews/DispatchPreview";
import { LoadPreview } from "@/ui/previews/LoadPreview";
import { DriverPreview } from "@/ui/previews/DriverPreview";
// Proposed directions, December 2026. Additions only: the four approved
// screens above keep their names, so tests/visual still shoots exactly what
// it shot before and the baselines cannot move.
import { DirectionsIndex } from "@/ui/directions/Index";
import { typeVars } from "@/ui/directions/fonts";
import { Haul } from "@/ui/directions/Haul";
import { SheetToday, SheetSite as SheetSiteStill } from "@/ui/directions/Sheet";
import { SheetSite } from "@/ui/directions/SheetSite";
import { BoardToday, BoardSite } from "@/ui/directions/Board";
import { PaperToday, PaperSite } from "@/ui/directions/Paper";

const SCREENS = {
  today: TodayPreview,
  dispatch: DispatchPreview,
  load: LoadPreview,
  driver: DriverPreview,

  directions: DirectionsIndex,
  "sheet-today": SheetToday,
  haul: Haul,
  "sheet-site": SheetSite,
  "sheet-site-still": SheetSiteStill,
  "board-today": BoardToday,
  "board-site": BoardSite,
  "paper-today": PaperToday,
  "paper-site": PaperSite,
} as const;

export default async function DesignPreviewPage({ params }: { params: Promise<{ screen: string }> }) {
  if (process.env.NEXT_PUBLIC_DESIGN_PREVIEW !== "1") notFound();
  const { screen } = await params;
  const Screen = SCREENS[screen as keyof typeof SCREENS];
  if (!Screen) notFound();
  return (
    <div className={typeVars}>
      <Screen />
    </div>
  );
}
