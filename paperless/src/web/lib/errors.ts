/* What to say when something failed, in the reader's language. */
import { hasMessage } from "../../school/i18n.ts";
import { ApiError } from "./api.ts";
import { words } from "./language.ts";

/** By reason code first, then the server's own sentence, then by status. */
export function errorText(error: unknown): string {
  const t = words();
  if (!(error instanceof ApiError)) return t("error.generic");
  const key = `error.${error.code}`;
  if (hasMessage(key)) return t(key);
  if (error.message) return error.message;
  const byStatus = `error.status_${error.status}`;
  return t(hasMessage(byStatus) ? byStatus : "error.generic");
}
/** The form field the server found something wrong with. */
export const errorField = (error: unknown) => (error instanceof ApiError ? ((error.details as { field?: string } | undefined)?.field ?? null) : null);
