"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Briefcase, Globe, Mail, Phone, User } from "lucide-react";
import { useForm } from "react-hook-form";

import { AuthHeading, BackToLogin } from "@/components/auth/auth-shell";
import {
  AuthCard,
  PhoneField,
  SelectField,
  StaticField,
  SubmitButton,
  TextField,
} from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { Form } from "@/components/ui/form";
import { api, type User as Me } from "@/lib/api";
import { withDialCode } from "@/lib/phone";
import { COUNTRIES } from "@/lib/countries";
import { ApiError } from "@/lib/http";
import { userInfoSchema, type UserInfoValues } from "@/lib/schemas";

/**
 * Where the phone's country is remembered between visits to this step.
 *
 * `PUT /onboarding/profile` stores the number and nothing about which country
 * it belongs to, so on the way back in there is no way to derive it — and
 * defaulting to the US would meet a saved German number with "Too many digits".
 * Session storage is the right size for that: it is a property of this sitting,
 * not of the account, and it costs the backend nothing.
 *
 * ponytail: if the country ever has to survive a new tab, it needs a column.
 */
const PHONE_COUNTRY_KEY = "onboarding.phoneCountry";

export function UserInfoForm({ email, me }: { email: string; me: Me }) {
  const router = useRouter();
  const [failure, setFailure] = React.useState<string | null>(null);

  const form = useForm<UserInfoValues>({
    resolver: zodResolver(userInfoSchema),
    // Whatever the profile already holds — this step is reachable backward
    // from the company step, and a "go back and fix it" that arrived blank
    // would lose the two answers it exists to let you correct.
    defaultValues: {
      phone: me.phone ?? "",
      // Unset, so the field asks. The schema requires it, and the phone rule
      // stays loose until it is answered.
      phoneCountry: "",
      jobTitle: me.jobTitle ?? "",
    },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  // After mount, never during render: reading storage while rendering gives the
  // server and the client two different trees.
  React.useEffect(() => {
    const saved = sessionStorage.getItem(PHONE_COUNTRY_KEY);
    if (saved) form.setValue("phoneCountry", saved);
  }, [form]);

  async function onSubmit(values: UserInfoValues) {
    setFailure(null);
    try {
      sessionStorage.setItem(PHONE_COUNTRY_KEY, values.phoneCountry);
      // The name is echoed back unchanged: `PUT /onboarding/profile` requires
      // all four fields and rejects unknown ones, so it is a full replacement
      // rather than a patch.
      await api.saveUserInfo({
        firstName: me.firstName,
        lastName: me.lastName,
        // With its dialing code. `phoneCountry` is on this form for exactly
        // this — it is not sent as a field of its own.
        phone: withDialCode(values.phone, values.phoneCountry),
        jobTitle: values.jobTitle,
      });
      router.push(
        `/on_boarding_form_part_1?email=${encodeURIComponent(email)}`,
      );
    } catch (err) {
      // The phone is the one entered field the server can still refuse
      // (`common.phone`: 7 to 15 digits), and it names it. That lands on the
      // field; anything else is logged and read as the fallback.
      if (
        err instanceof ApiError &&
        err.code === "VALIDATION_ERROR" &&
        err.fields?.phone
      ) {
        form.setError("phone", { message: "Enter a valid phone number." });
        form.setFocus("phone");
        return;
      }
      console.error(err);
      setFailure("We couldn’t save your details. Try again.");
    }
  }

  return (
    <AuthCard>
      {/* The first step, so there is no step to go back to — this is the way
          out of the flow, which the company step used to carry. */}
      <div className="mb-6">
        <BackToLogin />
      </div>

      <AuthHeading title="Your details">
        Review the details from your invitation and fill in the remaining
        fields.
      </AuthHeading>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="space-y-4"
        >
          {/* Everything the invite already knows. Read-only, as in 1.0. */}
          <div className="grid gap-4 sm:grid-cols-2">
            <StaticField label="First name" value={me.firstName} icon={User} />
            <StaticField label="Last name" value={me.lastName} />
          </div>

          <StaticField label="Email address" value={me.email} icon={Mail} />

          {/*
            The country 1.0 asks for here, kept for the phone alone: it picks
            the dialing code and the number of digits the field will accept.
            `PUT /onboarding/profile` takes firstName, lastName, phone and
            jobTitle and rejects anything else, so it is never sent — the
            address country is collected on the company form one screen later.
          */}
          <SelectField
            control={form.control}
            name="phoneCountry"
            label="Country"
            icon={Globe}
            required
            placeholder="Select your country"
            options={COUNTRIES}
          />

          <PhoneField
            control={form.control}
            name="phone"
            countryName="phoneCountry"
            label="Phone number"
            icon={Phone}
            required
            autoFocus
            placeholder="Enter your phone number"
          />

          {/*
            Job title, not a second country. 1.0 locks the title (always
            "Company Owner"); the backend's profile endpoint wants it and has
            nowhere to put an address, so this is the field that replaces it.
          */}
          <TextField
            control={form.control}
            name="jobTitle"
            label="Job title"
            icon={Briefcase}
            required
            autoComplete="organization-title"
            placeholder="e.g. Company Owner"
          />

          <FormAlert>{failure}</FormAlert>

          <div className="pt-2">
            <SubmitButton pending={form.formState.isSubmitting}>
              Continue
            </SubmitButton>
          </div>
        </form>
      </Form>
    </AuthCard>
  );
}
