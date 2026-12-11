import {
  COST_CENTER_BY_OFFICE_CODE,
  COST_CENTER_BY_SEAT,
  COST_CENTER_BY_ZONE,
  OFFICES,
  type Zone,
} from "./costCenterConstants"

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
}

function matchesName(
  target: string,
  name = "",
  aliases: string[] = [],
): boolean {
  return [name, ...aliases]
    .flatMap((label) => label.split(","))
    .some((label) => normalize(label) === target)
}

function collectZoneMatches(
  zone: Zone,
  inheritedCostCenter: number,
  target: string,
  municipalities: Set<number>,
  neighborhoods: Set<number>,
): void {
  const costCenter =
    COST_CENTER_BY_ZONE[normalize(zone.name ?? "")] ?? inheritedCostCenter
  if (matchesName(target, zone.name, zone.aliases)) {
    municipalities.add(costCenter)
  }

  for (const [alias, name] of Object.entries(zone.neighborhoods ?? {})) {
    if (normalize(alias) === target || normalize(name) === target) {
      neighborhoods.add(costCenter)
    }
  }

  for (const child of Object.values(zone.zones ?? {})) {
    collectZoneMatches(child, costCenter, target, municipalities, neighborhoods)
  }
}

export function resolveCostCenter(
  value: string | null | undefined,
): number | undefined {
  const target = normalize(value ?? "")
  if (!target) return undefined

  const seat = target.replace(/^sede\s+/, "")
  if (Object.hasOwn(COST_CENTER_BY_SEAT, seat)) {
    return COST_CENTER_BY_SEAT[seat]
  }

  const municipalities = new Set<number>()
  const neighborhoods = new Set<number>()

  for (const [code, office] of Object.entries(OFFICES)) {
    const costCenter = COST_CENTER_BY_OFFICE_CODE[code]
    if (costCenter === undefined) continue

    if (matchesName(target, office.name, office.aliases)) {
      municipalities.add(costCenter)
    }

    for (const zone of Object.values(office.zones ?? {})) {
      collectZoneMatches(
        zone,
        costCenter,
        target,
        municipalities,
        neighborhoods,
      )
    }
  }

  const matches = municipalities.size ? municipalities : neighborhoods
  return matches.size === 1 ? matches.values().next().value : undefined
}
