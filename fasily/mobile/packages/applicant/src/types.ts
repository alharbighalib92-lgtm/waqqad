import type { ComponentType } from "react";
import type { ApplicantPortal } from "@fasily/api";
import type { IconName } from "@fasily/ui";

/** One input in the application wizard. `name` is the form field the server reads. */
export type FieldDef =
  | { kind: "text"; name: string; label: string; hint?: string; ltr?: boolean; keyboard?: "numeric" | "email-address" | "default"; secure?: boolean; multiline?: boolean; optional?: boolean; uppercase?: boolean; placeholder?: string; autoComplete?: "name" | "email" | "new-password" }
  | { kind: "date"; name: string; label: string; hint?: string }
  | { kind: "pick"; name: string; label: string; hint?: string; options: readonly string[] }
  | { kind: "phone" }
  | { kind: "file"; name: string; label: string; hint?: string; optional?: boolean }
  | { kind: "terms"; text: string };

export type StepDef = { title: string; intro?: string; fields: FieldDef[] };

/** Everything that makes the partner app different from the Mufassal app. */
export type ApplicantAppConfig = {
  portal: ApplicantPortal;
  storageKey: string;
  sub: string;
  hero: "thobe" | "tape";
  heroIcon: IconName;
  welcomeTitle: string;
  welcomeBody: string;
  promises: string[];
  applyLabel: string;
  submitLabel: string;
  steps: StepDef[];
  /** Shown on the status screen once the account is approved (the partner app's store tools). */
  approvedPanel?: ComponentType;
};
