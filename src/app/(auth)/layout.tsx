"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { Spinner } from "@/components/ui/feedback";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/dashboard");
    }
  }, [isLoading, user, router]);

  if (!isLoading && user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_20%_10%,rgba(99,102,241,0.45),transparent),radial-gradient(60%_50%_at_90%_90%,rgba(139,92,246,0.35),transparent)]"
          aria-hidden="true"
        />
        <Link href="/" className="relative flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-white/10 backdrop-blur">
            <Sparkles className="size-4" />
          </span>
          <span className="text-sm font-semibold">AI Phone Receptionist</span>
        </Link>

        <div className="relative max-w-md">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-indigo-300">
            Local-first voice automation
          </p>
          <h1 className="mt-3 text-3xl font-semibold leading-tight">
            Every call answered. Every booking captured.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Manage customers, appointments, transcripts and human handoffs from
            one workspace — powered by models that run on your own machine.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            {[
              "AI receptionist for calls and FAQs",
              "Calendar with overlap protection",
              "Transcripts, summaries and handoffs",
            ].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <span className="flex size-5 items-center justify-center rounded-full bg-indigo-500/20 text-[10px] text-indigo-300">
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500">
          Your data stays on your infrastructure.
        </p>
      </div>

      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-5 py-10">
        <Link
          href="/"
          className="mb-8 flex items-center gap-2 text-sm font-semibold text-slate-900 lg:hidden"
        >
          <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Sparkles className="size-4" />
          </span>
          AI Phone Receptionist
        </Link>
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
