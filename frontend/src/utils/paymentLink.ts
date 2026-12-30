/** The only places a payment-request link may point (the backend enforces the same list). The name is what the payer sees. */
const PROVIDERS: [string, string][] = [
  ["tikkie.me", "Tikkie"],
  ["bunq.me", "bunq"],
  ["bunq.com", "bunq"],
  ["paypal.me", "PayPal"],
  ["paypal.com", "PayPal"],
  ["revolut.me", "Revolut"],
  ["revolut.com", "Revolut"],
  ["klarna.com", "Klarna"],
  ["ing.nl", "ING"],
  ["rabobank.nl", "Rabobank"],
  ["abnamro.nl", "ABN AMRO"],
  ["snsbank.nl", "SNS"],
  ["asnbank.nl", "ASN"],
  ["regiobank.nl", "RegioBank"],
  ["knab.nl", "Knab"],
];

/** What was typed, with the https people leave out: "tikkie.me/pay/x". */
export const fullLink = (raw: string): string => {
  const url = raw.trim();
  return url && !/^[a-z][a-z0-9+.-]*:/i.test(url) ? `https://${url}` : url;
};

/** Empty is fine (an IBAN alone works); otherwise it has to be an https link to one of the providers above. */
export function paymentLinkProblem(raw: string): string | null {
  const url = fullLink(raw);
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return "De link moet met https beginnen.";
    const host = u.hostname.toLowerCase();
    return PROVIDERS.some(([d]) => host === d || host.endsWith(`.${d}`))
      ? null
      : "Deze link mag niet: alleen Tikkie, bunq, PayPal, Revolut, Klarna en de grote Nederlandse banken.";
  } catch {
    return "Dit is geen geldige link.";
  }
}

export function linkInfo(url: string): { host: string; provider?: string } | null {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const provider = PROVIDERS.find(([domain]) => host === domain || host.endsWith(`.${domain}`))?.[1];
    return { host, provider };
  } catch {
    return null;
  }
}
