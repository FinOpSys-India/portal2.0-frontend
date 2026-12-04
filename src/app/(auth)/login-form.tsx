"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Lock, Mail } from "lucide-react";
import { useForm } from "react-hook-form";

import {
  AuthCard,
  PasswordField,
  SubmitButton,
  TextField,
} from "@/components/auth/fields";
import { AuthHeading, AuthLink } from "@/components/auth/auth-shell";
import { FormAlert } from "@/components/auth/form-alert";
import { Form } from "@/components/ui/form";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/http";
import { loginSchema, type LoginValues } from "@/lib/schemas";

/**
 * Step-one failures, by the backend's code.
 *
 * ONE LINE FOR EVERY BAD CREDENTIAL. The backend tells a real account how many
 * tries it has left (`details.attemptsRemaining`) and answers 423
 * ACCOUNT_LOCKED once they are spent, while an unknown address only ever gets a
 * bare INVALID_CREDENTIALS (authService.login). Showing either of the first two
 * would tell anyone typing addresses which ones are registered, so all three
 * read the same. The catalog's remaining-attempts and lockout lines wait on the
 * backend answering an unknown address the same way.
 */
export function loginFailure(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "INVALID_CREDENTIALS" || err.code === "ACCOUNT_LOCKED") {
      return "The email address or password is incorrect.";
    }
    if (err.code === "OTP_DELIVERY_UNAVAILABLE") {
      return "We couldn’t complete sign-in right now. Try again later.";
    }
  }
  console.error(err);
  return "We couldn’t sign you in. Try again.";
}

export function LoginForm() {
  const router = useRouter();
  const [failure, setFailure] = React.useState<string | null>(null);

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
    // Validate on submit, then keep correcting as they type — nagging before
    // the first attempt is the classic form annoyance.
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  async function onSubmit(values: LoginValues) {
    setFailure(null);
    try {
      const challenge = await api.login(values.email.trim(), values.password);
      // The challenge id is what step two spends; the masked address is carried
      // alongside it only so the screen can show who the code went to.
      // Replace, not push: step one is spent — the challenge it opened is
      // what step two holds — and leaving it in history is what put the login
      // form one Back press behind the portal.
      router.replace(
        `/otp_page_login?challenge=${encodeURIComponent(challenge.challengeId)}` +
          `&email=${encodeURIComponent(challenge.maskedEmail)}`,
      );
    } catch (err) {
      setFailure(loginFailure(err));
    }
  }

  return (
    <AuthCard>
      <AuthHeading title="Sign in">
        Sign in to access your FinOpSys account
      </AuthHeading>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <TextField
            control={form.control}
            name="email"
            label="Email address"
            icon={Mail}
            required
            type="email"
            inputMode="email"
            autoComplete="email"
            autoFocus
            placeholder="Enter your email address"
          />

          <PasswordField
            control={form.control}
            name="password"
            label="Password"
            icon={Lock}
            required
            autoComplete="current-password"
            placeholder="Enter your password"
          />

          <div className="flex justify-end">
            <AuthLink href="/forgot_password" className="text-sm">
              Forgot password?
            </AuthLink>
          </div>

          <FormAlert>{failure}</FormAlert>

          <SubmitButton pending={form.formState.isSubmitting}>
            Sign in
          </SubmitButton>
        </form>
      </Form>
    </AuthCard>
  );
}
