import type { DatabaseConnectionState } from "../../database/mongoose.js";

export type HealthStatus = "healthy" | "degraded" | "unhealthy";

export type HealthPayload = {
  success: boolean;
  service: "highrev-backend";
  status: HealthStatus;
  database: DatabaseConnectionState;
  timestamp: string;
};

export type HealthServiceDeps = {
  getDatabaseStatus: () => DatabaseConnectionState;
};

export function buildHealthResponse(deps: HealthServiceDeps): {
  payload: HealthPayload;
  httpStatus: number;
} {
  const database = deps.getDatabaseStatus();
  const timestamp = new Date().toISOString();

  if (database === "connected") {
    return {
      httpStatus: 200,
      payload: {
        success: true,
        service: "highrev-backend",
        status: "healthy",
        database,
        timestamp,
      },
    };
  }

  if (database === "connecting") {
    return {
      httpStatus: 503,
      payload: {
        success: false,
        service: "highrev-backend",
        status: "degraded",
        database,
        timestamp,
      },
    };
  }

  return {
    httpStatus: 503,
    payload: {
      success: false,
      service: "highrev-backend",
      status: "unhealthy",
      database,
      timestamp,
    },
  };
}