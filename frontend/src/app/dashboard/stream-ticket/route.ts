import { getStreamTicket, MonitoringApiError } from "@/lib/monitoring";

const responseOptions = { headers: { "Cache-Control": "no-store" } };

/** The session token is an httpOnly cookie, so the browser gets stream tickets here. */
export async function POST(request: Request) {
  const camera = new URL(request.url).searchParams.get("camera")?.trim();
  if (!camera) {
    return Response.json({ error: "invalid_camera" }, { ...responseOptions, status: 400 });
  }

  try {
    return Response.json(await getStreamTicket(camera), responseOptions);
  } catch (error) {
    const code = error instanceof MonitoringApiError ? error.code : "unexpected_response";
    const status = code === "unauthorized" ? 401 : code === "camera_not_found" ? 404 : 502;
    return Response.json({ error: code }, { ...responseOptions, status });
  }
}
