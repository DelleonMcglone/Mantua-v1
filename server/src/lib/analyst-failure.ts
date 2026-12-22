import { z } from "zod";

// Anthropic SDK errors carry the response body under APIError.error.
// Keep account details and raw provider messages out of the SSE response.
const creditFailure = z.object({
  status: z.literal(400),
  error: z.object({
    error: z.object({
      type: z.literal("invalid_request_error"),
      message: z.string().regex(/^your credit balance is too low\b/i),
    }),
  }),
});

export function analystFailure(error: unknown) {
  if (creditFailure.safeParse(error).success) {
    return {
      code: "provider_credit_exhausted",
      message: "The analyst is temporarily unavailable. Please try again later.",
    } as const;
  }
  return { code: "unexpected", message: "The analyst hit an unexpected error." } as const;
}
