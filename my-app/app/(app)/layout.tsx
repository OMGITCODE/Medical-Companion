import Link from "next/link";
import type { ReactNode } from "react";
import { LogOut, Pill } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireSessionUser } from "@/lib/session";
import { signOutAction } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireSessionUser();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/dashboard" className="flex items-center gap-2 text-lg font-semibold">
            <Pill className="size-6" aria-hidden />
            Medicine Companion
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden text-base text-muted-foreground sm:inline">{user.name}</span>
            <form action={signOutAction}>
              <Button type="submit" variant="outline" size="xl">
                <LogOut aria-hidden />
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
