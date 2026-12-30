import type { AppLogger } from '../logger/logger.js';
import type { OrdersService } from '../modules/orders/order.service.js';

export interface ReservationExpiryWorker {
  start(): void;
  stop(): void;
  runOnce(): Promise<string[]>;
}

const DEFAULT_INTERVAL_MS = 60_000;

/**
 * Periodic background worker releasing expired unpaid checkout stock reservations.
 * Overlap-safe and non-crashing; stops cleanly during graceful server shutdown.
 */
export function createReservationExpiryWorker(deps: {
  ordersService: OrdersService;
  logger: AppLogger;
  intervalMs?: number;
}): ReservationExpiryWorker {
  const { ordersService, logger, intervalMs = DEFAULT_INTERVAL_MS } = deps;
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  async function runOnce(): Promise<string[]> {
    if (running) return [];
    running = true;
    try {
      const { expiredOrderIds } =
        await ordersService.releaseExpiredReservations();
      if (expiredOrderIds.length > 0) {
        logger.info(
          { count: expiredOrderIds.length, expiredOrderIds },
          'Released expired unpaid order stock reservations'
        );
      }
      return expiredOrderIds;
    } catch (error) {
      logger.error(
        {
          errorName: error instanceof Error ? error.name : 'Error',
          errorMessage: error instanceof Error ? error.message : String(error),
        },
        'Error running reservation expiry worker tick'
      );
      return [];
    } finally {
      running = false;
    }
  }

  function start(): void {
    if (timer !== null) return;
    timer = setInterval(() => {
      void runOnce();
    }, intervalMs);
    timer.unref();
  }

  function stop(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { start, stop, runOnce };
}
