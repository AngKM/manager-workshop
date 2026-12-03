"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export type Crumb = { label: string; href?: string };

/** Sticky top bar + page frame for host (facilitator) screens. */
export function HostTopBar({
  crumbs,
  email,
  onSignOut,
  actions,
}: {
  crumbs: Crumb[];
  email?: string | null;
  onSignOut?: () => void;
  actions?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Link
          aria-label="Workshops home"
          className="flex size-7 shrink-0 flex-col justify-center gap-[3px] rounded-md bg-ink px-[7px]"
          href="/host"
        >
          <span className="h-[3px] w-full rounded-full bg-[#3fc48a]" />
          <span className="h-[3px] w-3/4 rounded-full bg-[#f0a93b]" />
          <span className="h-[3px] w-1/2 rounded-full bg-[#ef6b80]" />
        </Link>
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1.5 text-sm">
            {crumbs.map((crumb, index) => {
              const isLast = index === crumbs.length - 1;
              return (
                <li className="flex min-w-0 items-center gap-1.5" key={index}>
                  {index > 0 && (
                    <span aria-hidden className="text-faint">
                      /
                    </span>
                  )}
                  {crumb.href && !isLast ? (
                    <Link
                      className="truncate text-muted hover:text-ink"
                      href={crumb.href}
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      aria-current={isLast ? "page" : undefined}
                      className="truncate font-medium text-ink"
                    >
                      {crumb.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        {actions}
        {email && (
          <span className="hidden max-w-56 truncate text-sm text-muted md:inline">
            {email}
          </span>
        )}
        {onSignOut && (
          <button className="btn btn-ghost btn-sm" onClick={onSignOut} type="button">
            Sign out
          </button>
        )}
      </div>
    </header>
  );
}

/** Full-height neutral canvas used behind host screens. */
export function HostCanvas({ children }: { children: ReactNode }) {
  return <div className="flex min-h-screen flex-col bg-canvas">{children}</div>;
}

export function CenteredMessage({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-6">
      <p className="text-sm text-muted">{children}</p>
    </main>
  );
}

const categoryMeta = {
  strength: { label: "Strength", text: "text-strength", soft: "bg-strength-soft" },
  weakness: { label: "Challenge", text: "text-challenge", soft: "bg-challenge-soft" },
  blocker: {
    label: "Organizational blocker",
    text: "text-blocker",
    soft: "bg-blocker-soft",
  },
} as const;

export type Category = keyof typeof categoryMeta;

export function categoryColor(category: Category) {
  return categoryMeta[category];
}

export function CategoryBadge({ category }: { category: Category }) {
  const meta = categoryMeta[category];
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.text}`}
    >
      <span className="dot" />
      {meta.label}
    </span>
  );
}

const statusMeta = {
  draft: { label: "Draft", className: "" },
  live: {
    label: "Live",
    className: "border-strength/25 bg-strength-soft text-strength",
  },
  ended: { label: "Ended", className: "" },
} as const;

export function StatusBadge({ status }: { status: keyof typeof statusMeta }) {
  const meta = statusMeta[status];
  return (
    <span className={`badge ${meta.className}`}>
      {status === "live" && <span className="dot" />}
      {meta.label}
    </span>
  );
}
