"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Upload, UploadCloud } from "lucide-react";

import { StaticField, SubmitButton } from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http";
import { cn } from "@/lib/utils";
import {
  ACCEPTED_UPLOAD_EXTENSIONS as ACCEPT,
  fileKind,
  formatFileSize,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
} from "@/lib/manager";

export type UploadMeta = { companyId: string; project: string | null };

const unsupported = (name: string) => `${fileKind(name)} files aren’t supported.`;
const tooLarge = (size: number) =>
  `This file is ${formatFileSize(size)}. The limit is ${MAX_UPLOAD_LABEL}.`;

/**
 * Catalog 16.1's failures. `staff` is the manager's and specialist's dialog,
 * which has a company picker; the client's has none.
 */
function uploadFailure(
  err: unknown,
  file: File,
  project: string | null,
  staff: boolean,
): string {
  if (err instanceof ApiError) {
    if (err.code === "UNSUPPORTED_MEDIA_TYPE") return unsupported(file.name);
    if (err.code === "FILE_TOO_LARGE") return tooLarge(file.size);
    if (err.code === "NO_PROJECTS") {
      return "Create a project before uploading files for this company.";
    }
    if (err.code === "PROJECT_NOT_FOUND" && project) {
      return staff
        ? `No project named “${project}” was found for this company.`
        : `We couldn’t find the project “${project}.”`;
    }
  }
  console.error(err);
  return `We couldn’t upload ${file.name}. Try again.`;
}

/**
 * Upload dialog, shared by the three portals that have a file list.
 *
 * Each portal posts to its own endpoint with its own scope, so the call comes
 * in as a prop; everything above it — the drop area, the limits, the pending
 * state — is the same dialog three times over otherwise.
 */
