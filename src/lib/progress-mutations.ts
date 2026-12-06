import { connectDB, isDbConfigured } from "@/lib/db";
import { ProgressMutationModel } from "@/lib/models/ProgressMutation";

export type ProgressMutationOutcome<T> =
  /** The work ran now (or no mutation id was supplied). */
  | { applied: true; result: T }
  /** This id was already accepted by an earlier request. */
  | { applied: false };

/**
 * Runs a progress write at most once per `mutationId`.
 *
 * The reservation row is inserted before the write: a duplicate key means a
 * queued answer was replayed after its first attempt succeeded, so the caller
 * returns success without touching the counters again. If the write itself
 * fails, the reservation is removed so the client can retry.
 *
 * Requests without an id (older clients, tests, ad-hoc calls) keep the previous
 * behaviour and write directly.
 */
export async function runProgressMutation<T>(
  userId: string,
  mutationId: string,
  run: () => Promise<T>
): Promise<ProgressMutationOutcome<T>> {
  if (!mutationId || !isDbConfigured()) {
    return { applied: true, result: await run() };
  }

  await connectDB();

  try {
    await ProgressMutationModel.create({ userId, mutationId });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return { applied: false };
    throw error;
  }

  try {
    return { applied: true, result: await run() };
  } catch (error) {
    await ProgressMutationModel.deleteOne({ userId, mutationId }).catch(() => {});
    throw error;
  }
}
