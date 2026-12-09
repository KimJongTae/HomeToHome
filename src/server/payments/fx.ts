import "server-only";

export interface FxSource {
  krwPerUsd(): Promise<number>;
}

const FX_URL = "https://open.er-api.com/v6/latest/USD";
const CACHE_MS = 60 * 60 * 1000;

function assertRate(r: number): void {
  if (!Number.isFinite(r) || r <= 0) throw new Error(`Invalid KRW/USD rate: ${r}`);
}

export function krwToUsdCents(krw: number, krwPerUsd: number): number {
  assertRate(krwPerUsd);
  return Math.round((krw * 100) / krwPerUsd);
}

export function centsToUsdString(c: number): string {
  return (c / 100).toFixed(2);
}

let cache: { rate: number; at: number } | undefined;

const liveSource: FxSource = {
  async krwPerUsd() {
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.rate;
    const res = await fetch(FX_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`FX source responded ${res.status}`);
    const body = (await res.json()) as { rates?: { KRW?: unknown } };
    const rate = body?.rates?.KRW;
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) {
      throw new Error("FX source returned an invalid KRW rate");
    }
    cache = { rate, at: Date.now() };
    return rate;
  },
};

export function getFxSource(): FxSource {
  if (process.env.NODE_ENV === "production") return liveSource;
  return {
    async krwPerUsd() {
      const rate = Number(process.env.FX_KRW_PER_USD ?? 1400);
      assertRate(rate);
      return rate;
    },
  };
}
