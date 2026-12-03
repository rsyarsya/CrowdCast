import { defaultCameraId, getMonitoringTrend, MonitoringApiError } from "@/lib/monitoring";

const responseOptions = { headers: { "Cache-Control": "no-store" } };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const hours = params.get("hours");
  const camera = params.get("camera")?.trim() || defaultCameraId();
  const lastMeasurement = Date.parse(params.get("end") ?? "");
  const start = new Date(lastMeasurement - Number(hours) * 3_600_000);
  // The backend summary has an exclusive upper bound. Include the last reading.
  const end = new Date(lastMeasurement + 1);
  if ((hours !== "1" && hours !== "24") ||
    !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    return Response.json({ error: "invalid_range" }, { ...responseOptions, status: 400 });
  }

  try {
    // The monitoring client uses the current session and the backend checks access.
    const points = await getMonitoringTrend(camera, {
      start: start.toISOString(),
      end: end.toISOString(),
      bucket: hours === "1" ? "5m" : "15m",
    });
    return Response.json(points, responseOptions);
  } catch (error) {
    const unauthorized = error instanceof MonitoringApiError && error.code === "unauthorized";
    return Response.json(
      { error: unauthorized ? "unauthorized" : "history_unavailable" },
      { ...responseOptions, status: unauthorized ? 401 : 502 },
    );
  }
}
