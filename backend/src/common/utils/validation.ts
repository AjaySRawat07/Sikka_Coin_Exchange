import type { ZodError } from "zod";

export function formatZodErrors(error: ZodError): Record<string, string[]> {
  const validationErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "body";
    if (!validationErrors[field]) {
      validationErrors[field] = [];
    }
    validationErrors[field].push(issue.message);
  }
  return validationErrors;
}
