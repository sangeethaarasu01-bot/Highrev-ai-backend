export function readSalesforceErrorMessage(
  payload: unknown,
  fallback: string,
): string {
  if (Array.isArray(payload)) {
    const first = payload[0] as { message?: string } | undefined;
    if (first?.message) {
      return first.message;
    }
  }
  if (
    typeof payload === "object" &&
    payload &&
    "message" in payload &&
    typeof (payload as { message?: string }).message === "string"
  ) {
    return (payload as { message: string }).message;
  }
  return fallback;
}