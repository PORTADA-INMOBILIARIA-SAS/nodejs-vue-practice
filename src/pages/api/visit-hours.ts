import type { APIRoute } from "astro"

export const prerender = false

export const GET: APIRoute = async () => {
  const base = import.meta.env.CRINMO_BASE_URL
  if (!base) {
    return Response.json(
      { error: "La agenda no está configurada." },
      { status: 503 },
    )
  }

  try {
    const url = new URL(
      "api/requests/index.php",
      `${base.replace(/\/+$/, "")}/`,
    )
    url.searchParams.set("request", "business-hours")
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!response.ok) throw new Error("CRINMO no respondió correctamente")
    const hours = await response.json()
    return Response.json(hours, { headers: { "Cache-Control": "no-store" } })
  } catch {
    return Response.json(
      { error: "No fue posible consultar el horario de atención." },
      { status: 503 },
    )
  }
}
