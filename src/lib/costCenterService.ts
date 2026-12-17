import { COST_CENTER_BY_SEAT } from "./costCenterConstants"

export function resolveCostCenter(
  value: string | null | undefined,
): number | undefined {
  const seat = (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^sede\s+/, "")
    .trim()

  const words = seat.split(/[\s-]+/).filter(Boolean)
  const lastWord = words[words.length - 1] ?? ""
  const key = lastWord === "ventas" ? "laureles - ventas" : lastWord

  return Object.hasOwn(COST_CENTER_BY_SEAT, key)
    ? COST_CENTER_BY_SEAT[key]
    : undefined
}
