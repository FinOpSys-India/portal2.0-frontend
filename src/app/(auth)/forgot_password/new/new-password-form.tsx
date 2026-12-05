"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2 } from "lucide-react";
import { useForm } from "react-hook-form";

import { AuthCard, PasswordField, SubmitButton } from "@/components/auth/fields";
import { AuthHeading, BackToLogin } from "@/components/auth/auth-shell";
import { FormAlert } from "@/components/auth/form-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Form } from "@/components/ui/form";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/http";
import { newPasswordSchema, type NewPasswordValues } from "@/lib/schemas";

/**
 * The last step of a password reset: spend the token, set the password.
 *
 * NO AUTOMATIC SIGN-IN AFTERWARD. `POST /auth/password-reset/confirm` answers
 * with a bare success and no tokens — it revokes the account's sessions rather
 * than opening one, which is the correct behavior when the reason for a reset
 * may be that somebody else had the old password. So this lands on the login
 * screen, and says why before it does.
 */
const RESET_FAILURES: Record<string, string> = {
  RESET_TOKEN_EXPIRED: "This password reset request expired. Start a new password reset.",
  RESET_TOKEN_NOT_ACTIVE:
    "This password reset request is no longer active. Start a new reset if needed.",
  ACCOUNT_INACTIVE: "Your account is inactive. Contact your portal administrator for help.",
};

export function NewPasswordForm({ resetToken }: { resetToken: string }) {
  const router = useRouter();
  const [failure, setFailure] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  const form = useForm<NewPasswordValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirm: "" },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  async function onSubmit(values: NewPasswordValues) {
    setFailure(null);
    try {
      await api.confirmPasswordReset(resetToken, values.password);
      setDone(true);
      // Long enough to read the confirmation, short enough not to strand
      // anyone on a screen with nothing left to do.
      setTimeout(() => router.replace("/login"), 4000);
    } catch (err) {
      if (err instanceof ApiError && err.code === "PASSWORD_UNCHANGED") {
        form.setError(
          "password",
          { message: "Choose a password that’s different from your current password." },
          { shouldFocus: true },
        );
        return;
      }
      if (err instanceof ApiError && err.code && Object.hasOwn(RESET_FAILURES, err.code)) {
        setFailure(RESET_FAILURES[err.code]);
        return;
      }
      console.error(err);
      setFailure("We couldn’t set your password. Start a new password reset.");
    }
  }

  return (
    <AuthCard>
      <div className="space-y-4">
        <BackToLogin />

        <AuthHeading title="Set a new password">
          Choose a password you haven’t used for this account.
        </AuthHeading>
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="space-y-4"
        >
          <PasswordField
            control={form.control}
            name="password"
            label="New password"
            required
            autoFocus
            autoComplete="new-password"
            placeholder="At least 8 characters"
          />

          <PasswordField
            control={form.control}
            name="confirm"
            label="Confirm password"
            required
            autoComplete="new-password"
            placeholder="Re-enter your password"
          />

          {done ? (
            <Alert className="items-start">
              <CheckCircle2 className="size-4 text-success" aria-hidden />
              <AlertDescription>
                Password changed. You’ll be signed out on all devices. Sign in
                again with your new password.
              </AlertDescription>
            </Alert>
          ) : null}

          <FormAlert>{failure}</FormAlert>

          <SubmitButton pending={form.formState.isSubmitting || done}>
            Set password
          </SubmitButton>
        </form>
      </Form>
    </AuthCard>
  );
}
