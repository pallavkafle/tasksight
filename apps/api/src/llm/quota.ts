import mongoose from "mongoose";
import { AiQuota } from "../models/AiQuota";
import { pacificDayKey } from "./limiter";

const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const DUPLICATE_KEY = 11000;

export type QuotaKind = "text" | "embed";

export interface Reservation {
  /** Gives the call back when the provider sent no answer. */
  release(): Promise<void>;
}

const recordId = (userId: string, kind: QuotaKind, now: number) =>
  `${userId}:${pacificDayKey(now)}:${kind}`;

/**
 * Counts one call before it is made, in a single database write, so parallel requests cannot pass
 * the limit. Returns null when the limit is reached.
 */
export async function reserveCall(
  userId: string,
  kind: QuotaKind,
  limit: number,
  now: number,
): Promise<Reservation | null> {
  if (limit <= 0) return null;
  const _id = recordId(userId, kind, now);

  // When the record is full, nothing matches and the upsert tries to insert a second one, which
  // MongoDB refuses. Two first calls of the day can also collide, so a refusal is tried once more.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await AiQuota.updateOne(
        { _id, used: mongoose.trusted({ $lt: limit }) },
        { $inc: { used: 1 }, $setOnInsert: { expiresAt: new Date(now + KEEP_MS) } },
        { upsert: true },
      );
      return {
        release: async () => {
          await AiQuota.updateOne({ _id }, { $inc: { used: -1 } });
        },
      };
    } catch (err) {
      if ((err as { code?: number }).code !== DUPLICATE_KEY) throw err;
    }
  }
  return null;
}

export async function callsUsed(userId: string, kind: QuotaKind, now: number): Promise<number> {
  const record = await AiQuota.findById(recordId(userId, kind, now)).lean();
  return record?.used ?? 0;
}
