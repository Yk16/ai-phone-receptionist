"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bot,
  ChevronRight,
  MessageSquareText,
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
import { Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";

export default function CallsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<CallStatus | "">("");
  const [channel, setChannel] = useState<CallChannel | "">("");
  const [selected, setSelected] = useState<CallSession | null>(null);

  const listQuery = useQuery<{ items: CallSession[]; meta: PaginationMeta }>({
    queryKey: ["calls", { page, status, channel }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "10",
      });
      if (status) params.set("status", status);
      if (channel) params.set("channel", channel);
      const response = await api.get<CallSession[]>(`/calls?${params}`);
      return {
        items: response.data,
        meta: response.meta ?? {
          page,
          pageSize: 10,
          total: response.data.length,
          totalPages: 1,
        },
      };
    },
  });

  return (
    <div>
      <PageHeader
        title="Calls"
        description="Conversation history with transcripts, summaries and sentiment."
      />

      <Card>
        <div className="grid gap-3 border-b border-slate-100 px-5 py-4 sm:grid-cols-[1fr_1fr_auto]">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Status
            </span>
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as CallStatus | "");
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {CALL_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {titleCase(item)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Channel
            </span>
            <Select
              value={channel}
              onChange={(event) => {
                setChannel(event.target.value as CallChannel | "");
                setPage(1);
              }}
            >
              <option value="">All channels</option>
              {CALL_CHANNELS.map((item) => (
                <option key={item} value={item}>
                  {titleCase(item)}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex items-end justify-between gap-2 sm:justify-end">
            <p className="pb-2 text-xs text-slate-400">
              {listQuery.data?.meta.total ?? 0} call
              {(listQuery.data?.meta.total ?? 0) === 1 ? "" : "s"}
            </p>
            {status || channel ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatus("");
                  setChannel("");
                  setPage(1);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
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
            title="No calls recorded"
            description="Once the voice agent handles calls, transcripts will be listed here."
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
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                        <PhoneCall className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">
                          {call.customer?.name ?? "Unknown caller"}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {call.summary ??
                            `${titleCase(call.channel)} · ${formatDateTime(call.startedAt)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="hidden text-right text-xs text-slate-400 sm:block">
                        <p>{formatDateTime(call.startedAt)}</p>
                        <p>{formatDuration(call.durationSeconds)}</p>
                      </div>
                      <Badge className={callStatusStyles[call.status]}>
                        {titleCase(call.status)}
                      </Badge>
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

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
        <MessageSquareText className="size-3.5" />
        Live browser calls will start appearing here once the voice pipeline is
        connected.
      </p>

      {selected ? (
        <CallDetailModal call={selected} onClose={() => setSelected(null)} />
      ) : null}
    </div>
  );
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
    queryFn: async () => (await api.get<CallSession>(`/calls/${call.id}`)).data,
  });

  const detail = detailQuery.data ?? call;
  const messages = detail.messages ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      title={`Call with ${detail.customer?.name ?? "unknown caller"}`}
      description={`${titleCase(detail.channel)} · ${formatDateTime(detail.startedAt)} · ${formatDuration(detail.durationSeconds)}`}
      size="lg"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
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
            <Badge className={callStatusStyles[detail.status]}>
              {titleCase(detail.status)}
            </Badge>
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
            <DataRow label="Session">{detail.sessionId}</DataRow>
            <DataRow label="Started">{formatDateTime(detail.startedAt)}</DataRow>
            <DataRow label="Ended">{formatDateTime(detail.endedAt)}</DataRow>
            <DataRow label="Duration">
              {formatDuration(detail.durationSeconds)}
            </DataRow>
            <DataRow label="Messages">{messages.length}</DataRow>
          </dl>

          {detail.summary ? (
            <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-500">
                Summary
              </p>
              <p className="mt-1 text-sm text-slate-700">{detail.summary}</p>
            </div>
          ) : null}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Transcript
            </h3>
            {messages.length === 0 ? (
              <p className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-6 text-center text-xs text-slate-400">
                No transcript messages stored for this call yet.
              </p>
            ) : (
              <div className="max-h-80 space-y-2.5 overflow-y-auto rounded-lg border border-slate-100 bg-slate-50/60 p-3">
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
                              : "flex items-center gap-1.5 rounded-full bg-slate-200/70 px-3 py-1 text-[11px] text-slate-500",
                        )}
                      >
                        {system ? (
                          <Wrench className="size-3" />
                        ) : null}
                        <span className="whitespace-pre-wrap">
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
