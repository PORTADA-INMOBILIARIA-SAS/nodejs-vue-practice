import { deduplicatePropertyCopies, toNumber } from "./propertyCatalog"
import type { Mode, Property } from "./propertyCatalog"
import { resolveSimiFilters } from "./simiCatalog"
import {
  fetchSimiPropertiesCached as fetchSimiProperties,
  fetchPropertyByCodeCached as fetchPropertyByCode,
} from "./simiApi"
import { normalizeText, resolvePropertyCoordinates } from "./coordinates"
import { resolveCostCenter } from "./costCenterService"

export const PAGE_SIZE = 12

export const BEDROOM_OPTIONS = [
  { value: "", label: "Cualquiera" },
  { value: "1", label: "1" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
  { value: "5", label: "5 o más" },
]

export const SORT_OPTIONS = [
  { value: "recommended", label: "Recomendados" },
  { value: "price_asc", label: "Menor precio" },
  { value: "area_desc", label: "Mayor área" },
]

const sortProperties = (list: Property[], sort: string) =>
  sort === "price_asc"
    ? [...list].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))
    : sort === "area_desc"
      ? [...list].sort((a, b) => (b.area ?? 0) - (a.area ?? 0))
      : sortWithPhotosFirst(list)

const currency = new Intl.NumberFormat("es-CO")

const sortWithPhotosFirst = (list: Property[]) =>
  [...list].sort((a, b) => {
    const aHas = a.photo ? 1 : 0
    const bHas = b.photo ? 1 : 0
    return bHas - aHas
  })

