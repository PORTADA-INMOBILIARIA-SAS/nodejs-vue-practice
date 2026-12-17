export type PropertyOperation = "sale" | "rent" | "unknown"

export function decodePropertyPayload(payload: unknown): unknown {
  if (typeof payload !== "string") return payload
  const decoded: unknown = JSON.parse(payload)
  return typeof decoded === "string" ? JSON.parse(decoded) : decoded
}

export function asPropertyRecord(
  value: unknown,
): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function isUnavailableProperty(value: unknown): boolean {
  const record = asPropertyRecord(value)
  if (!record) return false
  return (
    String(record.Error) === "0" &&
    String(record.status) === "1" &&
    String(record.msn || "")
      .toLowerCase()
      .includes("inmueble no disponible")
  )
}

export function extractPropertyList(payload: unknown): unknown[] {
  const decoded = decodePropertyPayload(payload)
  if (Array.isArray(decoded)) return decoded

  const record = asPropertyRecord(decoded)
  if (!record) return []

  const items = record.Inmuebles
  if (Array.isArray(items)) return items
  const itemsRecord = asPropertyRecord(items)
  return itemsRecord ? Object.values(itemsRecord) : Object.values(record)
}

export function unwrapPropertyRecord(
  payload: unknown,
  wrapperKeys: string[],
): Record<string, unknown> | null {
  const decoded = decodePropertyPayload(payload)
  const first = Array.isArray(decoded) ? decoded[0] : decoded
  const record = asPropertyRecord(first)
  if (!record) return null

  for (const key of wrapperKeys) {
    if (record[key] === undefined || record[key] === null) continue
    const wrapped = decodePropertyPayload(record[key])
    const wrappedFirst = Array.isArray(wrapped) ? wrapped[0] : wrapped
    const wrappedRecord = asPropertyRecord(wrappedFirst)
    if (wrappedRecord) return wrappedRecord
  }
  return record
}

export function detectPropertyOperation(item: unknown): PropertyOperation {
  if (!item || typeof item !== "object") return "unknown"
  const raw = item as Record<string, unknown>
  const labels = [raw.Gestion, raw.gestion, raw.oper, raw.NombresGestion]
    .map((value) => String(value ?? "").toLowerCase())
    .join(" ")

  const mentionsSale = labels.includes("venta")
  const mentionsRent =
    labels.includes("arriendo") || labels.includes("arrendamiento")
  if (mentionsSale && mentionsRent) return "unknown"
  if (mentionsSale) return "sale"
  if (mentionsRent) return "rent"

  const id = Number(raw.idGestion ?? raw.IdGestion)
  if (id === 5) return "sale"
  if (id === 1) return "rent"

  const hasSalePrice = [
    raw.ValorVenta,
    raw.valorVenta,
    raw.Venta,
    raw.venta,
  ].some((value) => parsePrice(value) !== null)
  const hasRentPrice = [
    raw.ValorCanon,
    raw.Canon,
    raw.valorCanon,
    raw.canon,
  ].some((value) => parsePrice(value) !== null)
  if (hasSalePrice && !hasRentPrice) return "sale"
  if (hasRentPrice && !hasSalePrice) return "rent"
  return "unknown"
}

function parsePrice(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null
  if (typeof value === "number")
    return Number.isFinite(value) && value > 0 ? value : null
  let text = value.trim().replace(/[$\s]/g, "")
  if (!/^[\d.,]+$/.test(text)) return null
  // SIMI uses commas as thousands separators; detail fields may contain decimals.
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, "")
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text))
    text = text.replace(/\./g, "").replace(",", ".")
  else if (/^\d+,\d{1,2}$/.test(text)) text = text.replace(",", ".")
  const price = Number(text)
  return Number.isFinite(price) && price > 0 ? price : null
}

