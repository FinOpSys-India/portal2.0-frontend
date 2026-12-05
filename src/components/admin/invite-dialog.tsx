"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Mail, Plus, User } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { SelectField, SubmitButton, TextField } from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { toast } from "@/components/ui/toast";
import type { InviteInput, InviteResult } from "@/lib/admin";
import { ApiError } from "@/lib/http";
import { NAME_MAX, personName } from "@/lib/schemas";

const baseSchema = z.object({
  email: z
    .string()
    .min(1, "Enter an email address.")
    .email("Enter a valid email address."),
  firstName: personName("Enter a first name."),
  lastName: personName("Enter a last name."),
  role: z.string().optional(),
});

type Values = z.infer<typeof baseSchema>;

/**
 * The message catalog's wording for the refusals `POST /invitations` can name
 * (invitationService.js); anything else gets the fallback rather than the
 * server's own text, which is written for logs.
 */
function inviteFailure(err: unknown, email: string): string {
  if (err instanceof ApiError) {
    if (err.code === "USER_ALREADY_EXISTS") return `An account already exists for ${email}.`;
    if (err.code === "INVITATION_ALREADY_SENT") {
      return `An invitation has already been sent to ${email}.`;
    }
    if (err.code === "INTERNAL_EMAIL_REQUIRED") {
      return "Enter a FinOpSys email address ending in @finopsys.ai.";
    }
  }
  console.error(err);
  return "We couldn’t send the invitation. Try again.";
}

/**
 * Invite dialog, shared by customers, specialists and accounting managers.
 *
 * All three are the same form in 1.0 — email, first name, last name — with
 * the specialist one adding a role. One component rather than three that
 * drift apart.
 */
export function InviteDialog({
  trigger,
  title,
  staff,
  roles,
  onInvite,
}: {
  trigger: string;
  title: string;
  /**
   * The person being invited works at FinOpSys — a specialist or an accounting
   * manager — rather than at a customer company. One flag rather than a label
   * and a placeholder passed separately: the two always say the same thing,
   * and split in two they drifted, which is how the specialist dialog came to
   * hint `name@company.com` at someone who needs a `@finopsys.ai` address.
   */
  staff?: boolean;
  /** Adds a required role select. Specialists only. */
  roles?: readonly string[];
  onInvite: (input: InviteInput) => Promise<InviteResult>;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);

  const schema = React.useMemo(
    () =>
      roles
        ? baseSchema.extend({ role: z.string().min(1, "Select a role.") })
        : baseSchema,
    [roles],
  );

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", firstName: "", lastName: "", role: "" },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  async function onSubmit(values: Values) {
    setFailure(null);
    try {
      const { emailSent } = await onInvite(values);

      // Created but not delivered. The backend answers 201 either way and
      // leaves the row PENDING, so closing on a success message would tell the
      // admin someone was invited when nobody was written to.
      if (!emailSent) {
        setFailure(
          `We saved the invitation for ${values.email} but couldn’t send the email. They’ll need the invitation link to create an account.`,
        );
        router.refresh();
        return;
      }

      setOpen(false);
      form.reset();
      toast.success(`Invitation sent to ${values.email}.`);
      // The new row lives on the server; re-fetch rather than guess at it.
      router.refresh();
    } catch (err) {
      setFailure(inviteFailure(err, values.email));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          form.reset();
          setFailure(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="size-4" aria-hidden />
          {trigger}
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            noValidate
            className="space-y-4"
          >
            <TextField
              control={form.control}
              name="email"
              label={staff ? "FinOpSys email address" : "Email address"}
              icon={Mail}
              required
              type="email"
              inputMode="email"
              autoFocus
              placeholder={staff ? "name@finopsys.ai" : "name@company.com"}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                control={form.control}
                name="firstName"
                maxLength={NAME_MAX}
                label="First name"
                icon={User}
                required
                placeholder="First name"
              />
              <TextField
                control={form.control}
                name="lastName"
                maxLength={NAME_MAX}
                label="Last name"
                icon={User}
                required
                placeholder="Last name"
              />
            </div>

            {roles ? (
              <SelectField
                control={form.control}
                name="role"
                label="Role"
                required
                placeholder="Select a role"
                options={roles}
              />
            ) : null}

            <FormAlert>{failure}</FormAlert>

            <SubmitButton pending={form.formState.isSubmitting}>
              Send invitation
            </SubmitButton>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