export async function getSearchResults(
  query: URLSearchParams,
  isMapView: boolean = false,
  requestSignal?: AbortSignal,
) {
  const read = (name: string, legacyName: string) =>
    query.get(name) ?? query.get(legacyName) ?? ""

  const rawMode = read("mode", "modalidad")
  const mode: Mode = rawMode === "sale" || rawMode === "venta" ? "sale" : "rent"
  const selectedCity = read("city", "ciudad").trim()
  const neighborhood = query.get("barrio")?.trim() ?? ""
  const city = neighborhood
    ? [neighborhood, selectedCity].filter(Boolean).join(", ")
    : selectedCity
  const propertyType = read("type", "tipo").trim()
  const valmax = toNumber(query.get("valmax") ?? read("budget", "presupuesto"))
  const valmin = toNumber(query.get("valmin") ?? query.get("minBudget"))
  const code = read("code", "codigo").trim()
  const bedrooms = Math.min(9, toNumber(query.get("bedrooms")))
  const sort = query.get("sort") ?? "recommended"
  const favoriteCodes = (query.get("favorites") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
  const requestedPage = Math.max(1, toNumber(query.get("page")) || 1)

  const apiOrder =
    sort === "price_asc"
      ? { campo: "precio", order: "asc", precio: "1" }
      : sort === "area_desc"
        ? { campo: "area", order: "desc", precio: "0" }
        : sort === "price_desc"
          ? { campo: "precio", order: "desc", precio: "1" }
          : { campo: "fecha", order: "desc", precio: "0" }

  let visible: Property[] = []
  let total = 0
  let totalPages = 1
  let currentPage = requestedPage
  let loadFailed = false
  let resolvedFilters = { cityId: 0, barrioId: 0, typeId: 0, unresolved: false }

  try {
    if (favoriteCodes.length > 0) {
      const validCodes = favoriteCodes.filter((c) => c && c !== "all")
      if (validCodes.length > 0) {
        const fetched = await Promise.all(
          validCodes.map((c) => fetchPropertyByCode(c, mode)),
        )
        const all = fetched.filter((p): p is Property => Boolean(p))
        total = all.length
        totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
        currentPage = Math.min(requestedPage, totalPages)
        visible = sortWithPhotosFirst(
          all.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
        )
      }
    } else if (code) {
      const found = await fetchPropertyByCode(code, mode)
      if (found) {
        visible = [found]
        total = 1
      }
    } else {
      resolvedFilters = await resolveSimiFilters(
        selectedCity,
        neighborhood,
        Number(query.get("barrioId")),
        propertyType,
        Number(query.get("cityId")),
      )
      const loc = resolvedFilters
      const typeId = loc.typeId
      const hasUnresolvedText = loc.unresolved
      if (!hasUnresolvedText) {
        const params = {
          mode,
          page: 1,
          perPage: PAGE_SIZE,
          cityId: loc.cityId,
          barrioId: loc.barrioId,
          typeId,
          valmax,
          valmin,
          bedrooms,
          campo: apiOrder.campo,
          precio: apiOrder.precio,
          order: apiOrder.order,
        }
        const firstPage = await fetchSimiProperties(params, requestSignal)
        const rawItems = [...firstPage.items]
        let uniqueItems = deduplicatePropertyCopies(rawItems)
        let rawPage = 2

        while (
          uniqueItems.length < requestedPage * PAGE_SIZE &&
          rawPage <= firstPage.totalPages
        ) {
          const nextPage = await fetchSimiProperties(
            { ...params, page: rawPage },
            requestSignal,
          )
          rawItems.push(...nextPage.items)
          uniqueItems = deduplicatePropertyCopies(rawItems)
          rawPage += 1
        }

        const start = (requestedPage - 1) * PAGE_SIZE
        const orderedItems =
          sort === "recommended"
            ? sortWithPhotosFirst(uniqueItems)
            : uniqueItems
        visible = orderedItems.slice(start, start + PAGE_SIZE)
        total = Math.max(
          uniqueItems.length,
          firstPage.totalItems - (rawItems.length - uniqueItems.length),
        )
        totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
        currentPage = Math.min(requestedPage, totalPages)
      } else {
        const params = {
          mode,
          page: 1,
          perPage: 100,
          cityId: loc.cityId,
          barrioId: loc.barrioId,
          typeId,
          valmax,
          valmin,
          bedrooms,
        }
        const result = await fetchSimiProperties(params, requestSignal)
        const remaining = await Promise.all(
          Array.from(
            { length: Math.max(0, Math.min(result.totalPages, 3) - 1) },
            (_, i) =>
              fetchSimiProperties({ ...params, page: i + 2 }, requestSignal),
          ),
        )

        const placeTerms = normalizeText(city)
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)

        const filtered = deduplicatePropertyCopies(
          [...result.items, ...remaining.flatMap((page) => page.items)].filter(
            (p) => {
              if (hasUnresolvedText) {
                const place = normalizeText(
                  `${p.neighborhood} ${p.city} ${p.zone}`,
                )
                if (placeTerms.some((t) => !place.includes(t))) return false
              }
              if (
                propertyType &&
                normalizeText(p.type) !== normalizeText(propertyType)
              )
                return false
              if (valmax > 0 && (p.price === null || p.price > valmax))
                return false
              if (valmin > 0 && (p.price === null || p.price < valmin))
                return false
              return true
            },
          ),
        )

        total = filtered.length
        totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
        currentPage = Math.min(requestedPage, totalPages)
        visible = sortProperties(filtered, sort).slice(
          (currentPage - 1) * PAGE_SIZE,
          currentPage * PAGE_SIZE,
        )
      }
    }
  } catch (e) {
    console.error("Error al cargar inmuebles:", e)
    loadFailed = true
  }

  // Carga para los mapas (solo si la vista actual es mapa, para no ralentizar la lista normal)
  let allItemsForMap: Property[] = visible
  try {
    if (isMapView && !favoriteCodes.length && !code) {
      const loc = resolvedFilters
      const typeId = loc.typeId
      const hasUnresolvedText = loc.unresolved

      async function fetchAllPagesForCity(cityId: number): Promise<Property[]> {
        const baseParams = {
          mode,
          page: 1,
          perPage: 100,
          cityId,
          barrioId: cityId === loc.cityId ? loc.barrioId : 0,
          typeId,
          valmax,
          valmin,
          bedrooms,
          campo: apiOrder.campo,
          precio: apiOrder.precio,
          order: apiOrder.order,
        }
        const first = await fetchSimiProperties(baseParams, requestSignal)
        if (!first || first.items.length === 0) return []

        let items = [...first.items]
        const pages = Math.min(first.totalPages, 3)

        if (pages > 1) {
          const extraPages = Array.from({ length: pages - 1 }, (_, i) => i + 2)
          const extras = await Promise.allSettled(
            extraPages.map((pg) =>
              fetchSimiProperties({ ...baseParams, page: pg }, requestSignal),
            ),
          )
          for (const r of extras) {
            if (r.status === "fulfilled" && r.value.items.length > 0) {
              items = items.concat(r.value.items)
            }
          }
        }
        return items
      }

      const cityResults = await Promise.allSettled([
        fetchAllPagesForCity(loc.cityId),
      ])
      let allItems: Property[] = []
      for (const r of cityResults) {
        if (r.status === "fulfilled") {
          allItems = allItems.concat(r.value)
        }
      }

      allItems = deduplicatePropertyCopies(allItems)

      if (allItems.length > 0) {
        if (hasUnresolvedText || propertyType || valmax > 0 || valmin > 0) {
          const placeTerms = normalizeText(city)
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)

          allItemsForMap = allItems.filter((p) => {
            if (hasUnresolvedText) {
              const place = normalizeText(
                `${p.neighborhood} ${p.city} ${p.zone}`,
              )
              if (placeTerms.some((t) => !place.includes(t))) return false
            }
            if (
              propertyType &&
              normalizeText(p.type) !== normalizeText(propertyType)
            )
              return false
            if (valmax > 0 && (p.price === null || p.price > valmax))
              return false
            if (valmin > 0 && (p.price === null || p.price < valmin))
              return false
            return true
          })
        } else {
          allItemsForMap = allItems
        }
      }
    }
  } catch {
    allItemsForMap = visible
  }

  if (allItemsForMap.length === 0 && visible.length > 0) {
    allItemsForMap = visible
  }

  const propertiesForMap = allItemsForMap.map((p) => {
    const { lat, lng, isRealGps } = resolvePropertyCoordinates(p)
    return {
      code: p.code,
      branchId: resolveCostCenter(p.seat),
      price: p.price,
      formattedPrice:
        p.price === null ? "Consultar" : `$ ${currency.format(p.price)}`,
      type: p.type,
      city: p.city,
      neighborhood: p.neighborhood,
      photo: p.photo ? p.photo.replace(/=s\d+$/, "=s640") : "",
      lat,
      lng,
      isRealGps,
      mode: p.mode,
    }
  })

  const countLabel =
    favoriteCodes.length > 0
      ? total === 1
        ? "favorito"
        : "favoritos"
      : total === 1
        ? "inmueble"
        : "inmuebles"

  return {
    mode,
    city,
    propertyType,
    valmax,
    valmin,
    code,
    bedrooms,
    sort,
    favoriteCodes,
    requestedPage,
    visible,
    total,
    totalPages,
    currentPage,
    loadFailed,
    allItemsForMap,
    propertiesForMap,
    countLabel,
  }
}
