"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ChevronRight,
  PhoneOff,
  Radio,
  RefreshCw,
  Search,
  PhoneCall,
  UserRound,
  Wrench,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import type {
  CallChannel,
  CallSession,
  CallStatus,
  PaginationMeta,
} from "@/lib/types";
import {
  CALL_CHANNELS,
  CALL_STATUSES,
  callStatusStyles,
  sentimentStyles,
  titleCase,
} from "@/lib/constants";
import {
  formatDateTime,
  formatDuration,
  relativeTime,
} from "@/lib/format";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, DataRow } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";

function transport(call: CallSession) {
  const ext = call.metadata?.extension;
  if (call.channel === "PHONE" && typeof ext === "string") return "Phone · Ext. " + ext;
  if (call.metadata?.source === "livekit") return "Browser · LiveKit";
  if (call.metadata?.source === "dashboard-web-voice") return "Browser · WebSocket";
  return titleCase(call.channel);
}

function CallBadge({ call }: { call: CallSession }) {
  if (call.live) return (
    <Badge className={call.endRequestedAt ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-emerald-50 text-emerald-800 ring-emerald-200"}>
      <span className="mr-1.5 inline-block size-1.5 rounded-full bg-current" />
      {call.endRequestedAt ? "Ending" : "Live"}
    </Badge>
  );
  if (call.status === "IN_PROGRESS") return <Badge className="bg-slate-100 text-slate-600 ring-slate-200">Unverified</Badge>;
  return <Badge className={callStatusStyles[call.status]}>{titleCase(call.status)}</Badge>;
}

function Elapsed({ call }: { call: CallSession }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!call.live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [call.live]);
  const seconds = call.live ? Math.max(0, Math.floor((now - Date.parse(call.startedAt)) / 1000)) : call.durationSeconds;
  return <span className="tabular-nums">{formatDuration(seconds)}</span>;
}

