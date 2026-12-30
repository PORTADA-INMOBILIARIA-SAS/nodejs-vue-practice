import type { APIRoute } from "astro"

export const prerender = false

const MAX_FILE_SIZE = 10 * 1024 * 1024
const REQUIRED_FIELDS = [
  "nombre",
  "cedula",
  "correo",
  "departamento",
  "ciudad",
  "traslado",
]

export const POST: APIRoute = async ({ request }) => {
  const baseUrl = import.meta.env.CRINMO_BASE_URL
  const token = import.meta.env.API_JWT_TOKEN

  if (!baseUrl || !token) {
    return Response.json(
      {
        error: "Falta configurar la conexión segura con Crinmo en el servidor.",
      },
      { status: 503 },
    )
  }

  if (!request.headers.get("content-type")?.includes("multipart/form-data")) {
    return Response.json(
      { error: "El formulario debe enviarse como multipart/form-data." },
      { status: 415 },
    )
  }

  let incoming: FormData
  try {
    incoming = await request.formData()
  } catch {
    return Response.json(
      { error: "No se pudo leer el formulario." },
      { status: 400 },
    )
  }

  for (const field of REQUIRED_FIELDS) {
    if (!String(incoming.get(field) ?? "").trim()) {
      return Response.json(
        { error: "Completa todos los campos obligatorios." },
        { status: 400 },
      )
    }
  }

  const email = String(incoming.get("correo") ?? "").trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json(
      { error: "Ingresa un correo electrónico válido." },
      { status: 400 },
    )
  }

  const cedula = String(incoming.get("cedula") ?? "").trim()
  const telefono = String(incoming.get("telefono") ?? "").trim()
  if (!/^\d+$/.test(cedula) || (telefono && !/^\d+$/.test(telefono))) {
    return Response.json(
      { error: "La cédula y el teléfono solo pueden contener números." },
      { status: 400 },
    )
  }

  const resume = incoming.get("hoja_de_vida")
  if (!(resume instanceof File) || resume.size === 0) {
    return Response.json(
      { error: "Adjunta tu hoja de vida en formato PDF." },
      { status: 400 },
    )
  }
  if (
    resume.size > MAX_FILE_SIZE ||
    (resume.type && resume.type !== "application/pdf") ||
    !resume.name.toLowerCase().endsWith(".pdf")
  ) {
    return Response.json(
      { error: "La hoja de vida debe ser un PDF de máximo 10 MB." },
      { status: 400 },
    )
  }

  const field = (key: string) => String(incoming.get(key) ?? "").trim()
  const outgoing = new FormData()
  outgoing.append("name", field("nombre"))
  outgoing.append("identification", field("cedula"))
  outgoing.append("email", email)
  outgoing.append("phone", field("telefono"))
  outgoing.append("department", field("departamento"))
  outgoing.append("city", field("ciudad"))
  outgoing.append("locality", field("localidad"))
  outgoing.append("relocation_available", field("traslado"))
  outgoing.append("pdf", resume, resume.name)

  const endpoint = new URL(
    "api/requests/index.php?request=send-email",
    `${baseUrl.replace(/\/+$/, "")}/`,
  )

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: outgoing,
      signal: AbortSignal.timeout(30000),
    })

    if (!response.ok) {
      console.error("[send-application] Crinmo respondió con error", {
        status: response.status,
      })
      const errorMessage =
        response.status === 401 || response.status === 403
          ? "Crinmo rechazó la autenticación. Revisa API_JWT_TOKEN."
          : response.status === 404
            ? "Crinmo no encontró el endpoint. Revisa CRINMO_BASE_URL."
            : response.status === 413
              ? "Crinmo rechazó el archivo por su tamaño."
              : `Crinmo respondió con HTTP ${response.status}.`
      return Response.json({ error: errorMessage }, { status: 502 })
    }

    return Response.json({ ok: true })
  } catch (error) {
    console.error(
      "[send-application] No fue posible conectar con Crinmo",
      error,
    )
    return Response.json(
      { error: "No fue posible conectar con Crinmo. Inténtalo de nuevo." },
      { status: 502 },
    )
  }
}
