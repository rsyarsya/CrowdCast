import { afterEach, describe, expect, it, vi } from "vitest";
import { apiBaseUrl } from "@/lib/config";

describe("apiBaseUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("memakai API_INTERNAL_URL di server bila diisi", () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://crowdcast.example.com");
    vi.stubEnv("API_INTERNAL_URL", "http://api:8000/");

    expect(apiBaseUrl()).toBe("http://api:8000");
  });

  it("memakai URL publik di server tanpa API_INTERNAL_URL", () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://crowdcast.example.com/");
    vi.stubEnv("API_INTERNAL_URL", "");

    expect(apiBaseUrl()).toBe("https://crowdcast.example.com");
  });

  it("memakai URL publik di browser walau API_INTERNAL_URL diisi", () => {
    vi.stubGlobal("window", {});
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://crowdcast.example.com");
    vi.stubEnv("API_INTERNAL_URL", "http://api:8000");

    expect(apiBaseUrl()).toBe("https://crowdcast.example.com");
  });
});
