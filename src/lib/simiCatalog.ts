type CatalogItem = { id: number; name: string }
const cache = new Map<string, { expires: number; items: CatalogItem[] }>()
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()

async function getCatalog(
  path: string,
  idField: string,
  nameField: string,
): Promise<CatalogItem[]> {
  const cached = cache.get(path)
  if (cached && cached.expires > Date.now()) return cached.items
  const token = import.meta.env.SECRET_SIMI_API_KEY
  if (!token) throw new Error("No se configuró el token de SIMI")
  const response = await fetch(
    `https://simi-api.com/ApiSimiweb/response/v2/${path}`,
    {
      headers: { Authorization: `Basic ${btoa(`Authorization:${token}`)}` },
    },
  )
  if (!response.ok) throw new Error("No se pudo consultar el catálogo de SIMI")
  const data: unknown = await response.json()
  if (!Array.isArray(data))
    throw new Error("SIMI no devolvió un catálogo válido")
  const items = data.flatMap((item: Record<string, unknown>) => {
    const id = Number(item[idField])
    const name = item[nameField]
    return Number.isSafeInteger(id) && id > 0 && typeof name === "string"
      ? [{ id, name }]
      : []
  })
  cache.set(path, { expires: Date.now() + 5 * 60 * 1000, items })
  return items
}

export async function resolveSimiFilters(
  city: string,
  neighborhood: string,
  neighborhoodId: number,
  type: string,
  cityId: number = 0,
) {
  const parts = city
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
  const cityName = parts.at(-1) ?? ""
  const barrioName = neighborhood || (parts.length > 1 ? parts[0] : "")
  const cities = cityName
    ? await getCatalog("ciudad/idDepartamento/0", "id", "nombre")
    : []
  const selectedCity =
    cities.find(
      (item) =>
        item.id === cityId && normalize(item.name) === normalize(cityName),
    ) ?? cities.find((item) => normalize(item.name) === normalize(cityName))
  const barrios =
    selectedCity && barrioName
      ? await getCatalog(`barrios/idCiudad/${selectedCity.id}/`, "id", "nombre")
      : []
  const selectedBarrio =
    barrios.find(
      (item) =>
        item.id === neighborhoodId &&
        normalize(item.name) === normalize(barrioName),
    ) ?? barrios.find((item) => normalize(item.name) === normalize(barrioName))
  const types = type
    ? await getCatalog("tipoInmuebles/unique/1", "idTipoInm", "Nombre")
    : []
  const selectedType = types.find(
    (item) => normalize(item.name) === normalize(type),
  )
  return {
    cityId: selectedCity?.id ?? 0,
    barrioId: selectedBarrio?.id ?? 0,
    typeId: selectedType?.id ?? 0,
    unresolved: Boolean(
      (cityName && !selectedCity) || (barrioName && !selectedBarrio),
    ),
  }
}
