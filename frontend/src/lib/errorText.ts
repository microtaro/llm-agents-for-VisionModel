// What a person reads when the API refuses (annotation's lib/errorText.ts): the code's own words
// from the dictionary, and for an invalid input which field and what is wrong. Falls back to the
// server's message.
import { ApiError } from "@/api/client";
import { has, t } from "@/i18n";

interface Problem {
  at: string;
  message: string;
  type?: string;
  limit?: number | null;
}

/** "limits · latency_ms" from "body.limits.latency_ms"; a list's place counted from 1. */
export function fieldName(at: string): string {
  const parts: string[] = [];
  for (const segment of at.split(".")) {
    if (segment === "body" || segment === "query" || segment === "path") continue;
    if (/^\d+$/.test(segment) && parts.length) parts[parts.length - 1] += ` ${Number(segment) + 1}`;
    else parts.push(has(`field.${segment}`) ? t(`field.${segment}`) : segment);
  }
  return parts.join(" · ");
}

export function problemText(problem: Problem): string {
  const key = `problem.${problem.type}`;
  return problem.type && has(key) ? t(key, { limit: problem.limit ?? "" }) : problem.message;
}

export function errorText(reason: unknown): string {
  if (!(reason instanceof ApiError)) return (reason as Error)?.message ?? String(reason);
  const problems = (reason.details?.problems ?? []) as Problem[];
  if (reason.code === "invalid_input" && problems.length) {
    return t("error.fields", {
      list: problems
        .slice(0, 3)
        .map((p) => `${fieldName(p.at)}: ${problemText(p)}`)
        .join(" / "),
    });
  }
  const key = `error.${reason.code}`;
  const vars = Object.fromEntries(
    Object.entries(reason.details ?? {}).filter(([, v]) => typeof v !== "object"),
  ) as Record<string, string | number>;
  return has(key) ? t(key, vars) : reason.message;
}
