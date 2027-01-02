"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { ThemeToggle } from "@/components/theme-toggle";
import { CommandBar } from "@/components/command-bar";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import {
  Check,
  Home,
  KanbanSquare,
  LogOut,
  MessageSquare,
  TrendingUp,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

type NavItem = { name: string; href: string; icon: LucideIcon };

const MAIN_NAV: NavItem[] = [
  { name: "Dashboard", href: "/", icon: Home },
  { name: "Board", href: "/board", icon: KanbanSquare },
  { name: "Insight (RAG)", href: "/chat", icon: MessageSquare },
];
const MANAGE_NAV: NavItem[] = [
  { name: "Members", href: "/members", icon: Users },
  { name: "Usage", href: "/usage", icon: TrendingUp },
];
const ACCOUNT_NAV: NavItem = { name: "Account", href: "/account", icon: UserRound };
// The phone bar has room for five. Account is in the header there.
const NAV_ITEMS = [...MAIN_NAV, ...MANAGE_NAV];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase() || "?";
}

function SideLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`relative flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
        active
          ? "bg-white/15 text-sidebar-foreground before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-coral"
          : "text-sidebar-foreground/75 hover:bg-white/10 hover:text-sidebar-foreground"
      }`}
    >
      <item.icon className="size-4" />
      {item.name}
    </Link>
  );
}

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isLoading && !user) {
      router.push("/login");
    }
  }, [user, isLoading, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-muted-foreground">Loading session...</p>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      <aside className="hidden w-56 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">
        <div className="flex h-14 items-center gap-2.5 px-4">
          <span className="flex size-7 items-center justify-center rounded-lg bg-coral text-coral-foreground">
            <Check className="size-4" strokeWidth={3} />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">TaskSight</span>
        </div>

        <div className="px-3 pb-3">
          <WorkspaceSwitcher tone="sidebar" />
        </div>

        <nav className="flex-1 overflow-y-auto px-3">
          <div className="space-y-0.5">
            {MAIN_NAV.map((item) => (
              <SideLink key={item.name} item={item} active={pathname === item.href} />
            ))}
          </div>
          <p className="px-3 pt-5 pb-1 text-[11px] font-medium tracking-wider text-sidebar-foreground/70 uppercase">
            Manage
          </p>
          <div className="space-y-0.5">
            {[...MANAGE_NAV, ACCOUNT_NAV].map((item) => (
              <SideLink key={item.name} item={item} active={pathname === item.href} />
            ))}
          </div>
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2.5 px-1">
            <span
              aria-hidden="true"
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-[11px] font-semibold"
            >
              {initials(user.name)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-medium">{user.name}</p>
              <p className="truncate text-[11px] text-sidebar-foreground/70">{user.email}</p>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-1">
            <ThemeToggle className="text-sidebar-foreground/80 hover:bg-white/10 hover:text-sidebar-foreground" />
            <Button
              variant="ghost"
              size="sm"
              onClick={logout}
              className="flex-1 justify-start text-sidebar-foreground/80 hover:bg-white/10 hover:text-sidebar-foreground"
            >
              <LogOut /> Sign out
            </Button>
          </div>
        </div>
      </aside>

      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-4 md:hidden">
          <span className="text-lg font-semibold text-primary">TaskSight</span>
          <WorkspaceSwitcher className="mx-2 min-w-0 flex-1" />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link
              href={ACCOUNT_NAV.href}
              aria-label="Account"
              aria-current={pathname === ACCOUNT_NAV.href ? "page" : undefined}
              className={buttonVariants({ variant: "ghost", size: "icon" })}
            >
              <ACCOUNT_NAV.icon className="h-4 w-4" />
            </Link>
            <Button variant="ghost" size="icon" onClick={logout} aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 md:px-6 md:py-5">{children}</div>

        {pathname !== "/chat" && <CommandBar />}

        <nav className="flex h-14 shrink-0 items-center justify-around border-t bg-card pb-safe md:hidden">
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.name}
                href={item.href}
                className={`flex h-full w-full flex-col items-center justify-center space-y-1 ${
                  isActive ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <item.icon className="h-5 w-5" />
                <span className="text-[10px] font-medium">{item.name}</span>
              </Link>
            );
          })}
        </nav>
      </main>
    </div>
  );
}
