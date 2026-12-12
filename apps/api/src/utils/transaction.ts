import mongoose, { type ClientSession, type Connection } from 'mongoose';

export type TransactionOptions = Parameters<
  ClientSession['withTransaction']
>[1];

export interface WithTransactionConfig {
  connection?: Connection;
  transactionOptions?: TransactionOptions;
}

/**
 * Executes a MongoDB multi-document ACID transaction using the official
 * MongoDB driver `session.withTransaction()` retry mechanism (handles
 * TransientTransactionError and UnknownTransactionCommitResult automatically).
 *
 * IMPORTANT:
 * - Callbacks may execute multiple times due to official MongoDB driver retries
 *   on transient errors and MUST be idempotent.
 * - Callbacks MUST NOT manually call `session.commitTransaction()` or
 *   `session.abortTransaction()`; throw an error to abort.
 * - Callbacks MUST perform ONLY MongoDB operations using the provided `session`.
 *   Never send SMTP emails, call Redis, or execute external network I/O inside
 *   `withTransaction()`; commit first, then trigger external side effects.
 */
export async function withTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
  config: WithTransactionConfig = {}
): Promise<T> {
  const connection = config.connection ?? mongoose.connection;

  if (connection.readyState !== 1) {
    throw new Error(
      'Cannot start MongoDB transaction: database connection is not active'
    );
  }

  const session = await connection.startSession();
  let result!: T;
  let primaryError: unknown;
  let hasPrimaryError = false;

  try {
    await session.withTransaction(async () => {
      result = await operation(session);
    }, config.transactionOptions);
  } catch (error) {
    primaryError = error;
    hasPrimaryError = true;
  }

  try {
    await session.endSession();
  } catch (cleanupError) {
    if (hasPrimaryError) {
      // Preserve and rethrow the original operation/transaction error rather than masking it.
      throw primaryError;
    }

    const cleanupMessage =
      cleanupError instanceof Error
        ? cleanupError.message
        : String(cleanupError);
    throw new Error(
      `MongoDB transaction committed, but session cleanup failed: ${cleanupMessage}`,
      { cause: cleanupError }
    );
  }

  if (hasPrimaryError) {
    throw primaryError;
  }

  return result;
}
