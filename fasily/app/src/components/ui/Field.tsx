import type { ComponentProps, ReactNode } from "react";

const control =
  "w-full h-13 rounded-[var(--radius-field)] bg-linen px-4 text-[1.0625rem] text-ink placeholder:text-chalk outline-none border border-transparent focus:bg-paper focus:border-ink transition-colors aria-[invalid=true]:border-alert";

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-[0.9375rem] font-semibold mb-2">{label}</span>
      {children}
      {error ? (
        <span className="block text-sm text-alert mt-1.5" role="alert">{error}</span>
      ) : hint ? (
        <span className="block t-small mt-1.5">{hint}</span>
      ) : null}
    </label>
  );
}

export function Input({ invalid, className = "", ...rest }: ComponentProps<"input"> & { invalid?: boolean }) {
  return <input aria-invalid={invalid || undefined} className={`${control} ${className}`} {...rest} />;
}

export function Textarea({ invalid, className = "", ...rest }: ComponentProps<"textarea"> & { invalid?: boolean }) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={`${control} h-auto min-h-28 py-3 leading-relaxed ${className}`}
      {...rest}
    />
  );
}

export function Select({ invalid, className = "", children, ...rest }: ComponentProps<"select"> & { invalid?: boolean }) {
  return (
    <select aria-invalid={invalid || undefined} className={`${control} appearance-none ${className}`} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({ label, ...rest }: ComponentProps<"input"> & { label: ReactNode }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" className="mt-1 size-5 accent-black" {...rest} />
      <span className="t-body">{label}</span>
    </label>
  );
}
