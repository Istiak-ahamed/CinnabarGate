import { describe, expect, it } from "vitest";
import { DEFAULT_HOST, DEFAULT_PORT, loadConfig } from "../src/core/config.js";

describe("loadConfig", () => {
  it("loads safe localhost-first defaults", () => {
    const config = loadConfig({});
    expect(config.host).toBe(DEFAULT_HOST);
    expect(config.port).toBe(DEFAULT_PORT);
    expect(config.logLevel).toBe("info");
    expect(config.databasePath).toBe("./data/cinnabargate.db");
    expect(config.corsOrigin).toBe("http://127.0.0.1:4100");
  });

  it("applies environment overrides", () => {
    const config = loadConfig({
      HOST: "127.0.0.1",
      PORT: "4250",
      LOG_LEVEL: "debug",
      DATA_DIR: "./custom-data",
      DATABASE_PATH: "./custom-data/gw.db",
    });
    expect(config.port).toBe(4250);
    expect(config.logLevel).toBe("debug");
    expect(config.dataDir).toBe("./custom-data");
    expect(config.corsOrigin).toBe("http://127.0.0.1:4250");
  });

  it("rejects invalid port numbers", () => {
    expect(() => loadConfig({ PORT: "0" })).toThrow();
    expect(() => loadConfig({ PORT: "70000" })).toThrow();
    expect(() => loadConfig({ PORT: "not-a-port" })).toThrow();
  });
});
