import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";
import { env } from "../config/env";

const ragChunkSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    sourceType: { type: String, enum: ["task"], required: true },
    sourceId: { type: Schema.Types.ObjectId, required: true },
    text: { type: String, required: true },
    embedding: {
      type: [Number],
      required: true,
      validate: {
        validator: (value: unknown) =>
          Array.isArray(value) && value.length === env.EMBED_DIMENSIONS,
        message: `Embedding must contain ${env.EMBED_DIMENSIONS} dimensions`,
      },
    },
    version: { type: Number, required: true },
  },
  { timestamps: true },
);

ragChunkSchema.index({ workspaceId: 1 });
ragChunkSchema.index({ sourceType: 1, sourceId: 1 }, { unique: true });

export type RagChunkDoc = HydratedDocument<InferSchemaType<typeof ragChunkSchema>>;
export const RagChunk = model("RagChunk", ragChunkSchema);
