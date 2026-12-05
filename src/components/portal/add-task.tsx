"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import {
  DateField,
  SelectField,
  StaticField,
  SubmitButton,
  TextField,
  TextareaField,
} from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { tomorrow, usDate } from "@/lib/dates";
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
import { ApiError } from "@/lib/http";
import { managerApi, NAME_TAKEN } from "@/lib/manager";
import { newTaskSchema, type NewTaskValues } from "@/lib/schemas";
import { specialistApi } from "@/lib/specialist";

/**
 * How a project is named in this dialog: its name, and the day it is due.
 *
 * A task is due before the project it belongs to, so the deadline is the one
 * other fact the person filling this in needs — and it has to read the same
 * whether the field is a chooser over several projects or static text over the
 * one the page is already on. It did not: the chooser said "shubh 2, due
 * 10/30/2026" and the project page's own dialog said "shubh 2".
 *
 * A project with no deadline set keeps the bare name.
 */
const projectLabel = (p: { name: string; deadline: string }) =>
  p.deadline ? `${p.name}, due ${p.deadline}` : p.name;

/**
 * Which portal is adding. Named rather than passed as a function: the callers
 * are Server Components, and a function cannot cross that boundary.
 */
const ADD = {
  manager: managerApi.addTask,
  specialist: specialistApi.addTask,
};

/**
 * Add Task — 1.0's four fields: name, description, deadline, and the
 * project.
 *
 * One project in the list means the caller is a project page, where 1.0 shows
 * a select holding a single option; it renders as static text instead. More
 * than one and the field is a real choice — the specialist's page lists every
 * project they are on.
 *
 * No assignee, matching 1.0. That means a task cannot be routed to anyone from
 * here; the portal's only assignment surface is company-level, on the
 * Companies row. Recorded in docs/am-portal.md rather than quietly fixed.
 */
export function AddTask({
  projects,
  from,
}: {
  projects: { id: string; name: string; deadline: string }[];
  from: keyof typeof ADD;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);

  const only = projects.length === 1 ? projects[0] : null;

  const form = useForm<NewTaskValues>({
    resolver: zodResolver(newTaskSchema),
    defaultValues: {
      name: "",
      description: "",
      deadline: "",
      projectId: only?.id ?? "",
    },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  async function onSubmit({ projectId, ...task }: NewTaskValues) {
    setFailure(null);
    try {
      await ADD[from](projectId, task);
      setOpen(false);
      form.reset();
      toast.success(`Task “${task.name.trim()}” was added.`);
      // The new row lives on the server; re-fetch rather than guess at it.
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === NAME_TAKEN) {
        form.setError(
          "name",
          {
            message: `This company already has a task named “${task.name.trim()}.” Enter a different name.`,
          },
          { shouldFocus: true },
        );
      } else if (err instanceof ApiError && err.code === "TASK_DEADLINE_AFTER_PROJECT") {
        const bound = err.details?.projectDeadlineDate;
        form.setError(
          "deadline",
          {
            message:
              typeof bound === "string"
                ? `Choose a date on or before ${usDate(bound)}.`
                : "Choose a date on or before the project’s due date.",
          },
          { shouldFocus: true },
        );
      } else {
        console.error(err);
        setFailure("We couldn’t add the task. Try again.");
      }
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
        <Button size="sm">Add task</Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a task</DialogTitle>
        </DialogHeader>

        {projects.length === 0 ? (
          // A task hangs off a project, so with none there is nothing to file
          // against. Said here rather than by disabling the trigger: a dead
          // button is the same dead end without the reason.
          <p className="text-sm text-muted-foreground">
            Create a project for this company before adding a task.
          </p>
        ) : (
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              noValidate
              className="space-y-4"
            >
              <TextField
                control={form.control}
                name="name"
                label="Task name"
                required
                autoFocus
                placeholder="Task name"
              />

              <TextareaField
                control={form.control}
                name="description"
                label="Description"
                required
                rows={3}
                placeholder="Describe the task"
              />

              <DateField
                control={form.control}
                name="deadline"
                label="Due date"
                required
                // The same floor the project forms use: 1.0 blocks today as
                // well as the past, so the first selectable day is tomorrow.
                // A task deadline that expires the evening it is set is a
                // data-entry mistake more often than an intention.
                min={tomorrow()}
              />

              {only ? (
                <StaticField label="Project" value={projectLabel(only)} />
              ) : (
                <SelectField
                  control={form.control}
                  name="projectId"
                  label="Project"
                  required
                  placeholder="Select a project"
                  options={projects.map((p) => ({
                    value: p.id,
                    label: projectLabel(p),
                  }))}
                />
              )}

              <FormAlert>{failure}</FormAlert>

              <SubmitButton pending={form.formState.isSubmitting}>
                Add task
              </SubmitButton>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
