import type { APIRoute } from "astro"
import {
  asPropertyRecord,
  detectPropertyOperation,
  extractPropertyList,
  readPropertyNumber,
  readPropertyPrice,
} from "../../lib/propertyDetail"

export const GET: APIRoute = async ({ request }) => {
  try {
    const url = new URL(request.url)
    const excluir = url.searchParams.get("excluir") || ""

    const paginaAleatoria = Math.floor(Math.random() * 10) + 1
    // Solicitamos solo 4 inmuebles a la API externa de una página aleatoria para rotar
    const apiUrl = `https://api-crinmo.azurewebsites.net/simi/v2.1.1/filtroInmueble/limite/${paginaAleatoria}/total/4/ciudad/0/barrio/0/tipoInm/0/tipOper/1/valmin/500000/valmax/50000000/campo/fecha/precio/0/order/desc/banios/0/alcobas/0/garajes/0/sede/0/usuario/0`

    const control = new AbortController()
    const timeout = setTimeout(() => control.abort(), 6000)

    let itemsRaw: Record<string, unknown>[] = []
    try {
      const res = await fetch(apiUrl, {
        signal: control.signal,
        headers: { Accept: "application/json" },
      })
      if (res.ok) {
        itemsRaw = extractPropertyList(await res.json())
          .map(asPropertyRecord)
          .filter((item): item is Record<string, unknown> => item !== null)
      }
    } finally {
      clearTimeout(timeout)
    }

    const filtrados = itemsRaw
      .filter((item) => {
        const codigo =
          item?.Codigo_Inmueble || item?.idInm || item?.idInmueble || ""
        return String(codigo) !== String(excluir)
      })
      .slice(0, 3)
      .map((item) => {
        const operation = detectPropertyOperation(item)
        const simVal = readPropertyPrice(item, operation)
        return {
          codigo:
            item.Codigo_Inmueble || item.idInm || item.idInmueble || "N/A",
          tipo: item.Tipo_Inmueble || item.tpinmu || "Inmueble",
          ciudad: item.Ciudad || item.nciudad || "No informada",
          barrio: item.Barrio || item.NombreB || "No informado",
          sede: item.sede || item.Ciudad || item.nciudad || "",
          gestion: item.Gestion || item.gestion || item.NombresGestion || "",
          precio: simVal !== null ? `$ ${simVal.toLocaleString("es-CO")}` : "",
          operation,
          imagen: item.foto1 || item.foto || "",
          area: readPropertyNumber(item, "AreaConstruida", "areaConstruida"),
          hab: readPropertyNumber(item, "Alcobas", "alcobas"),
          banos: readPropertyNumber(item, "banios", "Banos", "banos"),
          parq: readPropertyNumber(item, "garaje", "Garaje", "parqueaderos"),
        }
      })

    return new Response(JSON.stringify(filtrados), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }
}
