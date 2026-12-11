export const PLATFORM_NAME = 'Robotics Platform' as const;

export const SERVICE_HEALTH_STATUS = {
  OK: 'ok',
  DEGRADED: 'degraded',
} as const;

export type ServiceHealthStatus =
  (typeof SERVICE_HEALTH_STATUS)[keyof typeof SERVICE_HEALTH_STATUS];

export interface HealthCheckResponse {
  status: ServiceHealthStatus;
  service: string;
  timestamp: string;
}
