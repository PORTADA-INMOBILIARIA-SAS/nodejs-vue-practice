import { detectPropertyOperation } from "../lib/propertyDetail"

export class VisitService {
  constructor(
    private readonly call: (
      action: string,
      data: object,
    ) => Promise<{ response: Response; result: any }>,
    private readonly getProperty: (code: string) => Promise<any>,
    private readonly resolveAdvisorIds: (
      ccAcquisition: string,
      propertyId: string,
    ) => Promise<{ acquisition_id?: string; internal_id?: string }>,
  ) {}

  async bookVisit(request: Request): Promise<Response> {
    let stage = "validar solicitud"
    try {
      const body = await request.json()
      const {
        code,
        branchId,
        ccAcquisition,
        internalId,
        date,
        time,
        name,
        documentNumber,
        documentType,
        email,
        phone,
        countryCode,
      } = body
      const visitDay =
        typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
          ? new Date(`${date}T12:00:00Z`).getUTCDay()
          : -1
      if (
        typeof code !== "string" ||
        !/^[\w-]{1,40}$/.test(code) ||
        (branchId !== undefined &&
          (typeof branchId !== "string" || !/^\d{1,10}$/.test(branchId))) ||
        (ccAcquisition !== undefined &&
          (typeof ccAcquisition !== "string" ||
            !/^[\w-]{1,80}$/.test(ccAcquisition))) ||
        (internalId !== undefined &&
          (typeof internalId !== "string" ||
            !/^[\w-]{1,80}$/.test(internalId))) ||
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        visitDay === 0 ||
        typeof time !== "string" ||
        !/^(0[8-9]|1[0-6]):00$/.test(time) ||
        (visitDay === 6 && Number(time.slice(0, 2)) >= 12) ||
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 150 ||
        typeof documentNumber !== "string" ||
        !documentNumber.trim() ||
        documentNumber.length > 30 ||
        typeof documentType !== "string" ||
        !documentType.trim() ||
        documentType.length > 40 ||
        typeof email !== "string" ||
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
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
      stage = "create-person"
      const person = await this.call("create-person", {
        full_name: name.trim(),
        document_number: documentNumber.trim(),
        document_type_code: documentType,
        email: email.trim(),
        mobile_phone: phone,
        country_code: `+${countryCode}`,
        origin: "pagina_web",
      })
      if (!person.response.ok || !person.result.id) {
        console.error("[book-visit] Respuesta inesperada", {
          stage,
          status: person.response.status,
        })
        return Response.json(
          {
            error: "No fue posible registrar tus datos. Inténtalo nuevamente.",
          },
          { status: 502 },
        )
      }
      stage = "consultar inmueble"
      const property = await this.getProperty(code)
      const branch = branchId
        ? Number(branchId)
        : Number(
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
      stage = "book-visit"
      const advisorIds = ccAcquisition
        ? await this.resolveAdvisorIds(ccAcquisition, propertyCode)
        : {}
      const startHour = Number(time.slice(0, 2))
      const endTime = `${String(startHour + 1).padStart(2, "0")}:00`
      const visit = await this.call("book-visit", {
        client_id: person.result.id,
        simi_code: propertyCode,
        visit_type: "property_visit",
        visit_date: date,
        start_time: time,
        end_time: endTime,
        branch_id: branch,
        ...(advisorIds.acquisition_id
          ? { acquisition_id: advisorIds.acquisition_id }
          : {}),
        ...(advisorIds.internal_id
          ? { internal_id: advisorIds.internal_id }
          : internalId
            ? { internal_id: internalId }
            : {}),
        department: operation === "sale" ? 4 : 5,
        origin: "pagina_web",
      })
      if (!visit.response.ok || !visit.result.success) {
        console.error("[book-visit] Respuesta inesperada", {
          stage,
          status: visit.response.status,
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
      return Response.json(
        {
          success: true,
          visit_id: visit.result.visit_id,
          assigned: visit.result.assigned,
        },
        { status: visit.response.status === 201 ? 201 : 200 },
      )
    } catch (error) {
      const cause = error instanceof Error ? error.cause : undefined
      console.error("[book-visit] Error al procesar la solicitud", {
        stage,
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
}
