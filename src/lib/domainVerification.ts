export type VerificationMethod = 'dns_txt' | 'well_known' | 'meta_tag';

export interface VerificationInstructionSet {
  method: VerificationMethod;
  title: string;
  target: string;
  recordValue: string;
  snippet: string;
}

export interface VerificationInstructions {
  domain: string;
  token: string;
  dns_txt: VerificationInstructionSet;
  well_known: VerificationInstructionSet;
  meta_tag: VerificationInstructionSet;
}

/**
 * Generates exact copy-paste verification instructions across all 3 opt-in ownership methods.
 */
export function buildVerificationInstructions(
  domain: string,
  token: string
): VerificationInstructions {
  const expectedValue = `pulse-verify=${token}`;
  return {
    domain,
    token,
    dns_txt: {
      method: 'dns_txt',
      title: 'DNS TXT Record (Recommended)',
      target: `_pulse-verify.${domain}`,
      recordValue: expectedValue,
      snippet: `_pulse-verify.${domain}  IN  TXT  "${expectedValue}"`,
    },
    well_known: {
      method: 'well_known',
      title: 'HTTPS .well-known File',
      target: `https://${domain}/.well-known/pulse-verify.txt`,
      recordValue: expectedValue,
      snippet: expectedValue,
    },
    meta_tag: {
      method: 'meta_tag',
      title: 'Homepage HTML <meta> Tag',
      target: `https://${domain}/`,
      recordValue: expectedValue,
      snippet: `<meta name="pulse-site-verification" content="${expectedValue}" />`,
    },
  };
}

/**
 * Matches Cloudflare DoH TXT JSON answers against the expected `pulse-verify=<token>` claim.
 */
export function matchesDnsTxtAnswers(
  answers: Array<{ data?: string }> | null | undefined,
  token: string
): boolean {
  if (!Array.isArray(answers) || !token) return false;
  const expected = `pulse-verify=${token}`;
  for (const ans of answers) {
    if (typeof ans?.data !== 'string') continue;
    // Strip surrounding DNS string quotes and concatenate multi-part TXT chunks if split
    const normalized = ans.data.replace(/"\s*"/g, '').replace(/^"+|"+$/g, '').trim();
    if (normalized === expected) {
      return true;
    }
  }
  return false;
}

/**
 * Validates `https://<domain>/.well-known/pulse-verify.txt` body.
 */
export function matchesWellKnownBody(status: number, body: string, token: string): boolean {
  if (status !== 200 || !token) return false;
  const expected = `pulse-verify=${token}`;
  return (body || '').split(/\r?\n/).some((line) => line.trim() === expected);
}

/**
 * Matches `<meta name="pulse-site-verification" content="pulse-verify=<token>">`
 * in either attribute order inside HTML.
 */
export function matchesHtmlMetaTag(status: number, html: string, token: string): boolean {
  if (status !== 200 || !token || !html) return false;
  const expected = `pulse-verify=${token}`;
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of metaTags) {
    const nameMatch = tag.match(/\bname\s*=\s*["']([^"']+)["']/i);
    const contentMatch = tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i);
    if (
      nameMatch?.[1]?.trim().toLowerCase() === 'pulse-site-verification' &&
      contentMatch?.[1]?.trim() === expected
    ) {
      return true;
    }
  }
  return false;
}

