import { Router } from "express";

export const sseProbeRouter = Router();

sseProbeRouter.get("/sse-probe", (_req, res) => {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  let tick = 0;
  const timer = setInterval(() => {
    tick += 1;
    res.write(`data: ${JSON.stringify({ tick, elapsedSeconds: tick * 5 })}\n\n`);
    if (tick === 18) {
      clearInterval(timer);
      res.end();
    }
  }, 5_000);

  res.on("close", () => clearInterval(timer));
});
