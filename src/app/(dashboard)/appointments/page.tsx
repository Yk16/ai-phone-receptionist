"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  Plus,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import type {
  Appointment,
  AppointmentStatus,
  Availability,
  Customer,
  PaginationMeta,
  Service,
} from "@/lib/types";
import {
  APPOINTMENT_STATUSES,
  appointmentStatusStyles,
  titleCase,
} from "@/lib/constants";
import {
  formatDate,
  formatDateTime,
  formatPrice,
  formatTime,
  formatTimeRange,
  todayInputValue,
} from "@/lib/format";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Spinner,
} from "@/components/ui/feedback";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/ui/toast";

export default function AppointmentsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AppointmentStatus | "">("");
  const [date, setDate] = useState("");
  const [creating, setCreating] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);

  const listQuery = useQuery<{ items: Appointment[]; meta: PaginationMeta }>({
    queryKey: ["appointments", { page, status, date }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "10",
      });
      if (status) params.set("status", status);
      if (date) {
        const from = new Date(`${date}T00:00:00`);
        const to = new Date(`${date}T23:59:59.999`);
        params.set("from", from.toISOString());
        params.set("to", to.toISOString());
      }
      const response = await api.get<Appointment[]>(`/appointments?${params}`);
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

  const statusMutation = useMutation({
    mutationFn: ({
      id,
      nextStatus,
    }: {
      id: string;
      nextStatus: AppointmentStatus;
    }) => api.patch<Appointment>(`/appointments/${id}`, { status: nextStatus }),
    onSuccess: (_response, variables) => {
      toast(`Appointment marked ${variables.nextStatus.toLowerCase()}`, "success");
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => api.post<Appointment>(`/appointments/${id}/cancel`),
    onSuccess: () => {
      toast("Appointment cancelled", "success");
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setCancelTarget(null);
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  return (
    <div>
      <PageHeader
        title="Appointments"
        description="Review the calendar, confirm bookings and protect against overlaps."
        action={
          <Button
            icon={<Plus className="size-4" />}
            onClick={() => setCreating(true)}
          >
            New appointment
          </Button>
        }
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
                setStatus(event.target.value as AppointmentStatus | "");
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {APPOINTMENT_STATUSES.map((item) => (
                <option key={item} value={item}>
                  {titleCase(item)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Date
            </span>
            <Input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <div className="flex items-end justify-between gap-2 sm:justify-end">
            <p className="pb-2 text-xs text-slate-400">
              {listQuery.data?.meta.total ?? 0} appointment
              {(listQuery.data?.meta.total ?? 0) === 1 ? "" : "s"}
            </p>
            {status || date ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatus("");
                  setDate("");
                  setPage(1);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading appointments…" />
        ) : listQuery.isError || !listQuery.data ? (
          <ErrorState
            message={apiErrorMessage(listQuery.error)}
            onRetry={() => void listQuery.refetch()}
          />
        ) : listQuery.data.items.length === 0 ? (
          <EmptyState
            icon={<CalendarDays className="size-5" />}
            title="No appointments found"
            description={
              status || date
                ? "Try clearing the filters or choose another day."
                : "Bookings created by the receptionist or your team appear here."
            }
            action={
              <Button
                size="sm"
                icon={<CalendarPlus className="size-3.5" />}
                onClick={() => setCreating(true)}
              >
                New appointment
              </Button>
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">When</th>
                    <th className="px-5 py-2.5 font-medium">Customer</th>
                    <th className="px-5 py-2.5 font-medium">Service</th>
                    <th className="px-5 py-2.5 font-medium">Status</th>
                    <th className="px-5 py-2.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listQuery.data.items.map((appointment) => {
                    const active =
                      appointment.status === "PENDING" ||
                      appointment.status === "CONFIRMED" ||
                      appointment.status === "RESCHEDULED";
                    return (
                      <tr key={appointment.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-800">
                            {formatDateTime(appointment.startTime)}
                          </p>
                          <p className="flex items-center gap-1 text-xs text-slate-400">
                            <Clock className="size-3" />
                            {formatTimeRange(
                              appointment.startTime,
                              appointment.endTime,
                            )}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-700">
                            {appointment.customer?.name ?? "—"}
                          </p>
                          <p className="text-xs text-slate-400">
                            {appointment.customer?.phone ?? "No phone"}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <p className="text-slate-700">
                            {appointment.service?.name ?? appointment.title}
                          </p>
                          <p className="text-xs text-slate-400">
                            {appointment.service
                              ? `${appointment.service.durationMinutes} min`
                              : "Custom"}
                          </p>
                        </td>
                        <td className="px-5 py-3">
                          <Badge
                            className={appointmentStatusStyles[appointment.status]}
                          >
                            {titleCase(appointment.status)}
                          </Badge>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {appointment.status === "PENDING" ||
                            appointment.status === "RESCHEDULED" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                loading={
                                  statusMutation.isPending &&
                                  statusMutation.variables?.id === appointment.id
                                }
                                onClick={() =>
                                  statusMutation.mutate({
                                    id: appointment.id,
                                    nextStatus: "CONFIRMED",
                                  })
                                }
                              >
                                Confirm
                              </Button>
                            ) : null}
                            {appointment.status === "CONFIRMED" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  statusMutation.mutate({
                                    id: appointment.id,
                                    nextStatus: "COMPLETED",
                                  })
                                }
                              >
                                Complete
                              </Button>
                            ) : null}
                            {active ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-rose-600 hover:bg-rose-50"
                                onClick={() => setCancelTarget(appointment)}
                              >
                                Cancel
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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

      {creating ? (
        <AppointmentFormModal onClose={() => setCreating(false)} />
      ) : null}

      {cancelTarget ? (
        <Modal
          open
          onClose={() => setCancelTarget(null)}
          title="Cancel appointment"
          description="The slot becomes available again immediately."
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setCancelTarget(null)}>
                Keep appointment
              </Button>
              <Button
                variant="danger"
                loading={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(cancelTarget.id)}
              >
                Cancel appointment
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            Cancel <strong>{cancelTarget.title}</strong> for{" "}
            <strong>{cancelTarget.customer?.name ?? "this customer"}</strong> on{" "}
            {formatDateTime(cancelTarget.startTime)}?
          </p>
        </Modal>
      ) : null}
    </div>
  );
}

const appointmentFormSchema = z.object({
  customerId: z.string().min(1, "Choose a customer"),
  serviceId: z.string().optional(),
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(160),
  description: z.string().trim().max(2000).optional(),
});

type AppointmentFormValues = z.infer<typeof appointmentFormSchema>;

function AppointmentFormModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [date, setDate] = useState(todayInputValue());
  const [selectedSlot, setSelectedSlot] = useState<{
    startTime: string;
    endTime: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: {
      customerId: "",
      serviceId: "",
      title: "",
      description: "",
    },
  });

  const serviceId = useWatch({ control, name: "serviceId" });

  const customersQuery = useQuery<Customer[]>({
    queryKey: ["customers", "options"],
    queryFn: async () =>
      (await api.get<Customer[]>("/customers?page=1&pageSize=100")).data,
  });

  const servicesQuery = useQuery<Service[]>({
    queryKey: ["services"],
    queryFn: async () => (await api.get<Service[]>("/business/me/services")).data,
  });

  const availabilityQuery = useQuery<Availability>({
    queryKey: ["availability", date, serviceId || "default"],
    queryFn: async () => {
      const params = new URLSearchParams({ date });
      if (serviceId) params.set("serviceId", serviceId);
      return (await api.get<Availability>(`/appointments/availability?${params}`))
        .data;
    },
    enabled: Boolean(date),
  });

  const selectedService = useMemo(
    () => servicesQuery.data?.find((service) => service.id === serviceId),
    [servicesQuery.data, serviceId],
  );

  const mutation = useMutation({
    mutationFn: (values: AppointmentFormValues) => {
      if (!selectedSlot) throw new Error("Choose a time slot");
      return api.post<Appointment>("/appointments", {
        customerId: values.customerId,
        serviceId: values.serviceId || null,
        title: values.title,
        description: values.description?.trim() || null,
        startTime: selectedSlot.startTime,
        endTime: selectedSlot.endTime,
        status: "CONFIRMED",
      });
    },
    onSuccess: () => {
      toast("Appointment created", "success");
      void queryClient.invalidateQueries({ queryKey: ["appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["availability"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      onClose();
    },
  });

  const onSubmit = handleSubmit((values) => {
    if (!selectedSlot) {
      toast("Choose an available time slot first", "error");
      return;
    }
    mutation.mutate(values);
  });

  const slots = availabilityQuery.data?.slots ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      title="New appointment"
      description="Pick a customer, service and an open slot from the calendar."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="appointment-form"
            loading={mutation.isPending || isSubmitting}
          >
            Book appointment
          </Button>
        </>
      }
    >
      <form
        id="appointment-form"
        onSubmit={onSubmit}
        className="space-y-4"
        noValidate
      >
        <FormError
          message={
            mutation.error
              ? apiErrorMessage(mutation.error)
              : errors.customerId?.message
          }
        />

        {customersQuery.isLoading ? (
          <LoadingState label="Loading customers…" />
        ) : customersQuery.isError ? (
          <ErrorState
            message={apiErrorMessage(customersQuery.error)}
            onRetry={() => void customersQuery.refetch()}
          />
        ) : (customersQuery.data?.length ?? 0) === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
            You need a customer before booking.{" "}
            <Link href="/customers" className="font-medium underline">
              Add a customer
            </Link>{" "}
            first.
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Customer"
            htmlFor="appointment-customer"
            required
            error={errors.customerId?.message}
          >
            <Select
              id="appointment-customer"
              invalid={Boolean(errors.customerId)}
              disabled={customersQuery.isLoading}
              {...register("customerId")}
            >
              <option value="">Select a customer</option>
              {customersQuery.data?.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.phone ? ` · ${customer.phone}` : ""}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Service" htmlFor="appointment-service">
            <Select
              id="appointment-service"
              {...register("serviceId", {
                onChange: (event) => {
                  setSelectedSlot(null);
                  const service = servicesQuery.data?.find(
                    (item) => item.id === event.target.value,
                  );
                  if (service) setValue("title", service.name);
                },
              })}
            >
              <option value="">Custom / default duration</option>
              {servicesQuery.data?.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name} · {service.durationMinutes} min
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Title"
            htmlFor="appointment-title"
            required
            error={errors.title?.message}
          >
            <Input
              id="appointment-title"
              placeholder="Consultation"
              invalid={Boolean(errors.title)}
              {...register("title")}
            />
          </Field>
          <Field label="Date" htmlFor="appointment-date" required>
            <Input
              id="appointment-date"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setSelectedSlot(null);
              }}
            />
          </Field>
        </div>

        {selectedService ? (
          <p className="-mt-2 text-xs text-slate-400">
            {selectedService.durationMinutes} min ·{" "}
            {formatPrice(selectedService.priceInPaise)}
          </p>
        ) : null}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700">
              Available slots
            </span>
            {availabilityQuery.isFetching ? <Spinner /> : null}
          </div>

          {availabilityQuery.isError ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {apiErrorMessage(availabilityQuery.error)}
            </p>
          ) : availabilityQuery.data?.closed ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
              The business is closed on {formatDate(`${date}T00:00:00`)}.
            </p>
          ) : slots.length === 0 ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
              No slots available for this day.
            </p>
          ) : (
            <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto rounded-lg border border-slate-100 p-2 sm:grid-cols-4">
              {slots.map((slot) => {
                const disabled = !slot.available;
                const selected = selectedSlot?.startTime === slot.startTime;
                return (
                  <button
                    key={slot.startTime}
                    type="button"
                    disabled={disabled}
                    onClick={() => setSelectedSlot(slot)}
                    className={cn(
                      "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors",
                      selected
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : disabled
                          ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300 line-through"
                          : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700",
                    )}
                  >
                    {formatTime(slot.startTime)}
                  </button>
                );
              })}
            </div>
          )}
          {selectedSlot ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
              <Check className="size-3.5" />
              Selected {formatTimeRange(selectedSlot.startTime, selectedSlot.endTime)}
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-400">
              {availabilityQuery.data?.durationMinutes
                ? `${availabilityQuery.data.durationMinutes} min slots`
                : "Select a slot to continue."}
            </p>
          )}
        </div>

        <Field
          label="Notes"
          htmlFor="appointment-description"
          error={errors.description?.message}
        >
          <Textarea
            id="appointment-description"
            placeholder="Optional context for the team."
            invalid={Boolean(errors.description)}
            {...register("description")}
          />
        </Field>
      </form>
    </Modal>
  );
}