export default function CallsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<CallStatus | "">("");
  const [channel, setChannel] = useState<CallChannel | "">("");
  const [selected, setSelected] = useState<CallSession | null>(null);
  const [live, setLive] = useState(false);
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(term.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [term]);

  const listQuery = useQuery<{ items: CallSession[]; meta: PaginationMeta }>({
    queryKey: ["calls", { page, status, channel, live, search }],
    refetchInterval: selected ? false : 7500,
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), pageSize: "10" });
      if (live) params.set("live", "true");
      if (status) params.set("status", status);
      if (channel) params.set("channel", channel);
      if (search) params.set("search", search);
      const response = await api.get<CallSession[]>(`/calls?${params}`);
      return {
        items: response.data,
        meta: response.meta ?? { page, pageSize: 10, total: response.data.length, totalPages: 1 },
      };
    },
  });
  const count = listQuery.isError ? undefined : listQuery.data?.meta.liveCount;
  const filtered = status || channel || term;
  return (
    <div>
      <PageHeader
        title="Calls"
        description="Follow live conversations and review past calls."
        action={
          <Button size="sm" variant="outline" disabled={listQuery.isFetching} onClick={() => void listQuery.refetch()}>
            <RefreshCw className={cn("size-3.5", listQuery.isFetching && "animate-spin")} /> Refresh
          </Button>
        }
      />
      <Card>
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 sm:px-5">
          <div role="group" aria-label="Call view" className="flex gap-5">
            {[false, true].map(value => (
              <button key={String(value)} aria-pressed={live === value} type="button"
                onClick={() => { setLive(value); setStatus(""); setPage(1); }}
                className={cn("flex items-center gap-2 border-b-2 py-4 text-sm font-medium",
                  live === value ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-900")}>
                {value ? <>Live now <span className={cn("rounded-md px-2 py-0.5 text-xs tabular-nums",
                  count ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>{count ?? "–"}</span></> : "All calls"}
              </button>
            ))}
          </div>
          <span className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex">
            <Radio className="size-3.5" /> Updates automatically
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div className="relative w-full sm:min-w-56 sm:flex-1">
            <Search className="absolute top-3 left-3 size-4 text-slate-400" />
            <Input type="search" maxLength={100} aria-label="Search calls" placeholder="Name, phone or extension"
              className="pl-9!" value={term} onChange={e => setTerm(e.target.value)} />
          </div>
          {!live && <div className="min-w-32 flex-1 sm:max-w-44">
            <Select aria-label="Status" value={status} onChange={e => { setStatus(e.target.value as CallStatus | ""); setPage(1); }}>
              <option value="">All statuses</option>
              {CALL_STATUSES.map(item => <option key={item} value={item}>{titleCase(item)}</option>)}
            </Select>
          </div>}
          <div className="min-w-32 flex-1 sm:max-w-44">
            <Select aria-label="Channel" value={channel} onChange={e => { setChannel(e.target.value as CallChannel | ""); setPage(1); }}>
              <option value="">All channels</option>
              {CALL_CHANNELS.map(item => <option key={item} value={item}>{titleCase(item)}</option>)}
            </Select>
          </div>
          {filtered && <Button variant="ghost" size="sm" onClick={() => {
            setStatus(""); setChannel(""); setTerm(""); setSearch(""); setPage(1);
          }}>Clear</Button>}
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading calls…" />
        ) : listQuery.isError || !listQuery.data ? (
          <ErrorState
            message={apiErrorMessage(listQuery.error)}
            onRetry={() => void listQuery.refetch()}
          />
        ) : listQuery.data.items.length === 0 ? (
          <EmptyState
            icon={<PhoneCall className="size-5" />}
            title={filtered ? "No matching calls" : live ? "No live calls" : "No calls recorded"}
            description={filtered ? "Try another search or clear the filters." : "New calls appear automatically when the receptionist answers."}
          />
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {listQuery.data.items.map((call) => (
                <li key={call.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(call)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full",
                        call.live ? "bg-emerald-50 text-emerald-700" : "bg-indigo-50 text-indigo-600")}>
                        <PhoneCall className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">
                          {call.customer?.name ?? "Unknown caller"}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {transport(call)}
                          <span className="hidden sm:inline"> · {call._count?.messages ?? 0} {call._count?.messages === 1 ? "message" : "messages"}
                            {call.summary && " · " + call.summary}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                      <div className="text-right text-xs text-slate-500">
                        <p className="hidden sm:block">{formatDateTime(call.startedAt)}</p>
                        <p><Elapsed call={call} /></p>
                      </div>
                      <CallBadge call={call} />
                      <ChevronRight className="size-4 text-slate-300" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination
              page={listQuery.data.meta.page}
              totalPages={listQuery.data.meta.totalPages}
              total={listQuery.data.meta.total}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>

      {listQuery.data?.items.some(call => call.status === "IN_PROGRESS" && !call.live) && (
        <p className="mt-3 text-xs text-slate-500">Unverified calls have no recent signal from the receptionist. They are excluded from Live now.</p>
      )}

      {selected ? (
        <CallDetailModal call={selected} onClose={() => { setSelected(null); void listQuery.refetch(); }} />
      ) : null}
    </div>
  );
}

function CallActions({ call, onClose }: { call: CallSession; onClose: () => void }) {
  const client = useQueryClient();
  const [action, setAction] = useState<"end" | "handoff" | null>(null);
  const [reason, setReason] = useState("");
  const pending = call.handoffRequests?.some(h => h.status === "PENDING" || h.status === "ASSIGNED");
  const change = useMutation({
    mutationFn: async (choice: "end" | "handoff") => {
      if (choice === "end") await api.post(`/calls/${call.id}/end`);
      else await api.post("/handoffs", { callSessionId: call.id, customerId: call.customerId, reason: reason.trim() });
    },
    onSuccess: async () => {
      setAction(null);
      await Promise.all(["calls", "handoffs", "dashboard"].map(key => client.invalidateQueries({ queryKey: [key] })));
    },
    onError: () => void client.invalidateQueries({ queryKey: ["calls"] }),
  });
  const ending = call.live && (call.endRequestedAt || (change.isSuccess && change.variables === "end"));
  const confirm = action === "end" && call.live && !ending;
  const handoff = action === "handoff" && !pending;

  return <div className="w-full space-y-2">
    {change.isError && <p role="alert" className="text-sm text-rose-700">{apiErrorMessage(change.error)}</p>}
    {confirm && <p className="text-sm text-slate-700">End this call for everyone? This disconnects the caller and the receptionist.</p>}
    {handoff && <Input aria-label="Handoff reason" placeholder="What should staff follow up on?" value={reason} maxLength={1000}
      onChange={e => setReason(e.target.value)} />}
    <div className="flex flex-wrap items-center justify-end gap-2">
      {confirm || handoff ? <>
        <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => { change.reset(); setAction(null); }}>Cancel</Button>
        <Button size="sm" variant={confirm ? "danger" : "primary"} loading={change.isPending}
          disabled={handoff && reason.trim().length < 3} onClick={() => change.mutate(confirm ? "end" : "handoff")}>
          {confirm ? "Confirm end" : "Create handoff"}
        </Button>
      </> : <>
        {pending ? <span className="mr-auto text-xs text-amber-800">Handoff requested</span> :
          <Button size="sm" variant="secondary" onClick={() => { change.reset(); setAction("handoff"); }}>Request handoff</Button>}
        {call.live && <Button size="sm" variant="danger" disabled={!!ending} onClick={() => { change.reset(); setAction("end"); }}>
          <PhoneOff className="size-3.5" /> {ending ? "Ending…" : "End call"}
        </Button>}
        <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
      </>}
    </div>
  </div>;
}

function CallDetailModal({
  call,
  onClose,
}: {
  call: CallSession;
  onClose: () => void;
}) {
  const detailQuery = useQuery<CallSession>({
    queryKey: ["calls", call.id],
    refetchInterval: query => query.state.data?.status === "IN_PROGRESS" && query.state.data.voiceHeartbeatAt
      ? query.state.data.endRequestedAt && Date.now() - Date.parse(query.state.data.endRequestedAt) < 10_000 ? 1500 : 5000 : false,
    queryFn: async () => (await api.get<CallSession>(`/calls/${call.id}`)).data,
  });

  const detail = detailQuery.data ?? call;
  const messages = detail.messages ?? [];
  const transcript = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const list = transcript.current;
    if (list && call.live && follow.current) list.scrollTop = list.scrollHeight;
  }, [call.live, messages.length]);

  return (
    <Modal
      open
      onClose={onClose}
      title={`Call with ${detail.customer?.name ?? "unknown caller"}`}
      description={<>{transport(detail)} · {formatDateTime(detail.startedAt)} · <Elapsed call={detail} /></>}
      size="lg"
      footer={detailQuery.isSuccess && <CallActions call={detail} onClose={onClose} />}
    >
      {detailQuery.isLoading ? (
        <LoadingState />
      ) : detailQuery.isError ? (
        <ErrorState
          message={apiErrorMessage(detailQuery.error)}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <CallBadge call={detail} />
            {detail.sentiment ? (
              <Badge className={sentimentStyles[detail.sentiment]}>
                {titleCase(detail.sentiment)} sentiment
              </Badge>
            ) : null}
            <span className="text-xs text-slate-400">
              {relativeTime(detail.startedAt)}
            </span>
          </div>

          <dl className="divide-y divide-slate-100 rounded-lg border border-slate-100 px-4">
            {detail.customer?.phone && <DataRow label="Phone">{detail.customer.phone}</DataRow>}
            {detail.endedAt && <DataRow label="Ended">{formatDateTime(detail.endedAt)}</DataRow>}
            {detail.endReason && <DataRow label="End reason">{detail.endReason}</DataRow>}
            <details className="py-2 text-xs text-slate-500">
              <summary className="cursor-pointer font-medium">{messages.length} {messages.length === 1 ? "message" : "messages"} · Session details</summary>
              <DataRow label="Started">{formatDateTime(detail.startedAt)}</DataRow>
              <DataRow label="Session" className="[&_dd]:break-all">{detail.sessionId}</DataRow>
            </details>
          </dl>

          {detail.summary ? (
            <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-500">
                Summary
              </p>
              <p className="mt-1 text-sm wrap-anywhere text-slate-700">{detail.summary}</p>
            </div>
          ) : null}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              {detail.live ? "Live transcript" : "Transcript"}
            </h3>
            {messages.length === 0 ? (
              <p className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-6 text-center text-xs text-slate-400">
                No transcript messages stored for this call yet.
              </p>
            ) : (
              <div ref={transcript} role="log" aria-label="Call transcript" onScroll={event => {
                const list = event.currentTarget;
                follow.current = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
              }} className="max-h-80 space-y-2.5 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                {messages.map((message) => {
                  const isUser = message.role === "USER";
                  const isAssistant = message.role === "ASSISTANT";
                  const system = !isUser && !isAssistant;
                  return (
                    <div
                      key={message.id}
                      className={cn(
                        "flex gap-2",
                        isUser ? "flex-row-reverse" : "flex-row",
                        system && "justify-center",
                      )}
                    >
                      {!system ? (
                        <span
                          className={cn(
                            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full",
                            isUser
                              ? "bg-indigo-600 text-white"
                              : "bg-white text-indigo-600 ring-1 ring-slate-200",
                          )}
                        >
                          {isUser ? (
                            <UserRound className="size-3.5" />
                          ) : (
                            <Bot className="size-3.5" />
                          )}
                        </span>
                      ) : null}
                      <div
                        className={cn(
                          "max-w-[80%] rounded-xl px-3 py-2 text-sm leading-relaxed",
                          isUser
                            ? "bg-indigo-600 text-white"
                            : isAssistant
                              ? "bg-white text-slate-700 ring-1 ring-slate-200"
                              : "flex items-center gap-1.5 rounded-lg bg-slate-200/70 px-3 py-1 text-xs text-slate-600",
                        )}
                      >
                        {system ? (
                          <Wrench className="size-3 shrink-0" />
                        ) : null}
                        <span className="whitespace-pre-wrap wrap-anywhere">
                          {message.content}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {detail.handoffRequests?.length ? (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Handoffs
              </h3>
              <ul className="space-y-2">
                {detail.handoffRequests.map((handoff) => (
                  <li
                    key={handoff.id}
                    className="rounded-lg border border-slate-100 px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-700">
                        {handoff.reason}
                      </p>
                      <Badge
                        className={
                          handoff.status === "RESOLVED"
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                            : "bg-amber-50 text-amber-700 ring-amber-200"
                        }
                      >
                        {titleCase(handoff.status)}
                      </Badge>
                    </div>
                    {handoff.notes ? (
                      <p className="mt-1 text-xs text-slate-500">
                        {handoff.notes}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
