"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { apiErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Field, FormError, Input, Select } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/password-input";

const registerSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, "Business name must be at least 2 characters")
    .max(120),
  ownerName: z
    .string()
    .trim()
    .min(2, "Your name must be at least 2 characters")
    .max(120),
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
  password: z
    .string()
    .min(8, "Use at least 8 characters")
    .max(128, "Password is too long"),
  timezone: z.string().min(1),
});

type RegisterValues = z.infer<typeof registerSchema>;

const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
] as const;

export default function RegisterPage() {
  const { register: registerUser } = useAuth();
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      businessName: "",
      ownerName: "",
      email: "",
      password: "",
      timezone: "Asia/Kolkata",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await registerUser(values);
      router.replace("/dashboard");
    } catch (error) {
      setServerError(apiErrorMessage(error));
    }
  });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Create your workspace
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Set up your business and sign in as the administrator.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormError message={serverError} />

        <Field
          label="Business name"
          htmlFor="businessName"
          required
          error={errors.businessName?.message}
        >
          <Input
            id="businessName"
            placeholder="Bright Smile Dental"
            invalid={Boolean(errors.businessName)}
            {...register("businessName")}
          />
        </Field>

        <Field
          label="Your name"
          htmlFor="ownerName"
          required
          error={errors.ownerName?.message}
        >
          <Input
            id="ownerName"
            autoComplete="name"
            placeholder="Dr. Asha Mehta"
            invalid={Boolean(errors.ownerName)}
            {...register("ownerName")}
          />
        </Field>

        <Field
          label="Email"
          htmlFor="email"
          required
          error={errors.email?.message}
        >
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="owner@business.com"
            invalid={Boolean(errors.email)}
            {...register("email")}
          />
        </Field>

        <Field
          label="Password"
          htmlFor="password"
          required
          error={errors.password?.message}
          hint="At least 8 characters."
        >
          <PasswordInput
            id="password"
            autoComplete="new-password"
            placeholder="Create a password"
            invalid={Boolean(errors.password)}
            {...register("password")}
          />
        </Field>

        <Field
          label="Timezone"
          htmlFor="timezone"
          error={errors.timezone?.message}
          hint="Appointments are displayed and scheduled in this timezone."
        >
          <Select id="timezone" {...register("timezone")}>
            {TIMEZONES.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </Select>
        </Field>

        <Button
          type="submit"
          className="w-full"
          size="lg"
          loading={isSubmitting}
          icon={<ArrowRight className="size-4" />}
        >
          Create workspace
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-indigo-600 hover:text-indigo-500"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
