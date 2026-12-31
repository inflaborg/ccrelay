/** Chat can echo extra_content, but Responses clients keep only the call ID.
 * Retain opaque tool signatures in memory for the follow-up turn. */
const signatures = new Map<string, string>();
function key(providerId: string, model: string, id: string) {
  return JSON.stringify([providerId, model, id]);
}
export function rememberSignature(
  providerId: string,
  model: string,
  id: string,
  signature: string
) {
  if (signature.length > 65536) {
    return;
  }
  signatures.set(key(providerId, model, id), signature);
  if (signatures.size > 512) {
    const first = signatures.keys().next().value;
    if (first) {
      signatures.delete(first);
    }
  }
}
export function getSignature(providerId: string, model: string, id: string) {
  return signatures.get(key(providerId, model, id));
}
