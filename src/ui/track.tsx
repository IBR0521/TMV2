import { cn } from "./cn";

/**
 * StepTrack: where something is along a fixed line of steps (a load from
 * booked to driver paid). Approved by the owner, 14 December 2026.
 *
 * done: happened (blue dot, blue line after it). next: the one waiting
 * (blue ring). late: waiting and overdue (orange dot, and the reason in
 * words, never colour alone). todo: still ahead (grey ring).
 *
 * Put it inside a Panel. It scrolls sideways on a narrow screen rather than
 * squeezing seven labels into a phone.
 */
export type TrackStep = {
  label: string;
  state: "done" | "next" | "late" | "todo";
  /** A date for a done step, or why a waiting one is waiting. */
  detail?: string | null;
};

export function StepTrack({ steps, label = "Progress" }: { steps: TrackStep[]; label?: string }) {
  return (
    <ol aria-label={label} className="grid grid-flow-col auto-cols-[minmax(6.5rem,1fr)] overflow-x-auto px-5 py-4">
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <li key={step.label} className="flex flex-col gap-1.5 min-w-0" aria-current={step.state === "next" || step.state === "late" ? "step" : undefined}>
            <div className="flex items-center h-3">
              <span
                className={cn(
                  "size-2.5 rounded-full flex-none",
                  step.state === "done" && "bg-primary",
                  step.state === "next" && "border-2 border-primary bg-surface",
                  step.state === "late" && "bg-warning",
                  step.state === "todo" && "border border-border-control bg-surface",
                )}
              />
              {last ? null : (
                <span className={cn("h-px flex-1 mx-2", step.state === "done" ? "bg-primary" : "bg-border-control")} />
              )}
            </div>
            <div
              className={cn(
                "text-13 pr-3",
                step.state === "todo" ? "text-text-muted" : "text-text font-medium",
              )}
            >
              {step.label}
            </div>
            <div
              className={cn(
                "text-12 pr-3",
                step.state === "late" ? "text-warning" : "text-text-muted",
              )}
            >
              {step.detail ?? (step.state === "todo" ? "" : " ")}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
