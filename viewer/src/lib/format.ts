const MINUS = "\u2212";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function int(value: number): string {
  return Math.round(value).toLocaleString("en");
}

export function signed(value: number, digits = 0): string {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return (0).toFixed(digits);
  const text = Math.abs(rounded).toLocaleString("en", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${rounded > 0 ? "+" : MINUS}${text}`;
}

export function minus(value: number, digits = 1): string {
  return `${MINUS}${Math.abs(value).toFixed(digits)}`;
}

function parse(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d || 1));
}

export function longDate(iso: string): string {
  const date = parse(iso);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function shortDate(iso: string): string {
  const date = parse(iso);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function monthName(isoMonth: string): string {
  return MONTHS[Number(isoMonth.slice(5, 7)) - 1];
}

export function isPeak(iso: string): boolean {
  return ["09", "10", "11"].includes(iso.slice(5, 7));
}

export function counted(count: number, noun: string): string {
  return `${int(count)} ${noun}${count === 1 ? "" : "s"}`;
}

export function walkingChange(before: number, after: number): string {
  const cut = before > 0 ? Math.round(100 * (1 - after / before)) : 0;
  if (cut === 0) return "same walking";
  return `${Math.abs(cut)}% ${cut > 0 ? "less" : "more"} walking`;
}
