export interface DailyUsageSnapshot {
  day: string;
  requests: number;
  estimatedTokens: number;
  estimatedCostUsd: number;
  dailyRequestLimit: number;
  dailyTokenLimit: number;
  dailyCostLimitUsd: number;
}

/** Check whether an ephemeral turn may run without resetting or reserving persistent usage counters. */
export function canReserveUsageWithoutWrite(
  usage: DailyUsageSnapshot,
  today: string,
  configuredRate: number,
): boolean {
  const currentDayUsage = usage.day === today
    ? usage
    : { ...usage, requests: 0, estimatedTokens: 0, estimatedCostUsd: 0 };
  if (currentDayUsage.requests >= currentDayUsage.dailyRequestLimit ||
      currentDayUsage.estimatedTokens >= currentDayUsage.dailyTokenLimit) return false;
  if (configuredRate > 0 && currentDayUsage.estimatedCostUsd >= currentDayUsage.dailyCostLimitUsd) return false;
  return true;
}
