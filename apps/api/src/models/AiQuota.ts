import { Schema, model } from "mongoose";

// How many AI calls one person has used on one US Pacific day, the day Google counts by.
// The _id names the person, day and kind, so there can only ever be one record for each:
// see reserveCall in llm/quota.ts.
const aiQuotaSchema = new Schema({
  _id: { type: String, required: true },
  used: { type: Number, required: true },
  expiresAt: { type: Date, required: true },
});

aiQuotaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AiQuota = model("AiQuota", aiQuotaSchema);
