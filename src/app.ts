import express, { NextFunction, Request, Response, Application } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { getTrustProxyHops } from "./config/env";
import authRoutes from "./routes/authRoutes";
import userRoutes from "./routes/userRoutes";
import taskRoutes from "./routes/tasksRoutes";

const app: Application = express();

app.set("trust proxy", getTrustProxyHops());

app.use(helmet());
// Before the body parser, so that its errors carry the CORS headers too.
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "https://work-tracker-frontend-green.vercel.app",
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json());
app.use((req: Request, res: Response, next: NextFunction) => {
  // Express 5 leaves the body undefined when the request has none.
  req.body ??= {};
  next();
});
app.use(cookieParser());
app.use("/api", (req: Request, res: Response, next: NextFunction) => {
  res.set("Cache-Control", "no-store"); // Answers depend on who is logged in
  next();
});

app.get("/", (req: Request, res: Response) => {
  res.send("API is running...");
});

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/tasks", taskRoutes);

// Last resort: never send error details or stack traces to the client.
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);

  const status = err?.status >= 400 && err?.status < 500 ? err.status : 500;
  if (status === 500) console.error("Unhandled error:", err);
  res
    .status(status)
    .json({ message: status === 500 ? "Server error" : "Invalid request" });
});

export default app;
