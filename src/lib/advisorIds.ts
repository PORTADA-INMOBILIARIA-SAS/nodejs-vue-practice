interface AdvisorVisitRedirectOptions {
  baseUrl?: string
  propertyId: string
  branchId?: string
  ccAcquisition: string
  search: string
}

export async function getAdvisorVisitRedirectUrl({
  baseUrl,
  propertyId,
  branchId,
  ccAcquisition,
  search,
}: AdvisorVisitRedirectOptions): Promise<string> {
  let advisorIds: { acquisition_id?: string; internal_id?: string } = {}

  if (baseUrl) {
    try {
      const apiUrl = new URL(
        "inmuebles/backend/api/publics/advisor_ids.php",
        `${baseUrl.replace(/\/+$/, "")}/`,
      )
      apiUrl.searchParams.set("cc_acquisition", ccAcquisition)
      apiUrl.searchParams.set("cog_simi", propertyId)
      const response = await fetch(apiUrl, {
        signal: AbortSignal.timeout(10000),
      })
      if (response.ok) {
        const payload: any = await response.json()
        const record = Array.isArray(payload) ? payload[0] : payload
        advisorIds = {
          acquisition_id: record?.acquisition_id
            ? String(record.acquisition_id)
            : undefined,
          internal_id: record?.internal_id
            ? String(record.internal_id)
            : undefined,
        }
      }
    } catch (error) {
      console.error("[advisor-ids] No se pudieron consultar los IDs", error)
    }
  }

  const segments = ["property", encodeURIComponent(propertyId)]
  if (branchId) segments.push("branch_id", encodeURIComponent(branchId))
  if (advisorIds.acquisition_id)
    segments.push(
      "acquisition_id",
      encodeURIComponent(advisorIds.acquisition_id),
    )
  if (advisorIds.internal_id)
    segments.push("internal_id", encodeURIComponent(advisorIds.internal_id))
  segments.push("visit")
  return `/${segments.join("/")}${search}`
}
