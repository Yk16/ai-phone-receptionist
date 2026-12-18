import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  ChartNoAxesColumn,
  Headphones,
  MessagesSquare,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";

const features = [
  {
    icon: PhoneCall,
    title: "Answers every call",
    description:
      "A local AI voice agent greets callers, understands intent and keeps the conversation natural.",
  },
  {
    icon: CalendarClock,
    title: "Books appointments",
    description:
      "Checks availability, prevents double bookings and confirms slots in the business timezone.",
  },
  {
    icon: MessagesSquare,
    title: "Full transcripts",
    description:
      "Every conversation is stored with messages, summaries and sentiment for later review.",
  },
  {
    icon: Users,
    title: "Customer memory",
    description:
      "Recognises repeat callers and keeps appointment history, notes and contact details together.",
  },
  {
    icon: Headphones,
    title: "Human handoff",
    description:
      "Escalates sensitive calls to your team with priority, notes and a clear resolution trail.",
  },
  {
    icon: ChartNoAxesColumn,
    title: "Live dashboard",
    description:
      "Track call volume, upcoming appointments and pending handoffs from one clean workspace.",
  },
];

const steps = [
  {
    title: "Connect your business",
    description:
      "Add your services, opening hours and FAQs — the receptionist answers from your own content.",
  },
  {
    title: "Pick up the phone",
    description:
      "Calls flow through the voice pipeline: speech-to-text, local LLM, text-to-speech and VAD.",
  },
  {
    title: "Review and act",
    description:
      "Appointments, transcripts and handoffs land in the dashboard where your team can follow up.",
  },
];

export default function Home() {
  return (
    <div className="min-h-dvh bg-white">
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Sparkles className="size-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              AI Phone Receptionist
            </span>
          </Link>
          <nav className="flex items-center gap-2">
            <Link
              href="/login"
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800"
            >
              Get started
              <ArrowRight className="size-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(99,102,241,0.16),transparent)]"
            aria-hidden="true"
          />
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center px-5 pb-16 pt-20 text-center sm:pt-28">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
              <BadgeCheck className="size-3.5" />
              100% local · open source · no per-minute fees
            </span>
            <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-slate-900 sm:text-6xl">
              Your front desk,{" "}
              <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">
                answered by AI
              </span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
              An open-source virtual receptionist that picks up calls, books
              appointments, answers FAQs and hands off to your team — running
              entirely on your own infrastructure.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/register"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500"
              >
                Create your workspace
                <ArrowRight className="size-4" />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
              >
                Sign in to dashboard
              </Link>
            </div>
            <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-400">
              <ShieldCheck className="size-3.5" />
              Your calls, transcripts and customer data stay with you.
            </p>
          </div>
        </section>

        <section className="border-y border-slate-200 bg-slate-50/70">
          <div className="mx-auto grid w-full max-w-6xl gap-6 px-5 py-16 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex size-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <feature.icon className="size-4.5" />
                </div>
                <h2 className="mt-4 text-sm font-semibold text-slate-900">
                  {feature.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
                  {feature.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 py-16">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              From ring to resolution
            </h2>
            <p className="mt-3 text-sm text-slate-500">
              Three steps to move your reception desk into the dashboard.
            </p>
          </div>
          <div className="mt-10 grid gap-5 sm:grid-cols-3">
            {steps.map((step, index) => (
              <div
                key={step.title}
                className="relative rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-sm font-semibold text-slate-900">
                  {step.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 pb-20">
          <div className="flex flex-col items-center justify-between gap-5 rounded-2xl bg-slate-900 px-6 py-10 text-center sm:flex-row sm:text-left">
            <div>
              <h2 className="text-xl font-semibold text-white">
                Ready to stop missing calls?
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Set up your workspace in a minute. No credit card, no vendor
                lock-in.
              </p>
            </div>
            <Link
              href="/register"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white px-5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100"
            >
              Get started free
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-xs text-slate-400 sm:flex-row">
          <p>AI Phone Receptionist · local-first voice automation</p>
          <p>Built with Next.js, Express, Prisma, Ollama &amp; LiveKit</p>
        </div>
      </footer>
    </div>
  );
}
