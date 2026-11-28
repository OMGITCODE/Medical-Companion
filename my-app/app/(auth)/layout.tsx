import type { ReactNode } from "react";
import { Pill } from "lucide-react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-2 text-xl font-semibold">
        <Pill className="size-6" aria-hidden />
        Medicine Companion
      </div>
      {children}
    </main>
  );
}
