import type { ReactNode } from "react";

// Labels can be longer than the pane, even at desktop width. Give values
// their own line when a pair doesn't fit beside the conversation.
export function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="@container min-w-0">
      <dl className="m-0 grid grid-cols-1 items-baseline gap-x-4 gap-y-0.5 [overflow-wrap:anywhere] @min-[30rem]:grid-cols-[minmax(0,min(40%,20rem))_minmax(0,1fr)] @min-[30rem]:gap-y-1.5">
        {rows.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground @max-[30rem]:text-small">{key}</dt>
            <dd className="m-0 min-w-0 @max-[30rem]:mb-1.5">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
