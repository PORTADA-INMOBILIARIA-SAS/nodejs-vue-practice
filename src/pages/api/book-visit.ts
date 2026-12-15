import type { APIRoute } from "astro"
import { fetchPropertyDetailCached } from "../../lib/simiApi"
import { VisitService } from "../../services/VisitService"

export const prerender = false

export const POST: APIRoute = ({ request }) => {
  const base = import.meta.env.CRINMO_BASE_URL
  if (!base) {
    return Response.json(
      { error: "La agenda no está configurada." },
      { status: 503 },
    )
  }

  const call = async (action: string, data: object) => {
    const url = new URL(
      "api/requests/index.php",
      `${base.replace(/\/+$/, "")}/`,
    )
    url.searchParams.set("request", action)
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    })
    const body = await response.text()
    try {
      return { response, result: JSON.parse(body) }
    } catch (error) {
      console.error("[book-visit] JSON inválido del backend", {
        stage: action,
        status: response.status,
        contentType: response.headers.get("content-type"),
        length: body.length,
      })
      throw error
    }
  }

  return new VisitService(call, fetchPropertyDetailCached).bookVisit(request)
}
