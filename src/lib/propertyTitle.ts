import type { PropertyOperation } from "./propertyDetail"

type PropertyTitleParts = {
  type?: unknown
  gestion?: unknown
  operation?: PropertyOperation | unknown
  neighborhood?: unknown
  seat?: unknown
  city?: unknown
}

const mojibakeMap: Record<string, string> = {
  "Ã¡": "á",
  "Ã©": "é",
  "Ã­": "í",
  "Ã³": "ó",
  Ãº: "ú",
  "Ã±": "ñ",
  "Ã¼": "ü",
  "Ã": "Á",
  "Ã‰": "É",
  "Ã": "Í",
  "Ã": "Ó",
  "Ã": "Ú",
  "Ã": "Ñ",
  "Ã": "Ü",
}

const clean = (value: unknown) => {
  let text = String(value ?? "")
  for (const [broken, corrected] of Object.entries(mojibakeMap)) {
    text = text.replaceAll(broken, corrected)
  }
  return text.trim()
}

export function buildPropertyCardTitle({
  type,
  gestion,
  operation,
  neighborhood,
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
  const location = clean(city)
  const parts = [
    [clean(type), operationLabel, clean(neighborhood)]
      .filter(Boolean)
      .join(" en "),
    location,
  ].filter(Boolean)

  return parts.join(", ")
}