export function UploadFile({
  companies,
  projects,
  projectRequired = false,
  fixed = false,
  upload,
}: {
  /** Company picker. Omit where the portal is already scoped to one. */
  companies?: { id: string; name: string }[];
  /** Project names, which is what a document carries. */
  projects: { name: string; companyId?: string }[];
  /** Where a file cannot exist unattached — the customer's own file list. */
  projectRequired?: boolean;
  /**
   * Opened from INSIDE a project, where the company and project are context
   * rather than questions.
   *
   * Not inferred from `projects.length === 1`: a documents page listing a
   * company that happens to have one project is still free to leave a file
   * unattached, and locking it there would take away a choice that exists.
   * Only the caller knows which it is.
   */
  fixed?: boolean;
  upload: (file: File, meta: UploadMeta) => Promise<unknown>;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [companyId, setCompanyId] = React.useState(
    companies?.length === 1 ? companies[0].id : "",
  );
  // Seeded, not left blank: the dialog opened from a project page, so leaving
  // this empty filed the upload against no project at all while the form read
  // as though a choice had been offered and declined.
  const [project, setProject] = React.useState(
    fixed ? (projects[0]?.name ?? "") : "",
  );
  const [failure, setFailure] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  function reset() {
    setFile(null);
    setCompanyId(companies?.length === 1 ? companies[0].id : "");
    setProject(fixed ? (projects[0]?.name ?? "") : "");
    setFailure(null);
  }

  // A project belongs to one company, so switching company invalidates the
  // pick rather than silently filing the upload under the wrong project.
  const forCompany = companies
    ? projects.filter((p) => p.companyId === companyId)
    : projects;

  function choose(next: File | null) {
    setFailure(null);
    if (!next) return setFile(null);

    if (!ACCEPT.includes(fileKind(next.name).toLowerCase())) {
      setFailure(unsupported(next.name));
      return setFile(null);
    }
    if (next.size > MAX_UPLOAD_BYTES) {
      setFailure(tooLarge(next.size));
      return setFile(null);
    }
    setFile(next);
  }

  const incomplete =
    !file || (!!companies && !companyId) || (projectRequired && !project);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file || incomplete || pending) return;

    setPending(true);
    setFailure(null);
    try {
      await upload(file, { companyId, project: project || null });
      setOpen(false);
      reset();
      toast.success(`${file.name} was uploaded.`);
      // The new row lives on the server; re-fetch rather than guess at it.
      router.refresh();
    } catch (err) {
      setFailure(uploadFailure(err, file, project || null, !!companies));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button
          disabled={
            companies
              ? companies.length === 0
              : projectRequired && projects.length === 0
          }
        >
          <Upload className="size-4" aria-hidden />
          Upload file
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload a file</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {/*
            An explicit button, not a <label> wrapping a hidden input.
            The label form relies on the browser forwarding a click to an input
            it is nested around, which is exactly the behavior that was not
            happening inside the dialog — so the picker is opened by hand
            instead. `role`/`tabIndex`/`onKeyDown` put back what dropping the
            <label> would otherwise cost: reachable by Tab, operable by Enter
            and Space.
          */}
          <div
            role="button"
            tabIndex={0}
            aria-label="Choose a file to upload"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                inputRef.current?.click();
              }
            }}
            // Both handlers must preventDefault or the browser NAVIGATES to the
            // dropped file — the default that made "drag and drop" look broken
            // rather than absent. There were no drop handlers here at all.
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              choose(event.dataTransfer.files?.[0] ?? null);
            }}
            className={cn(
              "grid cursor-pointer place-items-center gap-2 rounded-xl border border-dashed bg-muted/30 px-6 py-8 text-center transition-colors duration-150 hover:border-primary/70 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30",
              dragging ? "border-primary bg-primary/5" : "border-primary/40",
            )}
          >
            <UploadCloud className="size-8 text-muted-foreground" aria-hidden />
            {file ? (
              <span className="max-w-full text-sm font-medium wrap-anywhere">
                {file.name}
                <span className="ml-2 text-muted-foreground tabular-nums">
                  {formatFileSize(file.size)}
                </span>
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">
                Drag a file here or browse for a file.
              </span>
            )}
            {/* The limits belong next to the control they constrain, not in a
                subheading two elements above it. */}
            <span className="text-xs text-muted-foreground">
              PDF, Word, Excel, CSV, text, or image files up to {MAX_UPLOAD_LABEL}.
            </span>
            <input
              ref={inputRef}
              type="file"
              tabIndex={-1}
              className="sr-only"
              accept={ACCEPT.map((ext) => `.${ext}`).join(",")}
              onChange={(event) => {
                choose(event.target.files?.[0] ?? null);
                // Cleared so picking the SAME file again still fires `change`.
                // Without it a file rejected for size or type could not be
                // re-selected — the value had not changed, so no event fired
                // and the dialog simply stopped responding.
                event.target.value = "";
              }}
            />
          </div>

          {companies && fixed ? (
            <StaticField label="Company" value={companies[0]?.name ?? ""} />
          ) : companies ? (
            <Field label="Company" required>
              <Select
                value={companyId}
                onValueChange={(id) => {
                  setCompanyId(id);
                  setProject("");
                }}
              >
                <SelectTrigger
                  aria-label="Company"
                  className="h-11 w-full rounded-lg bg-card"
                >
                  <SelectValue placeholder="Select a company" />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((company) => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}

          {/* Optional in the staff portals, unlike the design's required Select
              Project: a file can arrive before there is a project to attach it
              to, which is a case the data model already carries. Opened from a
              project, though, there is nothing to ask — same as Add Task. */}
          {fixed ? (
            <StaticField label="Project" value={project} />
          ) : (
            <Field label="Project" required={projectRequired}>
              <Select
                value={project}
                onValueChange={setProject}
                disabled={forCompany.length === 0}
              >
                <SelectTrigger
                  aria-label="Project"
                  className="h-11 w-full rounded-lg bg-card"
                >
                  <SelectValue
                    placeholder={
                      companies && !companyId
                        ? "Select a company first"
                        : forCompany.length === 0
                          ? "No projects yet"
                          : projectRequired
                            ? "Select a project"
                            : "No project selected"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {forCompany.map((p) => (
                    <SelectItem key={p.name} value={p.name}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <FormAlert>{failure}</FormAlert>

          <SubmitButton pending={pending} disabled={incomplete}>
            Upload
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-2">
      <span className="text-sm leading-none font-medium">
        {label}
        {required ? (
          <span aria-hidden className="ml-0.5 text-destructive">
            *
          </span>
        ) : null}
      </span>
      {children}
    </div>
  );
}
