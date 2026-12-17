"use client";
import { useState } from "react";

/** A document picker that shows what was chosen. PDF, JPG or PNG up to 10 MB (checked again on the server). */
export function FileDrop({ name, label, hint, required, error }: { name: string; label: string; hint?: string; required?: boolean; error?: string }) {
  const [file, setFile] = useState<string | null>(null);
  return (
    <label className="block cursor-pointer">
      <span className="block text-[0.9375rem] font-semibold mb-2">{label}</span>
      <span
        className={`flex items-center justify-between gap-4 rounded-[var(--radius-field)] border-2 border-dashed px-4 py-4 transition-colors ${
          error ? "border-alert" : file ? "border-ink bg-paper" : "border-seam bg-linen hover:border-chalk"
        }`}
      >
        <span className={`truncate ${file ? "font-medium" : "text-thread"}`}>{file ?? "اختر ملفاً (PDF أو صورة)"}</span>
        <span className="shrink-0 rounded-full bg-ink text-paper text-sm font-semibold px-4 h-9 inline-flex items-center">
          {file ? "تغيير" : "رفع"}
        </span>
      </span>
      <input
        type="file"
        name={name}
        required={required}
        accept="application/pdf,image/jpeg,image/png"
        className="sr-only"
        onChange={(e) => setFile(e.target.files?.[0]?.name ?? null)}
      />
      {error ? <span className="block text-sm text-alert mt-1.5" role="alert">{error}</span> : hint ? <span className="block t-small mt-1.5">{hint}</span> : null}
    </label>
  );
}
