import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background,color,transform] active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none";
const sizes = { md: "h-12 px-6 text-[1rem]", sm: "h-10 px-4 text-[0.9375rem]", lg: "h-14 px-8 text-[1.0625rem]" };
const variants: Record<Variant, string> = {
  primary: "bg-ink text-paper hover:bg-[#262626]",
  secondary: "bg-linen text-ink hover:bg-[#e8e8ea]",
  ghost: "text-ink hover:bg-linen",
  danger: "bg-paper text-alert border border-alert/40 hover:bg-alert hover:text-paper",
};

export function buttonClass(variant: Variant = "primary", size: keyof typeof sizes = "md", block = false) {
  return `${base} ${sizes[size]} ${variants[variant]} ${block ? "w-full" : ""}`;
}

export function Button({
  variant = "primary",
  size = "md",
  block,
  className = "",
  ...rest
}: ComponentProps<"button"> & { variant?: Variant; size?: keyof typeof sizes; block?: boolean }) {
  return <button className={`${buttonClass(variant, size, block)} ${className}`} {...rest} />;
}

export function ButtonLink({
  href,
  children,
  variant = "primary",
  size = "md",
  block,
}: {
  href: string;
  children: ReactNode;
  variant?: Variant;
  size?: keyof typeof sizes;
  block?: boolean;
}) {
  return (
    <Link href={href} className={buttonClass(variant, size, block)}>
      {children}
    </Link>
  );
}
