// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import CameraInfo from "@/components/CameraInfo";
import CrowdStatusCard from "@/components/CrowdStatusCard";
import PeopleCountCard from "@/components/PeopleCountCard";
import DashboardMessage from "@/components/DashboardMessage";
import DashboardShell from "@/components/DashboardShell";
import PredictionCard from "@/components/PredictionCard";
import VideoPanel from "@/components/VideoPanel";
import { MOCK_PREDICTIONS } from "@/lib/monitoring/mock";

afterEach(() => {
  cleanup();
});

describe("presentational components", () => {
  it("VideoPanel identifies the unavailable preview in visible text", () => {
    render(<VideoPanel cameraId="CAM-01" location="Lobi Gedung A" />);

    expect(screen.getByRole("heading", { name: "Pratinjau kamera" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Pratinjau kamera" }))
      .getByText("Pratinjau belum tersedia")).toBeTruthy();
  });

  it("PeopleCountCard presents zero as a valid measurement", () => {
    render(<PeopleCountCard people_count={0} />);

    expect(screen.getByText("0")).toBeTruthy();
    expect(screen.getByText("orang")).toBeTruthy();
  });

  it("CrowdStatusCard renders the status text and its aria-label", () => {
    render(<CrowdStatusCard crowd_status="Ramai" />);

    expect(screen.getByText("Ramai")).toBeTruthy();
    expect(screen.getByLabelText("Status keramaian: Ramai")).toBeTruthy();
  });

  it("CameraInfo shows the camera identity and observation time in WIB", () => {
    render(
      <CameraInfo
        camera_id="CAM-01"
        location="Lobi Gedung A"
        timestamp="2026-09-23T03:02:00Z"
      />,
    );

    expect(screen.getByText("CAM-01")).toBeTruthy();
    expect(screen.getByText("Lobi Gedung A")).toBeTruthy();
    expect(screen.getByText("Terakhir diukur")).toBeTruthy();
    const time = screen.getByText(/10[.:]02 WIB/);
    expect(time.getAttribute("datetime")).toBe("2026-09-23T03:02:00Z");
  });

  it("PredictionCard lists every horizon and labels simulated values", () => {
    render(<PredictionCard predictions={MOCK_PREDICTIONS} />);

    expect(screen.getByText("simulasi")).toBeTruthy();
    expect(screen.getByText("+5 menit")).toBeTruthy();
    expect(screen.getByText("+15 menit")).toBeTruthy();
    expect(screen.getByText("+30 menit")).toBeTruthy();
  });

  it("PredictionCard hides the simulasi label for model predictions", () => {
    const predictions = MOCK_PREDICTIONS.map((p) => ({
      ...p,
      model_name: "moving_average",
      is_simulation: false,
    }));
    render(<PredictionCard predictions={predictions} />);

    expect(screen.queryByText("simulasi")).toBeNull();
  });

  it("PredictionCard labels only simulated horizons when predictions are mixed", () => {
    const [five, fifteen, thirty] = MOCK_PREDICTIONS;
    render(
      <PredictionCard predictions={[five, { ...fifteen, is_simulation: false }, thirty]} />,
    );

    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText("simulasi")).toBeTruthy();
    expect(within(rows[1]).queryByText("simulasi")).toBeNull();
    expect(within(rows[2]).getByText("simulasi")).toBeTruthy();
    expect(screen.getAllByText("simulasi")).toHaveLength(2);
  });

  it("PredictionCard shows an empty state without predictions", () => {
    render(<PredictionCard predictions={[]} />);

    expect(screen.getByText("Belum ada prediksi.")).toBeTruthy();
  });

  it("DashboardMessage explains a missing camera", () => {
    render(<DashboardMessage code="camera_not_found" cameraId="CAM-09" />);

    expect(screen.getByRole("alert").textContent).toContain(
      "Kamera CAM-09 tidak ditemukan.",
    );
  });

  it("DashboardShell shows the user and a logout button when logged in", () => {
    render(
      <DashboardShell user={{ name: "Budi", role: "operator" }}>
        <p>isi</p>
      </DashboardShell>,
    );

    expect(screen.getByText("Budi · Operator")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keluar" })).toBeTruthy();
  });

  it("DashboardShell hides the session area without a user", () => {
    render(
      <DashboardShell>
        <p>isi</p>
      </DashboardShell>,
    );

    expect(screen.queryByRole("button", { name: "Keluar" })).toBeNull();
  });
});
