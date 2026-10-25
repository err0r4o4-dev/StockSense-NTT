import { ApiError } from "../lib/api";
import { useI18n } from "./provider";

const safeErrors: Record<string, string> = {
  forbidden: "Permission required",
  unauthorized: "Your session is unavailable. Sign in again to inspect account details.",
  validation_error: "Check the entered values and saved references before trying again.",
  conflict: "This record has changed. Refresh its saved state before trying again.",
  not_found: "The requested record is unavailable.",
  request_failed: "The request could not be completed.",
};

// Only these fixed, user-facing diagnostics may override the generic validation
// text. Never display arbitrary server messages (which can include private data).
const forecastValidationMessages = new Set([
  "Insufficient sales data. Import daily sales history first.",
  "Sales history is stale. Import through yesterday before operational forecasting.",
  "Daily sales must be contiguous. Explicitly import zero-demand dates after checking data completeness.",
]);

export function ErrorText({ error }: { error: unknown }) {
  const { t } = useI18n();
  const forecastValidation = error instanceof ApiError && error.status === 422
    && error.code === "validation_error" && forecastValidationMessages.has(error.message);
  const message = forecastValidation ? error.message
    : error instanceof ApiError ? safeErrors[error.code] ?? "The request could not be completed."
    : error instanceof Error ? error.message : "The request could not be completed.";
  return <>{t(message)}</>;
}