export function readPropertyNumber(
  item: unknown,
  ...keys: string[]
): number | null {
  if (!item || typeof item !== "object") return null
  const raw = item as Record<string, unknown>

  for (const key of keys) {
    const value = raw[key]
    if (typeof value !== "string" && typeof value !== "number") continue
    if (typeof value === "string" && !value.trim()) continue
    const normalized =
      typeof value === "string" && value.includes(",") && !value.includes(".")
        ? value.replace(",", ".")
        : value
    const number = Number(normalized)
    if (Number.isFinite(number)) return number
  }
  return null
}

export function readPropertyPrice(
  item: unknown,
  operation: PropertyOperation,
): number | null {
  if (!item || typeof item !== "object") return null
  const raw = item as Record<string, unknown>
  const saleFields = [raw.ValorVenta, raw.valorVenta, raw.Venta, raw.venta]
  const rentFields = [raw.ValorCanon, raw.Canon, raw.valorCanon, raw.canon]
  const detectedOperation = detectPropertyOperation(item)
  const specificFields = operation === "sale" ? saleFields : rentFields
  const fields =
    operation === "sale"
      ? specificFields.some(
          (value) => value !== undefined && value !== null && value !== "",
        )
        ? saleFields
        : [raw.valorFiltro, raw.precio]
      : operation === "rent"
        ? specificFields.some(
            (value) => value !== undefined && value !== null && value !== "",
          )
          ? rentFields
          : [raw.valorFiltro, raw.precio]
        : detectedOperation === "unknown" &&
            parsePrice(raw.ValorVenta ?? raw.Venta) !== null &&
            parsePrice(raw.ValorCanon ?? raw.Canon) !== null
          ? []
          : [raw.valorFiltro, raw.precio]

  for (const value of fields) {
    const price = parsePrice(value)
    if (price !== null) return price
  }
  return null
}

export function extractPropertyFeatures(item: unknown): string[] {
  if (!item || typeof item !== "object") return []
  const raw = item as Record<string, unknown>
  const featureLists = [
    raw.caracteristicasInternas,
    raw.caracteristicasExternas,
    raw.caracteristicasAlrededores,
  ]

  return [
    ...new Set(
      featureLists.filter(Array.isArray).flatMap((features) =>
        features
          .map((feature) => {
            if (!feature || typeof feature !== "object") return ""
            const entry = feature as Record<string, unknown>
            return String(entry.Descripcion ?? entry.descripcion ?? "").trim()
          })
          .filter(Boolean),
      ),
    ),
  ]
}

export function extraerFotos(item: any): string[] {
  if (!item) return []

  const lista: string[] = []

  if (item.foto1) lista.push(item.foto1)
  if (item.Foto1) lista.push(item.Foto1)
  if (item.foto) lista.push(item.foto)
  if (item.Foto) lista.push(item.Foto)

  for (let i = 2; i <= 30; i++) {
    if (item[`foto${i}`]) lista.push(item[`foto${i}`])
    if (item[`Foto${i}`]) lista.push(item[`Foto${i}`])
  }

  const fotosArray =
    item.fotos || item.Fotos || item.fotosInmueble || item.FotosInmueble

  if (Array.isArray(fotosArray)) {
    fotosArray.forEach((f: any) => {
      const url = typeof f === "string" ? f : f?.foto || f?.Foto || f?.url
      if (url && typeof url === "string" && url.trim()) lista.push(url.trim())
    })
  }

  return [...new Set(lista)].filter(
    (url) => typeof url === "string" && url.trim() !== "",
  )
}

export function formatWhatsAppUrl(
  telefonoOriginal: string,
  texto: string,
): string {
  const telefonoLimpio = String(telefonoOriginal || "").replace(/\D/g, "")
  const asesorTelefono = telefonoLimpio
    ? telefonoLimpio.startsWith("57")
      ? telefonoLimpio
      : telefonoLimpio.length === 10
        ? `57${telefonoLimpio}`
        : telefonoLimpio
    : ""

  return asesorTelefono
    ? `https://wa.me/${asesorTelefono}?text=${encodeURIComponent(texto)}`
    : "#"
}
