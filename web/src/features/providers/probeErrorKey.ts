/** Translate known probe results without displaying arbitrary upstream error text. */
export function probeErrorKey(detail?: string): string | undefined {
  switch (detail) {
    case "timeout":
      return "wizard.test.timeout";
    case "network":
      return "wizard.test.networkError";
    case "vertex_model":
      return "wizard.test.vertexModel";
    case "auth":
      return "wizard.test.authError";
    case "credits_depleted":
      return "wizard.test.creditsDepleted";
    case "billing":
      return "wizard.test.billing";
    case "method_blocked":
      return "wizard.test.methodBlocked";
    case "forbidden":
      return "wizard.test.forbidden";
    case "rate_limit":
      return "wizard.test.rateLimit";
    case "server":
      return "wizard.test.serverError";
    case "client":
      return "wizard.test.clientError";
    case "html":
      return "wizard.test.htmlResponse";
    case "format":
      return "wizard.test.formatError";
    default:
      return undefined;
  }
}
