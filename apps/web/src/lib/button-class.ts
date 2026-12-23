const BUTTON = {
  primary: "bg-signal text-night hover:bg-ink",
  secondary: "border border-line bg-panel text-ink hover:border-soft",
  danger: "bg-down-fill text-night hover:bg-down",
} as const;

export type ButtonStyle = keyof typeof BUTTON;

export const buttonClass = (style: ButtonStyle = "primary") =>
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-base font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${BUTTON[style]}`;
