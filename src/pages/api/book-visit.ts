import type { APIRoute } from "astro"
import { fetchPropertyDetailCached } from "../../lib/simiApi"
import { detectPropertyOperation } from "../../lib/propertyDetail"

export const prerender = false

export const POST: APIRoute = async ({ request }) => {
  const base = import.meta.env.CRINMO_BASE_URL
  if (!base)
    return Response.json(
      { error: "La agenda no está configurada." },
      { status: 503 },
    )
  let stage = "validar solicitud"
  let upstreamStatus: number | undefined
  let upstreamContentType: string | null = null
  try {
    const body = await request.json()
    const { code, date, time, name, phone, countryCode } = body
    if (
      typeof code !== "string" ||
      !/^[\w-]{1,40}$/.test(code) ||
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof time !== "string" ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 150 ||
      typeof phone !== "string" ||
      !/^\d{8,15}$/.test(phone) ||
      typeof countryCode !== "string" ||
      !/^\d{1,4}$/.test(countryCode)
    ) {
      return Response.json(
        { error: "Revisa los datos de la visita." },
        { status: 400 },
      )
    }
    stage = "consultar inmueble"
    const property = await fetchPropertyDetailCached(code)
    const branch = Number(
      property?.id_sede ??
        property?.idSede ??
        property?.IdSede ??
        property?.sede,
    )
    const operation = detectPropertyOperation(property)
    if (
      !property ||
      !Number.isInteger(branch) ||
      branch <= 0 ||
      operation === "unknown"
    ) {
      return Response.json(
        {
          error:
            "No fue posible identificar la sede o gestión de este inmueble. Contacta a un asesor.",
        },
        { status: 422 },
      )
    }
    const propertyCode = String(
      property.idInm ?? property.Codigo_Inmueble ?? code,
    )
    const propertyStatus = property.idEstadoInmueble ?? property.idEstado
    if (propertyStatus != null && String(propertyStatus) !== "2") {
      return Response.json(
        { error: "Este inmueble ya no está disponible para visitas." },
        { status: 422 },
      )
    }
    const url = new URL(
      "api/requests/index.php",
      `${base.replace(/\/+$/, "")}/`,
    )
    const call = async (action: string, data: object) => {
      stage = action
      upstreamStatus = undefined
      upstreamContentType = null
      url.searchParams.set("request", action)
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(15000),
      })
      upstreamStatus = response.status
      upstreamContentType = response.headers.get("content-type")
      const body = await response.text()
      let result: any
      try {
        result = JSON.parse(body)
      } catch (error) {
        const trimmed = body.trimStart()
        console.error("[book-visit] JSON inválido del backend", {
          stage,
          status: response.status,
          contentType: upstreamContentType,
          length: body.length,
          firstCharacter: trimmed.charAt(0) || "(vacío)",
          looksLikeHtml: /^<(?:!doctype\s+html|html|br|b)\b/i.test(trimmed),
          containsPhpError:
            /(?:PHP\s+)?(?:Warning|Notice|Fatal error|Parse error|Deprecated)\s*:/i.test(
              body,
            ),
          hasByteOrderMark: body.startsWith("\uFEFF"),
        })
        throw error
      }
      return { response, result }
    }
    const person = await call("create-person", {
      full_name: name.trim(),
      mobile_phone: phone,
      country_code: `+${countryCode}`,
      origin: "web",
    })
    if (!person.response.ok || !person.result.id) {
      console.error("[book-visit] Respuesta inesperada", {
        stage,
        status: person.response.status,
        contentType: upstreamContentType,
      })
      return Response.json(
        { error: "No fue posible registrar tus datos. Inténtalo nuevamente." },
        { status: 502 },
      )
    }
    const visit = await call("book-visit", {
      client_id: person.result.id,
      simi_code: propertyCode,
      visit_type: "property_visit",
      visit_date: date,
      start_time: time,
      branch_id: branch,
      department: operation === "sale" ? 4 : 5,
      origin: "web",
    })
    if (!visit.response.ok || !visit.result.success) {
      console.error("[book-visit] Respuesta inesperada", {
        stage,
        status: visit.response.status,
        contentType: upstreamContentType,
      })
      return Response.json(
        {
          error:
            visit.response.status === 422 &&
            typeof visit.result.error === "string"
              ? visit.result.error
              : "No fue posible registrar la visita.",
        },
        { status: visit.response.status === 422 ? 422 : 502 },
      )
    }
    return Response.json({
      success: true,
      visit_id: visit.result.visit_id,
      assigned: visit.result.assigned,
    })
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined
    console.error("[book-visit] Error al procesar la solicitud", {
      stage,
      status: upstreamStatus,
      contentType: upstreamContentType,
      errorName: error instanceof Error ? error.name : typeof error,
      causeCode:
        typeof cause === "object" && cause !== null && "code" in cause
          ? cause.code
          : undefined,
    })
    return Response.json(
      {
        error:
          "No se pudo confirmar el resultado. Antes de volver a intentarlo, contacta a un asesor para evitar citas duplicadas.",
      },
      { status: 502 },
    )
  }
}
