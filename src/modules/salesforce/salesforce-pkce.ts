import { createHash, randomBytes } from "node:crypto";

/** RFC 7636 PKCE pair for Salesforce OAuth (S256). */
export function generateSalesforcePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
} {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}