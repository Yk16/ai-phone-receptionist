"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  BadgeIndianRupee,
  Building2,
  Clock,
  HelpCircle,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, apiErrorMessage } from "@/lib/api";
import type { Business, Faq, Service } from "@/lib/types";
import { authQueryKey } from "@/providers/auth-provider";
import { DAY_NAMES } from "@/lib/constants";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

const TABS = [
  { id: "profile", label: "Business", icon: Building2 },
  { id: "hours", label: "Hours", icon: Clock },
  { id: "services", label: "Services", icon: BadgeIndianRupee },
  { id: "faqs", label: "FAQs", icon: HelpCircle },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function SettingsPage() {
  const [tab, setTab] = useState<TabId>("profile");
  const businessQuery = useQuery<Business>({
    queryKey: ["business", "me"],
    queryFn: async () => (await api.get<Business>("/business/me")).data,
  });

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Configure how your AI receptionist represents and schedules for your business."
      />

      <div className="mb-4 flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "inline-flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-colors",
              tab === item.id
                ? "bg-slate-900 text-white"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
            )}
          >
            <item.icon className="size-3.5" />
            {item.label}
          </button>
        ))}
      </div>

      {businessQuery.isLoading ? (
        <Card>
          <LoadingState label="Loading settings…" />
        </Card>
      ) : businessQuery.isError || !businessQuery.data ? (
        <Card>
          <ErrorState
            message={apiErrorMessage(businessQuery.error)}
            onRetry={() => void businessQuery.refetch()}
          />
        </Card>
      ) : (
        <>
          {tab === "profile" ? (
            <ProfileSection business={businessQuery.data} />
          ) : null}
          {tab === "hours" ? (
            <HoursSection
              key={`${businessQuery.data.id}-${businessQuery.data.updatedAt}`}
              business={businessQuery.data}
            />
          ) : null}
          {tab === "services" ? <ServicesSection /> : null}
          {tab === "faqs" ? <FaqsSection /> : null}
        </>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Business profile + reception settings                                      */
/* -------------------------------------------------------------------------- */

const businessSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  email: z
    .string()
    .trim()
    .max(200)
    .refine(
      (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
      "Enter a valid email",
    )
    .optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  description: z.string().trim().max(2000).optional(),
  timezone: z.string().trim().min(1),
});

type BusinessValues = z.infer<typeof businessSchema>;

const settingsSchema = z.object({
  appointmentDuration: z.number().int().min(5).max(480),
  bufferMinutes: z.number().int().min(0).max(120),
  maxAdvanceDays: z.number().int().min(1).max(365),
  greetingMessage: z.string().trim().max(1000).optional(),
  afterHoursMessage: z.string().trim().max(1000).optional(),
});

type SettingsValues = z.infer<typeof settingsSchema>;

const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
];

