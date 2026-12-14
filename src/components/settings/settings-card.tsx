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
    <div
      className={cn(
        "rounded-2xl p-[1px] bg-gradient-to-b from-slate-300/95 via-slate-200/85 to-slate-200/40 shadow-[0_10px_28px_-10px_rgba(15,23,42,0.11),0_2px_6px_-1px_rgba(15,23,42,0.05)] transition-all duration-200 hover:from-blue-300/85 hover:via-slate-300/85 hover:to-slate-200/55 flex flex-col",
        className
      )}
    >
      <section className="rounded-[15px] bg-white overflow-hidden flex flex-col flex-1">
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
    </div>
  );
}
