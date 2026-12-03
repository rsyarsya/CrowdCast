import { getLiveStatus, MonitoringApiError } from "@/lib/monitoring";

const responseOptions = { headers: { "Cache-Control": "no-store" } };

/** Tells the video panel whether the worker still sends frames for a camera. */
export async function GET(request: Request) {
  const camera = new URL(request.url).searchParams.get("camera")?.trim();
  if (!camera) {
    return Response.json({ error: "invalid_camera" }, { ...responseOptions, status: 400 });
  }

  try {
    return Response.json(await getLiveStatus(camera), responseOptions);
  } catch (error) {
    if (error instanceof MonitoringApiError) {
      if (error.code === "unauthorized") {
        return Response.json({ error: "unauthorized" }, { ...responseOptions, status: 401 });
      }
      // The worker has not sent anything since the backend started.
      if (error.status === 404 && error.code !== "camera_not_found") {
        return Response.json({ is_stale: true }, responseOptions);
      }
    }
    return Response.json({ error: "live_unavailable" }, { ...responseOptions, status: 502 });
  }
}
