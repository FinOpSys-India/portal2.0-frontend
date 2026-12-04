"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Mail } from "lucide-react";
import { useForm } from "react-hook-form";

import { AuthCard, SubmitButton, TextField } from "@/components/auth/fields";
import { AuthHeading, BackToLogin } from "@/components/auth/auth-shell";
import { FormAlert } from "@/components/auth/form-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Form } from "@/components/ui/form";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/http";
import {
  forgotPasswordSchema,
  type ForgotPasswordValues,
} from "@/lib/schemas";

export function ForgotPasswordForm() {
  const router = useRouter();
  const [failure, setFailure] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState(false);

  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  async function onSubmit(values: ForgotPasswordValues) {
    setFailure(null);
    let challengeId: string;
    try {
      /*
       * The `challengeId` is what makes the rest of the flow possible, and it
       * was being thrown away: this screen said "an email is on its way" and
       * went no further, so the code that arrived had nowhere to be typed.
       *
       * The address is deliberately NOT carried onward: no masked address
       * comes back to show with it.
       */
      ({ challengeId } = await api.requestPasswordReset(values.email.trim()));
    } catch (err) {
      if (err instanceof ApiError && err.code === "EMAIL_NOT_REGISTERED") {
        /*
         * An unknown address gets exactly what a known one gets: the same line
         * and the same code screen, on an id that verifies against nothing —
         * the decoy the backend already hands INVITED and HIBERNATED accounts.
         * Saying "not registered" here would tell anyone who types an address
         * whether that person has an account.
         */
        challengeId = crypto.randomUUID();
      } else {
        console.error(err);
        setFailure("We couldn’t process your request. Try again.");
        return;
      }
    }
    setSent(true);
    router.replace(
      `/forgot_password/verify?challenge=${encodeURIComponent(challengeId)}`,
    );
  }

  return (
    <AuthCard>
      <div className="space-y-4">
        <BackToLogin />

        {/* A CODE, not a link. `sendPasswordResetOtpEmail` takes an `otp` and
            builds no URL — promising a link sends people hunting for one that
            was never in the message. */}
        <AuthHeading title="Forgot your password?">
          Enter your email address to request a password reset code.
        </AuthHeading>
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="space-y-4"
        >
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

          {/* The same line whether or not the address has an account. */}
          {sent ? (
            <Alert className="items-start">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              <AlertDescription>
                If an account is associated with that email address, we’ll
                send a password reset code.
              </AlertDescription>
            </Alert>
          ) : null}

          <FormAlert>{failure}</FormAlert>

          <SubmitButton pending={form.formState.isSubmitting || sent}>
            Send verification code
          </SubmitButton>
        </form>
      </Form>
    </AuthCard>
  );
}
