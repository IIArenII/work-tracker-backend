import express, { Request, Response } from "express";
import { Task } from "../models/Task";
import { User } from "../models/User";
import { authenticateToken, isAdminOrSupervisor, refuseDemoWrites, AuthRequest } from "../middleware/auth";
import { companyTaskFilter } from "../utils/companyScope";
import { isNonEmptyString, parseDate, parseId } from "../utils/validation";

const router = express.Router();

const VALID_STATUSES = ["toDo", "inProgress", "done", "failed"];

// Every :taskId must be a positive integer.
router.param("taskId", (req, res, next, value) => {
  if (parseId(value) === null) {
    res.status(400).json({ message: "Invalid task id" });
    return;
  }
  next();
});

router.use(authenticateToken as any, refuseDemoWrites);

// ---------------------
// POST /api/tasks/create
// ACCESS: Supervisor + Admin
router.post(
  "/create",
  isAdminOrSupervisor as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const { workerId, date, title, description } = req.body;

      if (!workerId || !date || !title || !description) {
        return res.status(400).json({ message: "All fields are required" });
      }

      const assigneeId = parseId(workerId);
      const dueDate = parseDate(date);
      if (
        assigneeId === null ||
        dueDate === null ||
        !isNonEmptyString(title) ||
        !isNonEmptyString(description)
      ) {
        return res.status(400).json({ message: "Invalid field value" });
      }

      const assignee = await User.exists({
        userId: assigneeId,
        companyId: authReq.user!.companyId,
      });
      if (!assignee) {
        return res.status(400).json({ message: "Worker not found" });
      }

      const taskId = Math.floor(Date.now() / 1000);

      const newTask = await Task.create({
        taskId,
        title,
        description,
        dueDate,
        status: "toDo",
        inTime: true,
        assigneeId,
        assignorId: authReq.user!.userId, // from token
      });

      res.status(201).json({
        success: true,
        message: "Task created successfully",
        task: newTask,
      });
    } catch (error) {
      console.error("Error creating task:", error);
      res.status(500).json({ message: "Error creating task" });
    }
  }
);

// ----------------------
// GET /api/tasks
// ACCESS: Supervisor + Admin
router.get(
  "/",
  isAdminOrSupervisor as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const tasks = await Task.aggregate([
        { $match: await companyTaskFilter(authReq.user!.companyId) },
        {
          $lookup: {
            from: "User",
            localField: "assigneeId",
            foreignField: "userId",
            as: "assigneeInfo",
          },
        },
        {
          $unwind: {
            path: "$assigneeInfo",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $project: {
            taskId: 1,
            title: 1,
            description: 1,
            dueDate: 1,
            status: 1,
            assigneeId: 1,
            assignorId: 1,
            assigneeName: { $ifNull: ["$assigneeInfo.fullname", "Unknown Worker"] },
          },
        },
        { $sort: { dueDate: -1 } },
      ]);
      res.json(tasks);
    } catch (error) {
      console.error("Error fetching tasks:", error);
      res.status(500).json({ message: "Error fetching tasks" });
    }
  }
);

// ----------------------
// GET /api/tasks/my-tasks
// ACCESS: Everyone (Filtered by User ID)
router.get(
  "/my-tasks",
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const tasks = await Task.aggregate([
        {
          $match: { assigneeId: authReq.user!.userId }
        },
        {
          $lookup: {
            from: "User",
            localField: "assignorId",
            foreignField: "userId",
            as: "assignorInfo",
          },
        },
        {
          $unwind: {
            path: "$assignorInfo",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $project: {
            taskId: 1,
            title: 1,
            description: 1,
            dueDate: 1,
            status: 1,
            assigneeId: 1,
            assignorId: 1,
            assignorName: { $ifNull: ["$assignorInfo.fullname", "System"] },
          },
        },
        { $sort: { dueDate: 1 } },
      ]);

      res.json(tasks);
    } catch (error) {
      console.error("Error fetching my tasks:", error);
      res.status(500).json({ message: "Error fetching my tasks" });
    }
  }
);

// ----------------------
// GET /api/tasks/:taskId
// ACCESS: Supervisor + Admin
router.get(
  "/:taskId",
  isAdminOrSupervisor as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const taskId = Number(req.params.taskId);
      const task = await Task.findOne({
        taskId,
        ...(await companyTaskFilter(authReq.user!.companyId)),
      });

      if (!task) return res.status(404).json({ message: "Task not found" });

      res.json(task);
    } catch (error) {
      console.error("Error fetching task:", error);
      res.status(500).json({ message: "Error fetching task" });
    }
  }
);

// ----------------------
// PUT /api/tasks/:taskId
// ACCESS: Supervisor + Admin
router.put(
  "/:taskId",
  isAdminOrSupervisor as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const taskId = Number(req.params.taskId);
      const { title, description, status, dueDate } = req.body;

      // Empty fields are left unchanged, as before.
      const newDueDate = dueDate ? parseDate(dueDate) : null;
      if (
        (title && !isNonEmptyString(title)) ||
        (description && !isNonEmptyString(description)) ||
        (dueDate && newDueDate === null)
      ) {
        return res.status(400).json({ message: "Invalid field value" });
      }
      if (status && !VALID_STATUSES.includes(status)) {
        return res.status(400).json({ message: "Invalid status value" });
      }

      const task = await Task.findOne({
        taskId,
        ...(await companyTaskFilter(authReq.user!.companyId)),
      });
      if (!task) return res.status(404).json({ message: "Task not found" });

      if (title) task.title = title;
      if (description) task.description = description;
      if (newDueDate) task.dueDate = newDueDate;
      if (status) {
        task.status = status;
        if (status === "done") task.completedAt = new Date();
      }

      await task.save();

      res.json({
        success: true,
        message: "Task updated successfully",
        task,
      });
    } catch (error) {
      console.error("Error updating task:", error);
      res.status(500).json({ message: "Error updating task" });
    }
  }
);

// ----------------------
// DELETE /api/tasks/:taskId
// ACCESS: Supervisor + Admin
router.delete(
  "/:taskId",
  isAdminOrSupervisor as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const taskId = Number(req.params.taskId);

      const task = await Task.findOneAndDelete({
        taskId,
        ...(await companyTaskFilter(authReq.user!.companyId)),
      });
      if (!task) return res.status(404).json({ message: "Task not found" });

      res.json({ success: true, message: "Task deleted successfully" });
    } catch (error) {
      console.error("Error deleting task:", error);
      res.status(500).json({ message: "Error deleting task" });
    }
  }
);

// ----------------------
// PATCH /api/tasks/:taskId/status
// ACCESS: Everyone (must be assigned to the user)
router.patch(
  "/:taskId/status",
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const taskId = Number(req.params.taskId);
      const { status } = req.body;
      const currentUserId = authReq.user!.userId;

      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ message: "Invalid status value" });
      }

      // Exact match check
      const task = await Task.findOne({ taskId, assigneeId: currentUserId });
      
      if (!task) {
        return res.status(404).json({ message: "Task not found or not assigned to you" });
      }

      task.status = status as any;
      if (status === "done") {
        task.completedAt = new Date();
      }

      await task.save();

      res.json({
        success: true,
        message: "Status updated successfully",
        task,
      });
    } catch (error) {
      console.error("Error updating task status:", error);
      res.status(500).json({ message: "Error updating task status" });
    }
  }
);

export default router;
