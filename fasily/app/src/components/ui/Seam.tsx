/**
 * The stitched seam: FASILY's one signature device.
 * Horizontal progress through a sequence of steps; the sewn part is ink, the rest is chalk.
 */
export function SeamProgress({ steps, current }: { steps: string[]; current: number }) {
  return (
    <nav aria-label="خطوات التسجيل" className="w-full">
      <ol className="flex items-start gap-2">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s} className="flex-1 min-w-0" aria-current={active ? "step" : undefined}>
              <div
                className={`seam-x ${done ? "text-ink" : active ? "text-ink seam-live" : "text-seam"}`}
                aria-hidden
              />
              <span className={`mt-2 truncate text-[0.8125rem] ${active ? "block text-ink font-semibold" : `hidden sm:block ${done ? "text-ink" : "text-chalk"}`}`}>
                {s}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Vertical stitched timeline for a history of status changes. */
export function SeamTimeline({ items }: { items: { title: string; body?: string; at: string }[] }) {
  return (
    <ol className="relative">
      {items.map((it, i) => (
        <li key={i} className="relative ps-8 pb-6 last:pb-0">
          {i < items.length - 1 ? <span aria-hidden className="seam-y absolute start-[7px] top-5 bottom-0 text-seam" /> : null}
          <span aria-hidden className="absolute start-0 top-1.5 size-4 rounded-full border-2 border-ink bg-paper" />
          <p className="font-semibold">{it.title}</p>
          {it.body ? <p className="t-small mt-0.5">{it.body}</p> : null}
          <p className="t-small mt-0.5">{it.at}</p>
        </li>
      ))}
    </ol>
  );
}
