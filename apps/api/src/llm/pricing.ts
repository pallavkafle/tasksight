interface Price {
  inPer1M: number;
  outPer1M: number;
}

// Paid-tier prices per 1M tokens. The app currently runs on the free tier.
// Copied from the Google AI pricing page, December 2026. A model without an entry has no estimate (null), never 0.
export const PRICES: Record<string, Price> = {
  "gemini-3.1-flash-lite": { inPer1M: 0.25, outPer1M: 1.50 },
  "gemini-3.5-flash-lite": { inPer1M: 0.30, outPer1M: 2.50 },
  "gemini-embedding-001": { inPer1M: 0.15, outPer1M: 0 },
};

export function estimateCost(model: string, tokensIn: number, tokensOut: number): number | null {
  const price = Object.hasOwn(PRICES, model) ? PRICES[model] : undefined;
  if (!price) return null;
  return (tokensIn * price.inPer1M + tokensOut * price.outPer1M) / 1_000_000;
}