function ProfileSection({ business }: { business: Business }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const profileForm = useForm<BusinessValues>({
    resolver: zodResolver(businessSchema),
    defaultValues: {
      name: business.name,
      email: business.email ?? "",
      phone: business.phone ?? "",
      address: business.address ?? "",
      description: business.description ?? "",
      timezone: business.timezone,
    },
  });

  const settingsForm = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      appointmentDuration: business.settings?.appointmentDuration ?? 30,
      bufferMinutes: business.settings?.bufferMinutes ?? 0,
      maxAdvanceDays: business.settings?.maxAdvanceDays ?? 30,
      greetingMessage: business.settings?.greetingMessage ?? "",
      afterHoursMessage: business.settings?.afterHoursMessage ?? "",
    },
  });

  useEffect(() => {
    profileForm.reset({
      name: business.name,
      email: business.email ?? "",
      phone: business.phone ?? "",
      address: business.address ?? "",
      description: business.description ?? "",
      timezone: business.timezone,
    });
    settingsForm.reset({
      appointmentDuration: business.settings?.appointmentDuration ?? 30,
      bufferMinutes: business.settings?.bufferMinutes ?? 0,
      maxAdvanceDays: business.settings?.maxAdvanceDays ?? 30,
      greetingMessage: business.settings?.greetingMessage ?? "",
      afterHoursMessage: business.settings?.afterHoursMessage ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, business.updatedAt]);

  const profileMutation = useMutation({
    mutationFn: (values: BusinessValues) =>
      api.patch<Business>("/business/me", {
        name: values.name,
        email: values.email?.trim() || null,
        phone: values.phone?.trim() || null,
        address: values.address?.trim() || null,
        description: values.description?.trim() || null,
        timezone: values.timezone,
      }),
    onSuccess: () => {
      toast("Business profile updated", "success");
      void queryClient.invalidateQueries({ queryKey: ["business"] });
      void queryClient.invalidateQueries({ queryKey: authQueryKey });
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  const settingsMutation = useMutation({
    mutationFn: (values: SettingsValues) =>
      api.patch("/business/me/settings", {
        appointmentDuration: values.appointmentDuration,
        bufferMinutes: values.bufferMinutes,
        maxAdvanceDays: values.maxAdvanceDays,
        greetingMessage: values.greetingMessage?.trim() || null,
        afterHoursMessage: values.afterHoursMessage?.trim() || null,
      }),
    onSuccess: () => {
      toast("Reception settings updated", "success");
      void queryClient.invalidateQueries({ queryKey: ["business"] });
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Business profile</CardTitle>
            <CardDescription>
              Shown to callers and used for scheduling.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={profileForm.handleSubmit((values) =>
              profileMutation.mutate(values),
            )}
            className="space-y-4"
            noValidate
          >
            <FormError
              message={
                profileMutation.error
                  ? apiErrorMessage(profileMutation.error)
                  : null
              }
            />
            <Field
              label="Business name"
              htmlFor="settings-name"
              required
              error={profileForm.formState.errors.name?.message}
            >
              <Input
                id="settings-name"
                invalid={Boolean(profileForm.formState.errors.name)}
                {...profileForm.register("name")}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Email"
                htmlFor="settings-email"
                error={profileForm.formState.errors.email?.message}
              >
                <Input
                  id="settings-email"
                  type="email"
                  invalid={Boolean(profileForm.formState.errors.email)}
                  {...profileForm.register("email")}
                />
              </Field>
              <Field
                label="Phone"
                htmlFor="settings-phone"
                error={profileForm.formState.errors.phone?.message}
              >
                <Input
                  id="settings-phone"
                  {...profileForm.register("phone")}
                />
              </Field>
            </div>
            <Field
              label="Address"
              htmlFor="settings-address"
              error={profileForm.formState.errors.address?.message}
            >
              <Input
                id="settings-address"
                {...profileForm.register("address")}
              />
            </Field>
            <Field
              label="Timezone"
              htmlFor="settings-timezone"
              error={profileForm.formState.errors.timezone?.message}
            >
              <Select id="settings-timezone" {...profileForm.register("timezone")}>
                {TIMEZONES.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Description"
              htmlFor="settings-description"
              error={profileForm.formState.errors.description?.message}
            >
              <Textarea
                id="settings-description"
                placeholder="What does your business do?"
                {...profileForm.register("description")}
              />
            </Field>
            <div className="flex justify-end">
              <Button
                type="submit"
                loading={profileMutation.isPending}
                icon={<Sparkles className="size-4" />}
              >
                Save profile
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Reception settings</CardTitle>
            <CardDescription>
              Defaults the AI uses when offering appointment slots.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={settingsForm.handleSubmit((values) =>
              settingsMutation.mutate(values),
            )}
            className="space-y-4"
            noValidate
          >
            <FormError
              message={
                settingsMutation.error
                  ? apiErrorMessage(settingsMutation.error)
                  : null
              }
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label="Slot length (min)"
                htmlFor="settings-duration"
                error={settingsForm.formState.errors.appointmentDuration?.message}
              >
                <Input
                  id="settings-duration"
                  type="number"
                  min={5}
                  max={480}
                  {...settingsForm.register("appointmentDuration", {
                    valueAsNumber: true,
                  })}
                />
              </Field>
              <Field
                label="Buffer (min)"
                htmlFor="settings-buffer"
                error={settingsForm.formState.errors.bufferMinutes?.message}
              >
                <Input
                  id="settings-buffer"
                  type="number"
                  min={0}
                  max={120}
                  {...settingsForm.register("bufferMinutes", {
                    valueAsNumber: true,
                  })}
                />
              </Field>
              <Field
                label="Book ahead (days)"
                htmlFor="settings-advance"
                error={settingsForm.formState.errors.maxAdvanceDays?.message}
              >
                <Input
                  id="settings-advance"
                  type="number"
                  min={1}
                  max={365}
                  {...settingsForm.register("maxAdvanceDays", {
                    valueAsNumber: true,
                  })}
                />
              </Field>
            </div>
            <Field
              label="Greeting message"
              htmlFor="settings-greeting"
              hint="Used when the AI answers a call."
              error={settingsForm.formState.errors.greetingMessage?.message}
            >
              <Textarea
                id="settings-greeting"
                placeholder="Thank you for calling…"
                {...settingsForm.register("greetingMessage")}
              />
            </Field>
            <Field
              label="After-hours message"
              htmlFor="settings-after-hours"
              error={settingsForm.formState.errors.afterHoursMessage?.message}
            >
              <Textarea
                id="settings-after-hours"
                placeholder="We are currently closed. Our hours are…"
                {...settingsForm.register("afterHoursMessage")}
              />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" loading={settingsMutation.isPending}>
                Save settings
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Business hours                                                             */
/* -------------------------------------------------------------------------- */

interface HourDraft {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function HoursSection({ business }: { business: Business }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const buildDraft = (): HourDraft[] =>
    DAY_ORDER.map((dayOfWeek) => {
      const existing = business.businessHours?.find(
        (hour) => hour.dayOfWeek === dayOfWeek,
      );
      return {
        dayOfWeek,
        openTime: existing?.openTime ?? "09:00",
        closeTime: existing?.closeTime ?? "18:00",
        isClosed: existing?.isClosed ?? (dayOfWeek === 0),
      };
    });

  const [draft, setDraft] = useState<HourDraft[]>(buildDraft);

  const mutation = useMutation({
    mutationFn: (hours: HourDraft[]) =>
      api.put("/business/me/hours", { hours }),
    onSuccess: () => {
      toast("Business hours updated", "success");
      void queryClient.invalidateQueries({ queryKey: ["business"] });
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  const update = (dayOfWeek: number, patch: Partial<HourDraft>) => {
    setDraft((current) =>
      current.map((hour) =>
        hour.dayOfWeek === dayOfWeek ? { ...hour, ...patch } : hour,
      ),
    );
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const invalid = draft.find(
      (hour) => !hour.isClosed && hour.openTime >= hour.closeTime,
    );
    if (invalid) {
      toast(
        `${DAY_NAMES[invalid.dayOfWeek]}: opening time must be before closing time`,
        "error",
      );
      return;
    }
    mutation.mutate(draft);
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Business hours</CardTitle>
          <CardDescription>
            Local opening hours in {business.timezone}. Closed days are skipped
            by availability.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-1">
          <FormError
            message={mutation.error ? apiErrorMessage(mutation.error) : null}
          />
          {draft.map((hour) => (
            <div
              key={hour.dayOfWeek}
              className="flex flex-col gap-2 rounded-lg px-2 py-2.5 odd:bg-slate-50/60 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex w-32 items-center gap-2">
                <span className="text-sm font-medium text-slate-700">
                  {DAY_NAMES[hour.dayOfWeek]}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="time"
                  value={hour.openTime}
                  disabled={hour.isClosed}
                  onChange={(event) =>
                    update(hour.dayOfWeek, { openTime: event.target.value })
                  }
                  className="w-32"
                  aria-label={`${DAY_NAMES[hour.dayOfWeek]} opening time`}
                />
                <span className="text-xs text-slate-400">to</span>
                <Input
                  type="time"
                  value={hour.closeTime}
                  disabled={hour.isClosed}
                  onChange={(event) =>
                    update(hour.dayOfWeek, { closeTime: event.target.value })
                  }
                  className="w-32"
                  aria-label={`${DAY_NAMES[hour.dayOfWeek]} closing time`}
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={!hour.isClosed}
                  onClick={() =>
                    update(hour.dayOfWeek, { isClosed: !hour.isClosed })
                  }
                  className={cn(
                    "relative inline-flex h-6 w-11 items-center rounded-full transition-colors",
                    hour.isClosed ? "bg-slate-200" : "bg-emerald-500",
                  )}
                >
                  <span
                    className={cn(
                      "inline-block size-4 transform rounded-full bg-white shadow transition-transform",
                      hour.isClosed ? "translate-x-1" : "translate-x-6",
                    )}
                  />
                </button>
                <span className="w-12 text-xs text-slate-500">
                  {hour.isClosed ? "Closed" : "Open"}
                </span>
              </div>
            </div>
          ))}
          <div className="flex justify-end pt-3">
            <Button type="submit" loading={mutation.isPending}>
              Save hours
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Services                                                                   */
/* -------------------------------------------------------------------------- */

const serviceSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  description: z.string().trim().max(1000).optional(),
  durationMinutes: z.number().int().min(5).max(480),
  priceInRupees: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || (!Number.isNaN(Number(value)) && Number(value) >= 0),
      "Enter a valid amount",
    ),
});

type ServiceValues = z.infer<typeof serviceSchema>;

function ServicesSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Service | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Service | null>(null);

  const servicesQuery = useQuery<Service[]>({
    queryKey: ["services"],
    queryFn: async () => (await api.get<Service[]>("/business/me/services")).data,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/business/me/services/${id}`),
    onSuccess: () => {
      toast("Service deleted", "success");
      void queryClient.invalidateQueries({ queryKey: ["services"] });
      setDeleting(null);
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Services</CardTitle>
          <CardDescription>
            Services the receptionist can book and quote.
          </CardDescription>
        </div>
        <Button
          size="sm"
          icon={<Plus className="size-3.5" />}
          onClick={() => setCreating(true)}
        >
          Add service
        </Button>
      </CardHeader>

      {servicesQuery.isLoading ? (
        <LoadingState />
      ) : servicesQuery.isError || !servicesQuery.data ? (
        <ErrorState
          message={apiErrorMessage(servicesQuery.error)}
          onRetry={() => void servicesQuery.refetch()}
        />
      ) : servicesQuery.data.length === 0 ? (
        <EmptyState
          title="No services yet"
          description="Add services so callers can book a specific appointment type."
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              Add service
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {servicesQuery.data.map((service) => (
            <li
              key={service.id}
              className="flex items-center justify-between gap-4 px-5 py-3.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {service.name}
                  </p>
                  {!service.isActive ? (
                    <Badge className="bg-slate-100 text-slate-500 ring-slate-200">
                      Inactive
                    </Badge>
                  ) : null}
                </div>
                <p className="truncate text-xs text-slate-400">
                  {service.durationMinutes} min ·{" "}
                  {formatPrice(service.priceInPaise)}
                  {service.description ? ` · ${service.description}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEditing(service)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label={`Edit ${service.name}`}
                >
                  <Pencil className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleting(service)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  aria-label={`Delete ${service.name}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {creating || editing ? (
        <ServiceModal
          service={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      ) : null}

      {deleting ? (
        <Modal
          open
          onClose={() => setDeleting(null)}
          title="Delete service"
          description="Appointments using this service keep their history."
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setDeleting(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleting.id)}
              >
                Delete
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            Delete <strong>{deleting.name}</strong>?
          </p>
        </Modal>
      ) : null}
    </Card>
  );
}

function ServiceModal({
  service,
  onClose,
}: {
  service: Service | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isEdit = Boolean(service);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ServiceValues>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      name: service?.name ?? "",
      description: service?.description ?? "",
      durationMinutes: service?.durationMinutes ?? 30,
      priceInRupees:
        service?.priceInPaise !== null && service?.priceInPaise !== undefined
          ? String(service.priceInPaise / 100)
          : "",
    },
  });

  const mutation = useMutation({
    mutationFn: (values: ServiceValues) => {
      const payload = {
        name: values.name,
        description: values.description?.trim() || null,
        durationMinutes: values.durationMinutes,
        priceInPaise: values.priceInRupees
          ? Math.round(Number(values.priceInRupees) * 100)
          : null,
      };
      return isEdit
        ? api.patch<Service>(`/business/me/services/${service!.id}`, payload)
        : api.post<Service>("/business/me/services", payload);
    },
    onSuccess: () => {
      toast(isEdit ? "Service updated" : "Service created", "success");
      void queryClient.invalidateQueries({ queryKey: ["services"] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? "Edit service" : "Add service"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="service-form"
            loading={mutation.isPending}
          >
            {isEdit ? "Save changes" : "Create service"}
          </Button>
        </>
      }
    >
      <form
        id="service-form"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
        className="space-y-4"
        noValidate
      >
        <FormError
          message={mutation.error ? apiErrorMessage(mutation.error) : null}
        />
        <Field label="Name" htmlFor="service-name" required error={errors.name?.message}>
          <Input
            id="service-name"
            placeholder="Consultation"
            invalid={Boolean(errors.name)}
            {...register("name")}
          />
        </Field>
        <Field
          label="Description"
          htmlFor="service-description"
          error={errors.description?.message}
        >
          <Textarea
            id="service-description"
            placeholder="What is included?"
            {...register("description")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Duration (minutes)"
            htmlFor="service-duration"
            required
            error={errors.durationMinutes?.message}
          >
            <Input
              id="service-duration"
              type="number"
              min={5}
              max={480}
              invalid={Boolean(errors.durationMinutes)}
              {...register("durationMinutes", { valueAsNumber: true })}
            />
          </Field>
          <Field
            label="Price (INR)"
            htmlFor="service-price"
            hint="Leave blank if the price varies."
            error={errors.priceInRupees?.message}
          >
            <Input
              id="service-price"
              type="number"
              min={0}
              step="0.01"
              placeholder="500"
              invalid={Boolean(errors.priceInRupees)}
              {...register("priceInRupees")}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* FAQs                                                                       */
/* -------------------------------------------------------------------------- */

const faqSchema = z.object({
  question: z.string().trim().min(4, "Question is too short").max(500),
  answer: z.string().trim().min(1, "Answer is required").max(4000),
  category: z.string().trim().max(100).optional(),
  sortOrder: z.number().int().min(0).optional(),
});

type FaqValues = z.infer<typeof faqSchema>;

function FaqsSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Faq | null>(null);
  const [deleting, setDeleting] = useState<Faq | null>(null);

  const faqsQuery = useQuery<Faq[]>({
    queryKey: ["faqs"],
    queryFn: async () => (await api.get<Faq[]>("/business/me/faqs")).data,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/business/me/faqs/${id}`),
    onSuccess: () => {
      toast("FAQ deleted", "success");
      void queryClient.invalidateQueries({ queryKey: ["faqs"] });
      setDeleting(null);
    },
    onError: (error) => toast(apiErrorMessage(error), "error"),
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>FAQs</CardTitle>
          <CardDescription>
            Answers the receptionist can give without escalating.
          </CardDescription>
        </div>
        <Button
          size="sm"
          icon={<Plus className="size-3.5" />}
          onClick={() => setCreating(true)}
        >
          Add FAQ
        </Button>
      </CardHeader>

      {faqsQuery.isLoading ? (
        <LoadingState />
      ) : faqsQuery.isError || !faqsQuery.data ? (
        <ErrorState
          message={apiErrorMessage(faqsQuery.error)}
          onRetry={() => void faqsQuery.refetch()}
        />
      ) : faqsQuery.data.length === 0 ? (
        <EmptyState
          title="No FAQs yet"
          description="Add common questions so the AI can answer them instantly."
          action={
            <Button size="sm" onClick={() => setCreating(true)}>
              Add FAQ
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {faqsQuery.data.map((faq) => (
            <li key={faq.id} className="flex items-start justify-between gap-4 px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {faq.question}
                  </p>
                  {!faq.isActive ? (
                    <Badge className="bg-slate-100 text-slate-500 ring-slate-200">
                      Inactive
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
                  {faq.answer}
                </p>
                {faq.category ? (
                  <p className="mt-1 text-[11px] text-slate-400">
                    Category: {faq.category}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEditing(faq)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Edit FAQ"
                >
                  <Pencil className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleting(faq)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  aria-label="Delete FAQ"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {creating || editing ? (
        <FaqModal
          faq={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      ) : null}

      {deleting ? (
        <Modal
          open
          onClose={() => setDeleting(null)}
          title="Delete FAQ"
          size="sm"
          footer={
            <>
              <Button variant="outline" onClick={() => setDeleting(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(deleting.id)}
              >
                Delete
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            Delete <strong>{deleting.question}</strong>?
          </p>
        </Modal>
      ) : null}
    </Card>
  );
}

function FaqModal({
  faq,
  onClose,
}: {
  faq: Faq | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const isEdit = Boolean(faq);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FaqValues>({
    resolver: zodResolver(faqSchema),
    defaultValues: {
      question: faq?.question ?? "",
      answer: faq?.answer ?? "",
      category: faq?.category ?? "",
      sortOrder: faq?.sortOrder ?? 0,
    },
  });

  const mutation = useMutation({
    mutationFn: (values: FaqValues) => {
      const payload = {
        question: values.question,
        answer: values.answer,
        category: values.category?.trim() || null,
        sortOrder: values.sortOrder ?? 0,
      };
      return isEdit
        ? api.patch<Faq>(`/business/me/faqs/${faq!.id}`, payload)
        : api.post<Faq>("/business/me/faqs", payload);
    },
    onSuccess: () => {
      toast(isEdit ? "FAQ updated" : "FAQ created", "success");
      void queryClient.invalidateQueries({ queryKey: ["faqs"] });
      onClose();
    },
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? "Edit FAQ" : "Add FAQ"}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="faq-form" loading={mutation.isPending}>
            {isEdit ? "Save changes" : "Create FAQ"}
          </Button>
        </>
      }
    >
      <form
        id="faq-form"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
        className="space-y-4"
        noValidate
      >
        <FormError
          message={mutation.error ? apiErrorMessage(mutation.error) : null}
        />
        <Field
          label="Question"
          htmlFor="faq-question"
          required
          error={errors.question?.message}
        >
          <Input
            id="faq-question"
            placeholder="Do you accept walk-ins?"
            invalid={Boolean(errors.question)}
            {...register("question")}
          />
        </Field>
        <Field
          label="Answer"
          htmlFor="faq-answer"
          required
          error={errors.answer?.message}
        >
          <Textarea
            id="faq-answer"
            className="min-h-32"
            placeholder="Yes, walk-ins are welcome between 10am and 4pm."
            invalid={Boolean(errors.answer)}
            {...register("answer")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Category"
            htmlFor="faq-category"
            error={errors.category?.message}
          >
            <Input
              id="faq-category"
              placeholder="General"
              {...register("category")}
            />
          </Field>
          <Field
            label="Sort order"
            htmlFor="faq-sort"
            hint="Lower numbers appear first."
            error={errors.sortOrder?.message}
          >
            <Input
              id="faq-sort"
              type="number"
              min={0}
              {...register("sortOrder", { valueAsNumber: true })}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
