import type { APIRoute } from "astro"

export const prerender = false

export const GET: APIRoute = async () => {
  const base = import.meta.env.CRINMO_BASE_URL
  if (!base) {
    return Response.json(
      { error: "CRINMO no está configurado." },
      { status: 503 },
    )
  }

  try {
    const url = new URL(
      "inmuebles/publics/document_types.php",
      `${base.replace(/\/+$/, "")}/`,
    )
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!response.ok) throw new Error("CRINMO no respondió correctamente")
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    })
  } catch {
    return Response.json(
      { error: "No fue posible consultar los tipos de documento." },
      { status: 503 },
    )
  }
}
