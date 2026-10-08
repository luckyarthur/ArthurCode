// A reply's duration as the footer shows it: "0.8s", "4.3s", "1m 12s". Tenths
// under a minute, where the difference is felt; whole seconds above it.
export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSeconds = Math.round(ms / 1000);
  return `${Math.floor(totalSeconds / 60)}m ${totalSeconds % 60}s`;
}
