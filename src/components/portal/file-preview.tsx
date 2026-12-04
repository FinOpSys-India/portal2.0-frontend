"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Download, Eye, Trash2 } from "lucide-react";

import {
  DocumentsDialog,
  documentsToast,
  type DocumentsAction,
} from "@/components/portal/delete-documents";
import { Hint } from "@/components/portal/hint";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { fileKind, formatFileSize } from "@/lib/manager";
import { documentPath, unarchiveDocument } from "@/lib/portal";
import { cn } from "@/lib/utils";

/**
 * What a browser can render, and the type the bytes are handed back as.
 *
 * THE TYPE IS OURS, NOT THE SERVER'S, and that is the security of this file.
 * A blob URL inherits this origin, so a .pdf that is really HTML would run
 * against it if the response's own Content-Type decided the viewer. Typed from
 * the extension instead, such a file reaches the PDF viewer and fails there,
 * which is the whole of the damage.
 *
 * Everything else the server accepts — doc, docx, xls, xlsx — has no viewer
 * without a converter, so those offer the download instead of a broken frame.
 */
const VIEWERS: Record<string, { as: "pdf" | "image" | "text"; type: string }> = {
  pdf: { as: "pdf", type: "application/pdf" },
  png: { as: "image", type: "image/png" },
  jpg: { as: "image", type: "image/jpeg" },
  jpeg: { as: "image", type: "image/jpeg" },
  webp: { as: "image", type: "image/webp" },
  heic: { as: "image", type: "image/heic" },
  txt: { as: "text", type: "text/plain" },
  csv: { as: "text", type: "text/plain" },
};

/**
 * Extension chip. Color is by family, not by extension: a reader scanning the
 * column wants "document / image / video", and seven unrelated hues would be
 * noise dressed as information.
 */
const FAMILY: Record<string, string> = {
  pdf: "bg-[#fee2e2] text-[#b91c1c]",
  doc: "bg-[#dbeafe] text-[#1d4ed8]",
  docx: "bg-[#dbeafe] text-[#1d4ed8]",
  xls: "bg-[#dcfce7] text-[#15803d]",
  xlsx: "bg-[#dcfce7] text-[#15803d]",
  csv: "bg-[#dcfce7] text-[#15803d]",
  png: "bg-[#ede9fe] text-[#6d28d9]",
  jpg: "bg-[#ede9fe] text-[#6d28d9]",
  jpeg: "bg-[#ede9fe] text-[#6d28d9]",
};

export function FileChip({ name }: { name: string }) {
  const kind = fileKind(name);

  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold",
        FAMILY[kind.toLowerCase()] ?? "bg-muted text-muted-foreground",
      )}
    >
      {kind.slice(0, 4)}
    </span>
  );
}

/**
 * Where a file's bytes are.
 *
 * A plain URL on the document lists — `/api/projects/:id/documents/:id/download`
 * is authorized by the session and good for as long as it lasts. A FUNCTION in
 * chat, where the bytes sit in a private bucket and the link is signed for about
 * a minute: one minted when the thread rendered would be dead before a reader
 * scrolled to it, so it is minted when somebody actually asks.
 */
export type PreviewSource = string | (() => Promise<string>);

/** The URL as of now — minting a fresh one when the source is a resolver. */
const resolve = (href: PreviewSource) =>
  typeof href === "string" ? href : href();

/**
 * Hand the file to the browser.
 *
 * A synthesized anchor rather than one in the markup, because a signed URL
 * cannot be put in an `href` ahead of the click without expiring there. Both
 * kinds still save rather than navigate: the same-origin route honors
 * `download`, and the bucket's signed link carries its own
 * `Content-Disposition: attachment` (chatService signs it with `download:`).
 */
