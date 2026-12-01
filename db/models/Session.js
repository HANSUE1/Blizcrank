import mongoose from "mongoose";

// ---------------------------------------------------------------------------
// Session — a signed-in browser session. The cookie holds the raw token; this
// collection stores only its SHA-256 hash, so a database leak cannot be
// replayed as a login. Expired sessions are removed by the TTL index.
// ---------------------------------------------------------------------------

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true }, // TTL: delete when this date passes
  },
  { timestamps: true }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Session", sessionSchema);
