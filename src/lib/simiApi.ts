import { toNumber } from "./propertyCatalog"
import type { Mode, Property } from "./propertyCatalog"
import {
  asPropertyRecord,
  decodePropertyPayload,
  detectPropertyOperation,
  extractPropertyList,
  readPropertyNumber,
  readPropertyPrice,
  unwrapPropertyRecord,
} from "./propertyDetail"

const SIMI_BASE =
  "https://api-crinmo.azurewebsites.net/simi/v2.1.1/filtroInmueble"
const OPERATION_ID: Record<Mode, number> = { rent: 1, sale: 5 }

export interface SimiQueryParams {
  mode: Mode
  page?: number
  perPage?: number
  cityId?: number
  barrioId?: number
  typeId?: number
  valmax?: number
  valmin?: number
  bedrooms?: number
  campo?: string
  precio?: string
  order?: string
}

export interface SimiResult {
  items: Property[]
  totalItems: number
  totalPages: number
}

function normalizeRaw(raw: Record<string, unknown>): Property {
  const rawCode = String(raw.Codigo_Inmueble || raw.codinm || raw.idInm || "")
  const code = rawCode && !rawCode.includes("-") ? `679-${rawCode}` : rawCode
  const operation = detectPropertyOperation(raw)
  const detectedMode = operation
  return {
    code,
    seat: typeof raw.sede === "string" ? raw.sede : "",
    gestion: String(raw.Gestion || raw.gestion || raw.NombresGestion || ""),
    mode: detectedMode,
    type: String(raw.Tipo_Inmueble || raw.tpinmu || ""),
    city: String(raw.Ciudad || raw.nciudad || ""),
    neighborhood: String(raw.Barrio || raw.NombreB || ""),
    zone: String(raw.Zona || ""),
    bedrooms: readPropertyNumber(raw, "Alcobas", "alcobas"),
    bathrooms: readPropertyNumber(raw, "banios", "banos"),
    parking: readPropertyNumber(raw, "garaje", "Garaje"),
    area: readPropertyNumber(raw, "AreaConstruida", "areaConstruida"),
    stratum: toNumber(raw.Estrato || raw.estrato),
    price: readPropertyPrice(raw, detectedMode),
    photo: String(
      raw.foto1 || (Array.isArray(raw.fotos) && raw.fotos[0]?.foto) || "",
    ),
    description: String(raw.descripcionlarga || raw.descrip || ""),
    date: String(raw.fingreso || ""),
    featured: String(raw.destacado) === "1",
    furnished: Number(raw.amoblado) === 1 || raw.amobladoInmueble === true,
    adminIncluded: String(raw.admonIncluida) === "1",
    latitude: Number(raw.latitud ?? raw.latitude) || 0,
    longitude: Number(raw.longitud ?? raw.longitude) || 0,
  }
}

// Persistent module-level cache
const cache = new Map<string, { time: number; data: SimiResult }>()
const inflight = new Map<string, Promise<SimiResult>>()
const CACHE_TTL = 30 * 1000

const codeCache = new Map<string, { time: number; data: Property | null }>()

function buildCacheKey(params: SimiQueryParams): string {
  return [
    params.mode,
    params.page || 1,
    params.perPage || 12,
    params.cityId || 0,
    params.barrioId || 0,
    params.typeId || 0,
    params.valmax || 0,
    params.valmin || 0,
    params.bedrooms || 0,
    params.campo || "fecha",
    params.precio || "0",
    params.order || "desc",
  ].join(":")
}