export async function saveFile(name: string, href: PreviewSource) {
  try {
    const a = document.createElement("a");
    a.href = await resolve(href);
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (err) {
    console.error(err);
    toast.error(`We couldn’t download ${name}. Try again.`);
  }
}

/**
 * A file name that opens the file.
 *
 * The name IS the control, on every list that shows one: a row already reads as
 * the file, and a second "Preview" cell beside it would say the same thing
 * twice. Where there is nothing to open — a document carrying no project, so no
 * authorized URL exists for it — it renders as the plain text it was before.
 */
export function FilePreview({
  name,
  href,
  size,
  className,
}: {
  name: string;
  /** `documentPath(row)` — null when the row has no readable URL. */
  href: PreviewSource | null;
  /** Shown beside the title, so the dialog says what is loading. */
  size?: number;
  className?: string;
}) {
  if (!href) return <span className={className}>{name}</span>;

  return (
    <PreviewDialog name={name} href={href} size={size}>
      <button
        type="button"
        aria-label={`Preview ${name}`}
        // The name is truncated to its column; hover gives it back whole. A
        // table passes `whitespace-normal` to let a long name break instead,
        // which is why this is spelled out rather than `truncate`: twMerge
        // drops `whitespace-nowrap` for it but keeps `truncate`.
        title={name}
        className={cn(
          "overflow-hidden text-ellipsis whitespace-nowrap text-left underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30",
          className,
        )}
      >
        {name}
      </button>
    </PreviewDialog>
  );
}

/**
 * The viewer itself, opened by whatever is passed as its trigger — the file
 * name in a list, the eye in the actions column. One dialog either way, so the
 * two entry points cannot drift.
 */
export function PreviewDialog({
  name,
  href,
  size,
  children,
}: {
  name: string;
  href: PreviewSource;
  size?: number;
  children: React.ReactNode;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>

      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate" title={name}>
            {name}
          </DialogTitle>
          <p className="text-xs text-muted-foreground tabular-nums">
            {fileKind(name)}
            {size === undefined ? "" : ` · ${formatFileSize(size)}`}
          </p>
        </DialogHeader>

        <PreviewBody name={name} href={href} />

        <Button
          variant="outline"
          className="justify-self-start"
          onClick={() => saveFile(name, href)}
        >
          <Download aria-hidden />
          Download
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The row's controls: preview and download for everyone, archive for anyone
 * who can see the file (the archive is per person, Nov 25), and delete for
 * the uploader alone, which is the server's own rule.
 *
 * A file in an inactive project reads like past work: preview and download
 * only, because the server refuses every change under it.
 */
export function DocumentActions({
  doc,
  viewerId,
  archived = false,
}: {
  doc: {
    id: string;
    projectId: string | null;
    name: string;
    /** Named in the delete warning when the row has it. */
    project?: string | null;
    ownerId: string | null;
    size: number;
    /** In an inactive project: read, not changed. See `lockInactive`. */
    locked?: boolean;
  };
  /** The signed-in user, from `viewerId()`. */
  viewerId: string;
  /** On the Archive tab: offer Unarchive instead of Archive. */
  archived?: boolean;
}) {
  const router = useRouter();
  const [action, setAction] = React.useState<DocumentsAction | null>(null);
  const [restoring, setRestoring] = React.useState(false);

  // No warning: unarchiving loses nothing, so it is one click and a toast.
  async function unarchive() {
    if (!doc.projectId || restoring) return;
    setRestoring(true);
    try {
      await unarchiveDocument(doc.projectId, doc.id);
      toast.success(documentsToast("restore", [doc.name], []));
      router.refresh();
    } catch (err) {
      console.error(err);
      toast.error(documentsToast("restore", [], [doc.name]));
    } finally {
      setRestoring(false);
    }
  }
  const href = documentPath(doc);
  const open = !!doc.projectId && !doc.locked;
  const mine = doc.ownerId !== null && doc.ownerId === viewerId;

  return (
    <span className="flex items-center justify-end gap-1">
      {href ? (
        <>
          <PreviewDialog name={doc.name} href={href} size={doc.size}>
            <Hint label="Preview">
              <Button variant="ghost" size="icon-sm" aria-label={`Preview ${doc.name}`}>
                <Eye aria-hidden />
              </Button>
            </Hint>
          </PreviewDialog>

          <Hint label="Download">
            <Button
              asChild
              variant="ghost"
              size="icon-sm"
              aria-label={`Download ${doc.name}`}
            >
              <a href={href} download={doc.name}>
                <Download aria-hidden />
              </a>
            </Button>
          </Hint>
        </>
      ) : null}

      {open ? (
        <>
          {archived ? (
            <Hint label="Unarchive">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={unarchive}
                disabled={restoring}
                aria-label={`Unarchive ${doc.name}`}
                className="text-muted-foreground"
              >
                {restoring ? <Spinner className="size-4" /> : <ArchiveRestore aria-hidden />}
              </Button>
            </Hint>
          ) : (
            <Hint label="Archive">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setAction("archive")}
                aria-label={`Archive ${doc.name}`}
                className="text-muted-foreground"
              >
                <Archive aria-hidden />
              </Button>
            </Hint>
          )}
          {mine ? (
            <Hint label="Delete">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setAction("delete")}
                aria-label={`Delete ${doc.name}`}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 aria-hidden />
              </Button>
            </Hint>
          ) : null}
          <DocumentsDialog
            action={action ?? "delete"}
            docs={[doc]}
            open={action !== null}
            onOpenChange={(open) => !open && setAction(null)}
          />
        </>
      ) : null}
    </span>
  );
}

/**
 * The bytes, fetched when the dialog opens (Radix mounts this only then).
 *
 * FETCHED RATHER THAN FRAMED. The download route sets
 * `Content-Disposition: attachment` — directly, and again on the signed link it
 * redirects to — so an `<iframe src>` pointed at it saves the file instead of
 * showing it. Reading it here and re-typing it as a blob is what turns the same
 * authorized URL into something a viewer can render.
 */
function PreviewBody({ name, href }: { name: string; href: PreviewSource }) {
  const viewer = VIEWERS[fileKind(name).toLowerCase()];
  const [url, setUrl] = React.useState<string | null>(null);
  const [text, setText] = React.useState<string | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);

  /*
   * A REF, NOT A DEPENDENCY. Chat's source closes over the attachment, so a
   * caller that re-renders — and a thread re-renders on every arriving message
   * — would hand this effect a new function each pass and refetch the open file
   * on a loop. Never reassigned: Radix mounts this when the dialog opens and
   * unmounts it on close, so the value captured here is the one that was asked
   * for.
   */
  const source = React.useRef(href);

  React.useEffect(() => {
    if (!viewer) return;

    let objectUrl: string | null = null;
    let live = true;

    (async () => {
      try {
        const res = await fetch(await resolve(source.current));
        if (!res.ok) throw new Error(`Request failed (HTTP ${res.status}).`);

        const blob = new Blob([await res.arrayBuffer()], { type: viewer.type });
        if (!live) return;

        if (viewer.as === "text") {
          setText(await blob.text());
        } else {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      } catch {
        // The reason is never actionable from here — an expired session, a
        // deleted object, a bucket that declines a cross-origin read — and the
        // download below works in every one of those cases it can.
        if (live) setFailure("We couldn’t load the file.");
      }
    })();

    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [viewer]);

  const frame = "h-[60vh] w-full rounded-lg border border-border bg-muted";

  if (!viewer)
    return <Note>You can download this {fileKind(name)} file to view it.</Note>;
  if (failure) return <Note>{failure}</Note>;

  if (text !== null)
    return (
      <pre className={cn(frame, "overflow-auto p-4 font-mono text-xs")}>
        {text}
      </pre>
    );

  if (url && viewer.as === "pdf")
    return <iframe src={url} title={name} className={frame} />;

  if (url)
    return (
      // A blob of our own making, not a remote URL: there is nothing for
      // next/image to optimize and no width known before it loads.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt={name}
        onError={() => setFailure("We couldn’t display the image.")}
        className={cn(frame, "object-contain")}
      />
    );

  return (
    <div className={cn(frame, "flex items-center justify-center")}>
      <Spinner className="size-6" />
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-border bg-muted p-6 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}
