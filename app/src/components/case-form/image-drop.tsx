"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { ACCEPTED_IMAGE_EXTENSIONS, ACCEPTED_IMAGE_TYPES } from "@/domain/case-form";
import { pl } from "@/lib/i18n/pl";
import { cn } from "@/lib/utils";
import { describedBy, fieldId } from "./field";

function Thumbnail({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // Blob URL of a user-selected file: next/image cannot optimise it.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} alt={pl.form.imageAlt} className="size-20 rounded-md border border-border object-cover" />;
}

interface ImageDropProps {
  file: File | null;
  onChange: (file: File | null) => void;
  hasError: boolean;
  disabled?: boolean;
}

export function ImageDrop({ file, onChange, hasError, disabled }: ImageDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const accept = [...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_IMAGE_EXTENSIONS].join(",");

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = e.dataTransfer.files[0];
    if (dropped) onChange(dropped); // one file only; extra files are ignored
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "flex flex-col items-center gap-3 rounded-lg border border-dashed border-input bg-card p-4 text-center",
        dragging && "border-ring bg-brand-primary-light",
        hasError && "border-destructive",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        tabIndex={-1}
        className="sr-only"
        aria-hidden="true"
        disabled={disabled}
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          if (picked) onChange(picked);
          e.target.value = ""; // allow picking the same file again
        }}
      />
      {file ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Thumbnail file={file} />
          <span className="max-w-[220px] truncate text-sm text-text-secondary">{file.name}</span>
          <Button
            id={fieldId("image")}
            type="button"
            variant="outline"
            size="sm"
            aria-describedby={describedBy("image", { hint: true, error: hasError })}
            onClick={() => onChange(null)}
            disabled={disabled}
          >
            <X aria-hidden="true" />
            {pl.form.imageRemove}
          </Button>
        </div>
      ) : (
        <>
          <ImagePlus className="size-6 text-text-muted" aria-hidden="true" />
          <p className="text-sm text-text-secondary">{pl.form.imageDrop}</p>
          <Button
            id={fieldId("image")}
            type="button"
            variant="outline"
            aria-invalid={hasError}
            aria-describedby={describedBy("image", { hint: true, error: hasError })}
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            {pl.form.imagePick}
          </Button>
        </>
      )}
    </div>
  );
}
