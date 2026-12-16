import type { PropertyOperation } from "./propertyDetail"

type PropertyTitleParts = {
  type?: unknown
  gestion?: unknown
  operation?: PropertyOperation | unknown
  neighborhood?: unknown
  seat?: unknown
  city?: unknown
}

const clean = (value: unknown) => String(value ?? "").trim()

export function buildPropertyCardTitle({
  type,
  gestion,
  operation,
  neighborhood,
  seat,
  city,
}: PropertyTitleParts): string {
  const operationLabel =
    clean(gestion) ||
    (operation === "rent" ||
    String(operation).toLowerCase().includes("arriendo")
      ? "Arriendo"
      : operation === "sale" ||
          String(operation).toLowerCase().includes("venta")
        ? "Venta"
        : "")
  const location = clean(seat) || clean(city)
  const parts = [
    [clean(type), operationLabel, clean(neighborhood)]
      .filter(Boolean)
      .join(" en "),
    location,
  ].filter(Boolean)

  return `${parts.join(", ")} - Portada Inmobiliaria`
}
