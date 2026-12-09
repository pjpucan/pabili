/** Formats centavos as "₱1,234.50" (drops ".00" for whole pesos). */
export function formatPeso(centavos: number): string {
  const sign = centavos < 0 ? "-" : "";
  const abs = Math.abs(Math.round(centavos));
  const pesos = Math.floor(abs / 100);
  const cents = abs % 100;
  const whole = pesos.toLocaleString("en-PH");
  return `${sign}₱${whole}${cents ? "." + String(cents).padStart(2, "0") : ""}`;
}

export function pesos(n: number): number {
  return Math.round(n * 100);
}
