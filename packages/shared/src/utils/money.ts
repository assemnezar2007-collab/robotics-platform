import { z } from 'zod';

/**
 * V1 platform currency — strictly Egyptian Pounds (EGP), stored as integer piasters.
 */
export const CURRENCY_EGP = 'EGP' as const;

export const MAX_MONEY_PIASTERS = 1_000_000_000; // EGP 10,000,000.00

export const piastersSchema = z
  .number()
  .int('Amount must be an integer in piasters')
  .min(0, 'Amount cannot be negative')
  .max(MAX_MONEY_PIASTERS, 'Amount exceeds maximum allowed bound');

export function egpToPiasters(egp: number): number {
  if (!Number.isFinite(egp) || egp < 0) {
    throw new RangeError('EGP amount must be a non-negative finite number');
  }
  return Math.round(egp * 100);
}

export function piastersToEgp(piasters: number): number {
  if (!Number.isInteger(piasters)) {
    throw new RangeError('Piaster amount must be an integer');
  }
  return piasters / 100;
}
