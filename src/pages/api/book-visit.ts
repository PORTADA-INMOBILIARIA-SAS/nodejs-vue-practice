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
      signal: AbortSignal.timeout(30000),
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

  const resolveAdvisorIds = async (
    ccAcquisition: string,
    propertyId: string,
  ) => {
    const url = new URL(
      "inmuebles/backend/api/publics/advisor_ids.php",
      `${base.replace(/\/+$/, "")}/`,
    )
    url.searchParams.set("cc_acquisition", ccAcquisition)
    url.searchParams.set("cog_simi", propertyId)
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!response.ok) return {}
    const payload: any = await response.json()
    const record = Array.isArray(payload) ? payload[0] : payload
    return {
      acquisition_id: record?.acquisition_id
        ? String(record.acquisition_id)
        : undefined,
      internal_id: record?.internal_id ? String(record.internal_id) : undefined,
    }
  }

  return new VisitService(
    call,
    fetchPropertyDetailCached,
    resolveAdvisorIds,
  ).bookVisit(request)
}
