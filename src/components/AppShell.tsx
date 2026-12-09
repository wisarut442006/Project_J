"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { NAV, ROLE_LABEL } from "@/lib/roles";
import { logout, useMe } from "./auth";
import { Icon } from "./icons";
import { cx } from "./ui";

export function Logo({ light, subtitle = "โรงพยาบาลสัตว์" }: { light?: boolean; subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className={cx("grid size-9 place-items-center rounded-xl", light ? "bg-white/15 text-white" : "bg-teal-600 text-white")}>
        <Icon name="paw" size={20} />
      </div>
      <div className="leading-tight">
        <p className={cx("font-bold", light ? "text-white" : "text-slate-900")}>PetCare</p>
        <p className={cx("max-w-[160px] truncate text-[11px]", light ? "text-teal-100" : "text-slate-500")} title={subtitle}>{subtitle}</p>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  const items = NAV.filter((n) => n.roles.some((r) => me.roles.includes(r)));
  const current = items.find((n) => path === n.href || path.startsWith(n.href + "/"));

  const sidebar = (
    <nav className="flex h-full flex-col bg-teal-700 bg-gradient-to-b from-teal-600 to-teal-800 text-teal-50">
      <div className="px-5 py-5">
        <Logo light subtitle={me.clinic?.name} />
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3">
        {items.map((n) => {
          const active = n === current;
          return (
            <li key={n.href}>
              <Link
                href={n.href}
                className={cx(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active ? "bg-white text-teal-700 shadow-sm" : "text-teal-50/90 hover:bg-white/10 hover:text-white",
                )}
              >
                <Icon name={n.icon} size={18} />
                {n.label}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="m-3 rounded-xl bg-white/10 p-3">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-full bg-amber-500 text-sm font-bold text-white">{me.full_name.replace(/^(สพ\.ญ\.|น\.สพ\.)\s*/, "").charAt(0)}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{me.full_name}</p>
            <p className="truncate text-xs text-teal-100">{me.roles.map((r) => ROLE_LABEL[r]).join(", ")}</p>
          </div>
          <button onClick={logout} className="rounded-md p-1.5 text-teal-100 hover:bg-white/10 hover:text-white" title="ออกจากระบบ">
            <Icon name="logout" size={18} />
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/40" />
          <aside className="absolute inset-y-0 left-0 w-64" onClick={(e) => e.stopPropagation()}>
            {sidebar}
          </aside>
        </div>
      )}
      <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100" aria-label="เมนู">
          <Icon name="menu" />
        </button>
        <span className="font-semibold text-slate-900">{current?.label ?? "PetCare"}</span>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
    </div>
  );
}
