import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";

const usedSecretSchema = new Schema(
  {
    hash: { type: String, required: true },
    usedAt: { type: Date, required: true },
  },
  { _id: false },
);

// One signed-in device.
const sessionSchema = new Schema(
  {
    // Random public half of the cookie. Never shown to users, who see the record id instead.
    sid: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // SHA-256 of the secret half. The secret itself is never stored.
    currentHash: { type: String, required: true },
    // The last few secrets, for tabs that refresh at the same time.
    recent: { type: [usedSecretSchema], default: [] },
    device: { type: String, required: true },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    maxExpiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

sessionSchema.index({ userId: 1, lastUsedAt: -1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type SessionDoc = HydratedDocument<InferSchemaType<typeof sessionSchema>>;
export const Session = model("Session", sessionSchema);
