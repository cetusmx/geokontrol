export function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return 0n;
  const half = denominator / 2n;
  if (numerator >= 0n) return (numerator + half) / denominator;
  return -((-numerator + half) / denominator);
}

export function formatScaled(value: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const whole = abs / scale;
  const fraction = (abs % scale).toString().padStart(decimals, '0');
  return `${sign}${whole}.${fraction}`;
}
