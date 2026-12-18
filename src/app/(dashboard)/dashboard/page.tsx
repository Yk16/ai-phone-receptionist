"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CalendarDays,
  Headphones,
  PhoneCall,
  Users,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import type { DashboardSummary } from "@/lib/types";
import { PageHeader, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CallsChart } from "@/components/dashboard/calls-chart";
import {
  appointmentStatusStyles,
  callStatusStyles,
  titleCase,
} from "@/lib/constants";
import { formatDateTime } from "@/lib/format";

const statCards = [
  {
    key: "callsToday",
    label: "Calls today",
    icon: PhoneCall,
    hintKey: "callsTotal",
    hint: (value: number) => `${value} total calls`,
    href: "/calls",
    accent: "bg-indigo-50 text-indigo-600",
  },
  {
    key: "appointmentsUpcoming",
    label: "Upcoming (7 days)",
    icon: CalendarDays,
    hintKey: "appointmentsTotal",
    hint: (value: number) => `${value} appointments overall`,
    href: "/appointments",
    accent: "bg-emerald-50 text-emerald-600",
  },
  {
    key: "customers",
    label: "Customers",
    icon: Users,
    hint: () => "People in your directory",
    href: "/customers",
    accent: "bg-sky-50 text-sky-600",
  },
  {
    key: "handoffsPending",
    label: "Open handoffs",
    icon: Headphones,
    hint: () => "Waiting for a human",
    href: "/handoffs",
    accent: "bg-amber-50 text-amber-600",
  },
] as const;

const statusBarColors: Record<string, string> = {
  PENDING: "bg-amber-400",
  CONFIRMED: "bg-emerald-500",
  COMPLETED: "bg-sky-500",
  CANCELLED: "bg-rose-400",
  RESCHEDULED: "bg-violet-500",
};

export default function DashboardPage() {
  const summaryQuery = useQuery<DashboardSummary>({
    queryKey: ["dashboard", "summary"],
    queryFn: async () => (await api.get<DashboardSummary>("/dashboard/summary")).data,
  });

  if (summaryQuery.isLoading) {
    return (
      <div>
        <PageHeader title="Overview" description="Loading your workspace…" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  if (summaryQuery.isError || !summaryQuery.data) {
    return (
      <div>
        <PageHeader title="Overview" />
        <Card>
          <ErrorState
            message={apiErrorMessage(summaryQuery.error)}
            onRetry={() => void summaryQuery.refetch()}
          />
        </Card>
      </div>
    );
  }

  const summary = summaryQuery.data;
  const statusEntries = Object.entries(summary.appointmentsByStatus).filter(
    ([, count]) => count > 0,
  );
  const statusTotal = statusEntries.reduce((sum, [, count]) => sum + count, 0);

  return (
    <div>
      <PageHeader
        title="Overview"
        description="A snapshot of calls, bookings and handoffs across your business."
        action={
          <Link
            href="/appointments"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500"
          >
            <CalendarDays className="size-4" />
            Manage appointments
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((stat) => {
          const value = summary.totals[stat.key];
          const hintValue = "hintKey" in stat ? summary.totals[stat.hintKey] : 0;
          return (
            <Link key={stat.key} href={stat.href}>
              <Card className="group h-full transition-shadow hover:shadow-md">
                <CardContent className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      {stat.label}
                    </p>
                    <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
                      {value}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {stat.hint(hintValue)}
                    </p>
                  </div>
                  <span
                    className={`flex size-9 items-center justify-center rounded-lg ${stat.accent}`}
                  >
                    <stat.icon className="size-4.5" />
                  </span>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Calls · last 7 days</CardTitle>
              <CardDescription>
                Call sessions started per day (UTC buckets).
              </CardDescription>
            </div>
            <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-200">
              {summary.callsByDay.reduce((sum, day) => sum + day.calls, 0)} calls
            </Badge>
          </CardHeader>
          <CardContent>
            <CallsChart data={summary.callsByDay} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Appointments by status</CardTitle>
              <CardDescription>{statusTotal} appointments recorded.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {statusEntries.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No appointments yet.
              </p>
            ) : (
              statusEntries.map(([status, count]) => {
                const percent = statusTotal
                  ? Math.round((count / statusTotal) * 100)
                  : 0;
                return (
                  <div key={status}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-600">
                        {titleCase(status)}
                      </span>
                      <span className="text-slate-400">
                        {count} · {percent}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${statusBarColors[status] ?? "bg-slate-400"}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Upcoming appointments</CardTitle>
              <CardDescription>Next bookings on the calendar.</CardDescription>
            </div>
            <Link
              href="/appointments"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500"
            >
              View all <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {summary.upcomingAppointments.length === 0 ? (
              <EmptyState
                title="Nothing booked yet"
                description="Appointments created by your receptionist will appear here."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {summary.upcomingAppointments.map((appointment) => (
                  <li
                    key={appointment.id}
                    className="flex items-center justify-between gap-4 px-5 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {appointment.title}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {appointment.customer?.name ?? "Customer"} ·{" "}
                        {formatDateTime(appointment.startTime)}
                      </p>
                    </div>
                    <Badge className={appointmentStatusStyles[appointment.status]}>
                      {titleCase(appointment.status)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Recent calls</CardTitle>
              <CardDescription>Latest conversations handled.</CardDescription>
            </div>
            <Link
              href="/calls"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500"
            >
              View all <ArrowUpRight className="size-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {summary.recentCalls.length === 0 ? (
              <EmptyState
                title="No calls yet"
                description="Once the voice agent is live, call transcripts land here."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {summary.recentCalls.map((call) => (
                  <li key={call.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {call.customer?.name ?? "Unknown caller"}
                      </p>
                      <Badge className={callStatusStyles[call.status]}>
                        {titleCase(call.status)}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-400">
                      {call.summary ??
                        `${formatDateTime(call.startedAt)} · ${call.channel.toLowerCase()}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
