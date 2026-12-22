// What the screen says of a type besides its rows, in one place (annotation's lib/objectTypes.ts):
// the condition fields whose values are said by words of their own.
import { t } from "@/i18n";

/** A condition's value in words, for the fields that have words of their own: a settings group
 * by its heading on the settings screen. */
export const FIELD_VALUES: Readonly<Record<string, (value: string) => string>> = {
  group: (value) => t(`settings.group.${value}`),
};


export function readState(found: {
  data: unknown;
  error: unknown;
  previous: boolean;
}): "error" | "loading" | "ready" {
  if (found.error) return "error";
  if (!found.data || found.previous) return "loading";
  return "ready";
}
