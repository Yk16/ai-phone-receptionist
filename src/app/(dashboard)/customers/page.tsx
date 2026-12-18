"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Eye,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  UserRound,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import type { Customer, PaginationMeta } from "@/lib/types";
import { formatDate, formatDateTime, initials } from "@/lib/format";
import { appointmentStatusStyles, callStatusStyles, titleCase } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, DataRow } from "@/components/ui/card";
import { Field, FormError, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";

const customerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  phone: z.string().trim().max(40).optional(),
  email: z
    .string()
    .trim()
    .max(200)
    .refine(
      (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
      "Enter a valid email address",
    )
    .optional(),
  notes: z.string().trim().max(2000).optional(),
});

type CustomerFormValues = z.infer<typeof customerSchema>;

function toPayload(values: CustomerFormValues) {
  return {
    name: values.name,
    phone: values.phone?.trim() || null,
    email: values.email?.trim() || null,
    notes: values.notes?.trim() || null,
  };
}

export default function CustomersPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [formState, setFormState] = useState<
    | { mode: "create" }
    | { mode: "edit"; customer: Customer }
    | { mode: "delete"; customer: Customer }
    | { mode: "view"; customer: Customer }
    | null
  >(null);

  const listQuery = useQuery<{ items: Customer[]; meta: PaginationMeta }>({
    queryKey: ["customers", { page, search }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "10",
      });
      if (search.trim()) params.set("search", search.trim());
      const response = await api.get<Customer[]>(`/customers?${params}`);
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

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/customers/${id}`),
    onSuccess: () => {
      toast("Customer deleted", "success");
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setFormState(null);
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Everyone who has called, booked or been added manually."
        action={
          <Button
            icon={<Plus className="size-4" />}
            onClick={() => setFormState({ mode: "create" })}
          >
            New customer
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Search by name, phone or email"
              className="pl-9"
              aria-label="Search customers"
            />
          </div>
          <p className="text-xs text-slate-400">
            {listQuery.data?.meta.total ?? 0} customer
            {(listQuery.data?.meta.total ?? 0) === 1 ? "" : "s"}
          </p>
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading customers…" />
        ) : listQuery.isError || !listQuery.data ? (
          <ErrorState
            message={apiErrorMessage(listQuery.error)}
            onRetry={() => void listQuery.refetch()}
          />
        ) : listQuery.data.items.length === 0 ? (
          <EmptyState
            icon={<UserRound className="size-5" />}
            title={search ? "No matching customers" : "No customers yet"}
            description={
              search
                ? "Try a different name, phone number or email."
                : "Customers appear here when they call or when you add them."
            }
            action={
              !search ? (
                <Button
                  size="sm"
                  icon={<Plus className="size-3.5" />}
                  onClick={() => setFormState({ mode: "create" })}
                >
                  Add customer
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Customer</th>
                    <th className="px-5 py-2.5 font-medium">Phone</th>
                    <th className="px-5 py-2.5 font-medium">Added</th>
                    <th className="px-5 py-2.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data.items.map((customer) => (
                    <tr key={customer.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
                            {initials(customer.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-800">
                              {customer.name}
                            </p>
                            <p className="truncate text-xs text-slate-400">
                              {customer.email ?? "No email"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-slate-600">
                        {customer.phone ?? "—"}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-400">
                        {formatDate(customer.createdAt)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setFormState({ mode: "view", customer })
                            }
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                            aria-label={`View ${customer.name}`}
                          >
                            <Eye className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFormState({ mode: "edit", customer })
                            }
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                            aria-label={`Edit ${customer.name}`}
                          >
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFormState({ mode: "delete", customer })
                            }
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                            aria-label={`Delete ${customer.name}`}
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={listQuery.data.meta.page}
              totalPages={listQuery.data.meta.totalPages}
              total={listQuery.data.meta.total}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>

      {formState?.mode === "create" || formState?.mode === "edit" ? (
        <CustomerFormModal
          customer={formState.mode === "edit" ? formState.customer : null}
          onClose={() => setFormState(null)}
        />
      ) : null}

      {formState?.mode === "view" ? (
        <CustomerViewModal
          customerId={formState.customer.id}
          onClose={() => setFormState(null)}
        />
      ) : null}

      {formState?.mode === "delete" ? (
        <Modal
          open
          onClose={() => setFormState(null)}
          title="Delete customer"
          description="This cannot be undone."
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setFormState(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(formState.customer.id)}
              >
                Delete
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            Delete <strong>{formState.customer.name}</strong>? Customers with
            existing appointments or calls cannot be deleted until that data is
            reassigned or removed.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}

function CustomerFormModal({
  customer,
  onClose,
}: {
  customer: Customer | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isEdit = Boolean(customer);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: customer?.name ?? "",
      phone: customer?.phone ?? "",
      email: customer?.email ?? "",
      notes: customer?.notes ?? "",
    },
  });

  useEffect(() => {
    reset({
      name: customer?.name ?? "",
      phone: customer?.phone ?? "",
      email: customer?.email ?? "",
      notes: customer?.notes ?? "",
    });
  }, [customer, reset]);

  const mutation = useMutation({
    mutationFn: (values: CustomerFormValues) =>
      isEdit
        ? api.patch<Customer>(`/customers/${customer!.id}`, toPayload(values))
        : api.post<Customer>("/customers", toPayload(values)),
    onSuccess: () => {
      toast(isEdit ? "Customer updated" : "Customer created", "success");
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      onClose();
    },
  });

  const onSubmit = handleSubmit((values) => mutation.mutate(values));

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? "Edit customer" : "New customer"}
      description="Contact details are used by the receptionist to recognise callers."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="customer-form"
            loading={mutation.isPending || isSubmitting}
          >
            {isEdit ? "Save changes" : "Create customer"}
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormError message={mutation.error ? apiErrorMessage(mutation.error) : null} />
        <Field label="Name" htmlFor="customer-name" required error={errors.name?.message}>
          <Input
            id="customer-name"
            placeholder="Jane Doe"
            invalid={Boolean(errors.name)}
            {...register("name")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" htmlFor="customer-phone" error={errors.phone?.message}>
            <Input
              id="customer-phone"
              placeholder="+91 98765 43210"
              invalid={Boolean(errors.phone)}
              {...register("phone")}
            />
          </Field>
          <Field label="Email" htmlFor="customer-email" error={errors.email?.message}>
            <Input
              id="customer-email"
              type="email"
              placeholder="jane@example.com"
              invalid={Boolean(errors.email)}
              {...register("email")}
            />
          </Field>
        </div>
        <Field label="Notes" htmlFor="customer-notes" error={errors.notes?.message}>
          <Textarea
            id="customer-notes"
            placeholder="Preferences, context or anything the team should know."
            invalid={Boolean(errors.notes)}
            {...register("notes")}
          />
        </Field>
      </form>
    </Modal>
  );
}

function CustomerViewModal({
  customerId,
  onClose,
}: {
  customerId: string;
  onClose: () => void;
}) {
  const detailQuery = useQuery<Customer>({
    queryKey: ["customers", customerId],
    queryFn: async () => (await api.get<Customer>(`/customers/${customerId}`)).data,
  });

  return (
    <Modal
      open
      onClose={onClose}
      title="Customer details"
      size="lg"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      {detailQuery.isLoading ? (
        <LoadingState />
      ) : detailQuery.isError || !detailQuery.data ? (
        <ErrorState
          message={apiErrorMessage(detailQuery.error)}
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700">
              {initials(detailQuery.data.name)}
            </span>
            <div>
              <p className="text-base font-semibold text-slate-900">
                {detailQuery.data.name}
              </p>
              <p className="text-xs text-slate-400">
                Customer since {formatDate(detailQuery.data.createdAt)}
              </p>
            </div>
          </div>

          <dl className="divide-y divide-slate-100 rounded-lg border border-slate-100 px-4">
            <DataRow label="Phone">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="size-3.5 text-slate-400" />
                {detailQuery.data.phone ?? "—"}
              </span>
            </DataRow>
            <DataRow label="Email">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="size-3.5 text-slate-400" />
                {detailQuery.data.email ?? "—"}
              </span>
            </DataRow>
            <DataRow label="Notes">
              {detailQuery.data.notes ?? "—"}
            </DataRow>
          </dl>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Recent appointments
            </h3>
            {detailQuery.data.appointments?.length ? (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100">
                {detailQuery.data.appointments.map((appointment) => (
                  <li
                    key={appointment.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-slate-700">
                        {appointment.title}
                      </p>
                      <p className="text-slate-400">
                        {formatDateTime(appointment.startTime)}
                      </p>
                    </div>
                    <Badge className={appointmentStatusStyles[appointment.status]}>
                      {titleCase(appointment.status)}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-400">No appointments.</p>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Recent calls
            </h3>
            {detailQuery.data.callSessions?.length ? (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100">
                {detailQuery.data.callSessions.map((call) => (
                  <li
                    key={call.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-slate-700">
                        {call.summary ?? call.sessionId}
                      </p>
                      <p className="text-slate-400">
                        {formatDateTime(call.startedAt)}
                      </p>
                    </div>
                    <Badge className={callStatusStyles[call.status]}>
                      {titleCase(call.status)}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-400">No calls.</p>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
