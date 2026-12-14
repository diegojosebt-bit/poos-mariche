"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const SETTINGS_INPUT_CLASS =
  "h-9 text-sm font-normal rounded-lg bg-slate-50/70 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white focus-visible:bg-white transition-colors";

type SettingsCardProps = {
  title: string;
  subtitle?: string;
  titleBadge?: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
};

export function SettingsCard({
  title,
  subtitle,
  titleBadge,
  headerAction,
  children,
  className,
  bodyClassName,
}: SettingsCardProps) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-slate-200/95 bg-white shadow-[0_4px_20px_-4px_rgba(15,23,42,0.08),0_1px_3px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300/90 overflow-hidden flex flex-col",
        className
      )}
    >
      <div className="bg-slate-50/90 border-b border-slate-200/80 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-slate-900">
              {title}
            </h2>
            {titleBadge}
          </div>
          {subtitle && (
            <p className="text-xs text-slate-500 mt-0.5 leading-snug">
              {subtitle}
            </p>
          )}
        </div>
        {headerAction && (
          <div className="flex items-center gap-2 shrink-0">{headerAction}</div>
        )}
      </div>

      <div className={cn("p-5 flex-1", bodyClassName)}>{children}</div>
    </section>
  );
}
