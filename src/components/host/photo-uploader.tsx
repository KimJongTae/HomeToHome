"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { savePhotosAction, type HostActionState } from "@/app/[locale]/host/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ActionError } from "./action-error";

type Target = { propertyId: string } | { roomId: string };

/** Uploads each chosen file to /api/uploads, then saves the ordered URL list with a server action. */
export function PhotoUploader({
  target,
  initial,
  max,
}: {
  target: Target;
  initial: string[];
  max: number;
}) {
  const t = useTranslations("host.photos");
  const [urls, setUrls] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [state, setState] = useState<HostActionState>({});
  const [saving, startSave] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    setState({});
    const added: string[] = [];
    let failure: string | null = null;
    for (const file of Array.from(files)) {
      if (urls.length + added.length >= max) {
        failure = "PHOTO_LIMIT";
        break;
      }
      const body = new FormData();
      body.append("file", file);
      try {
        const res = await fetch("/api/uploads", { method: "POST", body });
        const json = (await res.json()) as { url?: string; error?: string };
        if (res.ok && json.url) added.push(json.url);
        else failure = json.error ?? "UPLOAD_FAILED";
      } catch {
        failure = "UPLOAD_FAILED";
      }
      if (failure) break;
    }
    if (added.length > 0) setUrls((prev) => [...prev, ...added]);
    setUploadError(failure);
    setUploading(false);
    if (input.current) input.current.value = "";
  }

  function save() {
    startSave(async () => setState(await savePhotosAction(target, urls)));
  }

  return (
    <div className="flex flex-col gap-3">
      <Label htmlFor="photos">{t("upload")}</Label>
      <input
        ref={input}
        id="photos"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        disabled={uploading || urls.length >= max}
        onChange={(e) => void onFiles(e.target.files)}
        className="text-sm"
      />
      <p className="text-sm text-muted-foreground">{t("hint", { max })}</p>
      {uploading && <p role="status" className="text-sm">{t("uploading")}</p>}
      {uploadError && (
        <p role="alert" className="text-sm text-destructive">
          {t.has(`errors.${uploadError}`) ? t(`errors.${uploadError}`) : t("errors.UPLOAD_FAILED")}
        </p>
      )}
      <ul className="grid grid-cols-3 gap-3">
        {urls.map((url, i) => (
          <li key={url} className="flex flex-col gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={t("alt", { n: i + 1 })} className="aspect-4/3 w-full rounded-md object-cover" />
            <Button type="button" variant="outline" size="sm"
              onClick={() => setUrls((prev) => prev.filter((u) => u !== url))}>
              {t("remove")}
            </Button>
          </li>
        ))}
      </ul>
      <Button type="button" onClick={save} disabled={saving || uploading}>{t("save")}</Button>
      {state.ok && <p role="status" className="text-sm">{t("saved")}</p>}
      <ActionError state={state} />
    </div>
  );
}
