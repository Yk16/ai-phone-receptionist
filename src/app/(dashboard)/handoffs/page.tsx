"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronRight,
  Headphones,
  UserCheck,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import type {
  HandoffRequest,
  HandoffStatus,
  PaginationMeta,
} from "@/lib/types";
import {
  HANDOFF_STATUSES,
  handoffPriorityStyles,
  handoffStatusStyles,
  titleCase,
} from "@/lib/constants";
import { formatDateTime, relativeTime } from "@/lib/format";
import { useAuth } from "@/providers/auth-provider";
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
import { useToast } from "@/components/ui/toast";

export default function HandoffsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<HandoffStatus | "">("");
  const [selected, setSelected] = useState<HandoffRequest | null>(null);

  const listQuery = useQuery<{ items: HandoffRequest[]; meta: PaginationMeta }>({
    queryKey: ["handoffs", { page, status }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "10",
      });
      if (status) params.set("status", status);
      const response = await api.get<HandoffRequest[]>(`/handoffs?${params}`);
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

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Record<string, unknown>;
    }) => api.patch<HandoffRequest>(`/handoffs/${id}`, payload),
    onSuccess: (_response, variables) => {
      toast(
        variables.payload.status === "RESOLVED"
          ? "Handoff resolved"
          : "Handoff updated",
        "success",
      );
      void queryClient.invalidateQueries({ queryKey: ["handoffs"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setSelected(null);
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  return (
    <div>
      <PageHeader
        title="Handoffs"
        description="Calls that need a human — assign, add context and resolve."
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-end sm:justify-between">
          <label className="block w-full sm:max-w-xs">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Status
            </span>
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as HandoffStatus | "");
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {HANDOFF_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {titleCase(item)}
                </option>
              ))}
            </Select>
          </label>
          <p className="text-xs text-slate-400">
            {listQuery.data?.meta.total ?? 0} request
            {(listQuery.data?.meta.total ?? 0) === 1 ? "" : "s"}
          </p>
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading handoffs…" />
        ) : listQuery.isError || !listQuery.data ? (
          <ErrorState
            message={apiErrorMessage(listQuery.error)}
            onRetry={() => void listQuery.refetch()}
          />
        ) : listQuery.data.items.length === 0 ? (
          <EmptyState
            icon={<Headphones className="size-5" />}
            title="No handoff requests"
            description="When the AI decides a caller needs a person, the request appears here."
          />
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {listQuery.data.items.map((handoff) => (
                <li
                  key={handoff.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <button
                    type="button"
                    onClick={() => setSelected(handoff)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                      <Headphones className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-medium text-slate-800">
                          {handoff.reason}
                        </p>
                        <Badge
                          className={handoffPriorityStyles[handoff.priority]}
                        >
                          {titleCase(handoff.priority)}
                        </Badge>
                      </div>
                      <p className="truncate text-xs text-slate-400">
                        {handoff.customer?.name ?? "Unknown caller"} ·{" "}
                        {relativeTime(handoff.createdAt)}
                        {handoff.assignedUser
                          ? ` · assigned to ${handoff.assignedUser.name}`
                          : ""}
                      </p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-2 pl-12 sm:pl-0">
                    <Badge className={handoffStatusStyles[handoff.status]}>
                      {titleCase(handoff.status)}
                    </Badge>
                    {handoff.status === "PENDING" && user ? (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<UserCheck className="size-3.5" />}
                        loading={
                          updateMutation.isPending &&
                          updateMutation.variables?.id === handoff.id
                        }
                        onClick={() =>
                          updateMutation.mutate({
                            id: handoff.id,
                            payload: {
                              status: "ASSIGNED",
                              assignedUserId: user.id,
                            },
                          })
                        }
                      >
                        Assign to me
                      </Button>
                    ) : null}
                    {handoff.status === "PENDING" ||
                    handoff.status === "ASSIGNED" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<CheckCircle2 className="size-3.5" />}
                        onClick={() =>
                          updateMutation.mutate({
                            id: handoff.id,
                            payload: { status: "RESOLVED" },
                          })
                        }
                      >
                        Resolve
                      </Button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setSelected(handoff)}
                      className="rounded-md p-1.5 text-slate-300 hover:bg-slate-100 hover:text-slate-500"
                      aria-label="View handoff"
                    >
                      <ChevronRight className="size-4" />
                    </button>
                  </div>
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

      {selected ? (
        <Modal
          open
          onClose={() => setSelected(null)}
          title="Handoff request"
          description={`Created ${formatDateTime(selected.createdAt)}`}
          footer={
            <>
              <Button variant="outline" onClick={() => setSelected(null)}>
                Close
              </Button>
              {selected.status === "PENDING" || selected.status === "ASSIGNED" ? (
                <Button
                  loading={updateMutation.isPending}
                  onClick={() =>
                    updateMutation.mutate({
                      id: selected.id,
                      payload: { status: "RESOLVED" },
                    })
                  }
                >
                  Mark resolved
                </Button>
              ) : null}
            </>
          }
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={handoffStatusStyles[selected.status]}>
                {titleCase(selected.status)}
              </Badge>
              <Badge className={handoffPriorityStyles[selected.priority]}>
                {titleCase(selected.priority)} priority
              </Badge>
            </div>

            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Reason
              </p>
              <p className="mt-1 text-sm text-slate-700">{selected.reason}</p>
            </div>

            {selected.notes ? (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Notes
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                  {selected.notes}
                </p>
              </div>
            ) : null}

            <dl className="divide-y divide-slate-100 rounded-lg border border-slate-100 px-4">
              <DataRow label="Customer">
                {selected.customer?.name ?? "Unknown caller"}
              </DataRow>
              <DataRow label="Phone">
                {selected.customer?.phone ?? "—"}
              </DataRow>
              <DataRow label="Call">
                {selected.callSession?.sessionId ?? "—"}
              </DataRow>
              <DataRow label="Assigned">
                {selected.assignedUser?.name ?? "Unassigned"}
              </DataRow>
              <DataRow label="Resolved">
                {formatDateTime(selected.resolvedAt)}
              </DataRow>
            </dl>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