export async function fetchSimiPropertiesCached(
  params: SimiQueryParams,
  requestSignal?: AbortSignal,
): Promise<SimiResult> {
  const key = buildCacheKey(params)
  const cached = cache.get(key)
  if (cached && Date.now() - cached.time < CACHE_TTL) {
    return cached.data
  }

  const existingInflight = requestSignal ? undefined : inflight.get(key)
  if (existingInflight) {
    return existingInflight
  }

  const opId = OPERATION_ID[params.mode]
  const page = Math.max(1, params.page || 1)
  const perPage = params.perPage || 12
  const cityId = params.cityId || 0
  const barrioId = params.barrioId || 0
  const typeId = params.typeId || 0
  const valmin = Math.max(0, Math.trunc(Number(params.valmin) || 0))
  const valmax = Math.max(0, Math.trunc(Number(params.valmax) || 0))
  const alcobas = params.bedrooms && params.bedrooms > 0 ? params.bedrooms : 0
  const campo = params.campo || "fecha"
  const precio = params.precio !== undefined ? params.precio : "0"
  const order = params.order || "desc"

  const path = [
    "limite",
    page,
    "total",
    perPage,
    "ciudad",
    cityId,
    "barrio",
    barrioId,
    "tipoInm",
    typeId,
    "tipOper",
    opId,
    "valmin",
    valmin,
    "valmax",
    valmax,
    "campo",
    campo,
    "precio",
    precio,
    "order",
    order,
    "banios",
    0,
    "alcobas",
    alcobas,
    "garajes",
    0,
    "sede",
    0,
    "usuario",
    0,
  ].join("/")

  const promise = (async () => {
    const controller = new AbortController()
    const abortWithRequest = () => controller.abort()
    if (requestSignal?.aborted) controller.abort()
    else
      requestSignal?.addEventListener("abort", abortWithRequest, {
        once: true,
      })
    const timer = setTimeout(() => controller.abort(), 20_000)
    try {
      const res = await fetch(`${SIMI_BASE}/${path}`, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      let decoded: unknown
      try {
        decoded = decodePropertyPayload(text)
      } catch {
        return { items: [], totalItems: 0, totalPages: 1 }
      }

      const data = asPropertyRecord(decoded)
      const rawList = extractPropertyList(decoded)
        .map(asPropertyRecord)
        .filter((item): item is Record<string, unknown> => item !== null)
      if (!data && rawList.length === 0) {
        return { items: [], totalItems: 0, totalPages: 1 }
      }

      const general = asPropertyRecord(data?.datosGrales)
      const totalItems = toNumber(general?.totalInmuebles) || rawList.length
      const totalPages =
        toNumber(general?.fin) || Math.max(1, Math.ceil(totalItems / perPage))

      const result: SimiResult = {
        items: rawList.map((r) => normalizeRaw(r)),
        totalItems,
        totalPages,
      }

      cache.set(key, { time: Date.now(), data: result })
      return result
    } finally {
      clearTimeout(timer)
      requestSignal?.removeEventListener("abort", abortWithRequest)
      if (!requestSignal) inflight.delete(key)
    }
  })()

  if (!requestSignal) inflight.set(key, promise)
  return promise
}

export async function fetchPropertyByCodeCached(
  codeQuery: string,
  m: Mode,
): Promise<Property | null> {
  const clean = codeQuery.trim()
  if (!clean) return null
  const codeToTry = clean.startsWith("679-") ? clean : `679-${clean}`
  const key = `${codeToTry}:${m}`
  const cached = codeCache.get(key) || codeCache.get(codeToTry)
  if (cached && Date.now() - cached.time < CACHE_TTL) {
    return cached.data
  }

  const inDetail = detailCache.get(codeToTry) || detailCache.get(clean)
  if (inDetail && Date.now() - inDetail.time < CACHE_TTL && inDetail.data) {
    const prop = normalizeRaw(inDetail.data)
    codeCache.set(key, { time: Date.now(), data: prop })
    codeCache.set(codeToTry, { time: Date.now(), data: prop })
    return prop
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8_000)
  try {
    const res = await fetch(
      `https://api-crinmo.azurewebsites.net/simi/v2/inmueble/codInmueble/${encodeURIComponent(codeToTry)}`,
      { signal: controller.signal },
    )
    if (!res.ok) return null
    const item = unwrapPropertyRecord(await res.json(), [
      "Inmueble",
      "inmueble",
    ])
    if (
      item &&
      (item.Codigo_Inmueble ||
        item.codinm ||
        item.idInm ||
        item.idInmueble ||
        item.tpinmu ||
        item.Tipo_Inmueble)
    ) {
      const prop = normalizeRaw(item)
      codeCache.set(key, { time: Date.now(), data: prop })
      return prop
    }
  } catch {
  } finally {
    clearTimeout(timer)
  }
  return null
}

const detailCache = new Map<string, { time: number; data: any }>()
const inflightDetail = new Map<string, Promise<any>>()

export async function fetchPropertyDetailCached(id: string): Promise<any> {
  const cleanId = (id || "").trim()
  if (!cleanId) return null
  const codeToTry = cleanId.startsWith("679-") ? cleanId : `679-${cleanId}`

  const cached = detailCache.get(codeToTry) || detailCache.get(cleanId)
  if (cached && Date.now() - cached.time < CACHE_TTL) {
    return cached.data
  }

  const existingInflight = inflightDetail.get(codeToTry)
  if (existingInflight) {
    return existingInflight
  }

  const promise = (async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12_000)
    try {
      const resDetalle = await fetch(
        `https://api-crinmo.azurewebsites.net/simi/v2/inmueble/codInmueble/${encodeURIComponent(codeToTry)}`,
        { signal: controller.signal },
      )
      if (resDetalle.ok) {
        const item = unwrapPropertyRecord(await resDetalle.json(), [
          "Inmueble",
          "inmueble",
          "data",
        ])
        if (item) {
          detailCache.set(codeToTry, { time: Date.now(), data: item })
          detailCache.set(cleanId, { time: Date.now(), data: item })
          return item
        }
      }
    } catch {
      return null
    } finally {
      clearTimeout(timer)
      inflightDetail.delete(codeToTry)
    }
    return null
  })()

  inflightDetail.set(codeToTry, promise)
  return promise
}

// Background prewarm default views
fetchSimiPropertiesCached({ mode: "rent", page: 1, perPage: 12 }).catch(
  () => {},
)
fetchSimiPropertiesCached({ mode: "sale", page: 1, perPage: 12 }).catch(
  () => {},
)
