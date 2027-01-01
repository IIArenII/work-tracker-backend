import express, { Request, Response } from "express";
import bcrypt from "bcrypt";
import { User } from "../models/User";
import { Task } from "../models/Task";
import { authenticateToken, isAdmin, isAdminOrSupervisor, refuseDemoWrites, AuthRequest } from "../middleware/auth";
import { isIdUsedByOtherCompany } from "../utils/companyScope";
import { visibleEmail } from "../utils/demoAccounts";
import {
  escapeRegex,
  isDuplicateKeyError,
  isNonEmptyString,
  isUserRole,
  isValidEmail,
  parseId,
  passwordProblem,
} from "../utils/validation";

const router = express.Router();

const MAX_LAST_USERS = 100;

// Every :userId must be a positive integer.
router.param("userId", (req, res, next, value) => {
  if (parseId(value) === null) {
    res.status(400).json({ message: "Invalid user id" });
    return;
  }
  next();
});

router.use(authenticateToken as any, refuseDemoWrites);

// ----------------------
// POST /api/users/register
// ACCESS: Admin only
router.post(
  "/register",
  isAdmin as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const { email, fullname, password, userRole } = req.body;

      if (!req.body.userId || !email || !fullname || !password || !userRole) {
        return res.status(400).json({ message: "All fields are required" });
      }

      const userId = parseId(req.body.userId);
      if (userId === null || !isNonEmptyString(fullname)) {
        return res.status(400).json({ message: "Invalid field value" });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ message: "Invalid email format" });
      }
      if (!isUserRole(userRole)) {
        return res.status(400).json({ message: "Invalid role value" });
      }
      const problem = passwordProblem(password);
      if (problem) return res.status(400).json({ message: problem });

      const existingUser = await User.findOne({
        $or: [{ email }, { userId: userId }],
      });

      if (
        existingUser ||
        (await isIdUsedByOtherCompany(userId, authReq.user!.companyId))
      ) {
        return res
          .status(400)
          .json({ message: "User with this email or userId already exists" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const newUser = await User.create({
        userId,
        email,
        fullname,
        hashedPassword,
        userRole,
        // Always the company of the admin; a companyId in the body is ignored.
        companyId: authReq.user!.companyId,
      });

      res.status(201).json({
        success: true,
        message: "User created successfully",
        user: {
          userId: newUser.userId,
          email: newUser.email,
          fullname: newUser.fullname,
          userRole: newUser.userRole,
        },
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res
          .status(400)
          .json({ message: "User with this email or userId already exists" });
      }
      console.error("Error creating user:", error);
      res.status(500).json({ message: "Error creating user" });
    }
  },
);

// ----------------------
// GET /api/users
// ACCESS: Admin only
router.get("/", isAdmin as any, async (req: Request, res: Response) => {
  const authReq = req as AuthRequest;
  try {
    const users = await User.find(
      { companyId: authReq.user!.companyId },
      { hashedPassword: 0 },
    ).sort({
      createdAt: -1,
    });
    res.json(users);
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).json({ message: "Error fetching users" });
  }
});

// ----------------------
// GET /api/users/last/:limit
// ACCESS: Admin only
router.get(
  "/last/:limit",
  isAdmin as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const limit = Math.min(parseId(req.params.limit) ?? 10, MAX_LAST_USERS);
      const users = await User.find(
        { companyId: authReq.user!.companyId },
        { hashedPassword: 0 },
      )
        .sort({ createdAt: -1 })
        .limit(limit);
      res.json(users);
    } catch (error) {
      console.error("Error fetching last users:", error);
      res.status(500).json({ message: "Error fetching last users" });
    }
  },
);

// ----------------------
// GET /api/users/search
// ACCESS: Admin + Supervisor
router.get("/search", isAdminOrSupervisor as any, async (req: Request, res: Response) => {
  const authReq = req as AuthRequest;
  try {
    const { q, role } = req.query;

    const filter: Record<string, any> = {
      companyId: authReq.user!.companyId,
    };

    if (q) {
      if (!isNonEmptyString(q) || q.length > 100) {
        return res.status(400).json({ message: "Invalid search text" });
      }
      filter.fullname = { $regex: escapeRegex(q), $options: "i" };
    }

    if (role) {
      if (!isUserRole(role)) {
        return res.status(400).json({ message: "Invalid role value" });
      }
      filter.userRole = role;
    }

    const users = await User.find(filter, { hashedPassword: 0 }).limit(10);
    for (const user of users) {
      user.email = visibleEmail(user.email, authReq.user!.isDemo);
    }
    res.json(users);
  } catch (error) {
    console.error("Error searching users:", error);
    res.status(500).json({ message: "Error searching users" });
  }
});

// ----------------------
// GET /api/users/employees/stats
// ACCESS: Admin + Supervisor
router.get(
  "/employees/stats",
  isAdminOrSupervisor as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const workers = await User.find(
        { userRole: "worker", companyId: authReq.user!.companyId },
        { hashedPassword: 0 }
      );

      const employeeStats = await Promise.all(
        workers.map(async (worker) => {
          const [total, completed, pending, failed, lastTask] =
            await Promise.all([
              Task.countDocuments({ assigneeId: worker.userId }),
              Task.countDocuments({ assigneeId: worker.userId, status: "done" }),
              Task.countDocuments({
                assigneeId: worker.userId,
                status: { $in: ["toDo", "inProgress"] },
              }),
              Task.countDocuments({ assigneeId: worker.userId, status: "failed" }),
              Task.findOne({ assigneeId: worker.userId }).sort({ dueDate: -1 }),
            ]);

          return {
            userId: worker.userId,
            fullname: worker.fullname,
            email: visibleEmail(worker.email, authReq.user!.isDemo),
            userRole: worker.userRole,
            stats: {
              total,
              completed,
              pending,
              failed,
              lastTaskDate: lastTask?.dueDate || null,
            },
          };
        })
      );

      res.json(employeeStats);
    } catch (error) {
      console.error("Error fetching employee stats:", error);
      res.status(500).json({ message: "Error fetching employee stats" });
    }
  }
);

// ----------------------
// GET /api/users/:userId
// ACCESS: Admin only
router.get("/:userId", isAdmin as any, async (req: Request, res: Response) => {
  const authReq = req as AuthRequest;
  try {
    const userId = Number(req.params.userId);
    const user = await User.findOne(
      { userId, companyId: authReq.user!.companyId },
      { hashedPassword: 0 },
    );

    if (!user) return res.status(404).json({ message: "User not found" });

    res.json(user);
  } catch (error) {
    console.error("Error fetching user:", error);
    res.status(500).json({ message: "Error fetching user" });
  }
});

// ----------------------
// PUT /api/users/:userId
// ACCESS: Admin only
router.put("/:userId", isAdmin as any, async (req: Request, res: Response) => {
  const authReq = req as AuthRequest;
  try {
    const userId = Number(req.params.userId);
    // A companyId in the body is ignored: users cannot change company.
    const { email, fullname, userRole, password } = req.body;

    if (!authReq.user) return res.status(401).json({ message: "Unauthorized" });

    // Empty fields are left unchanged, as before.
    if (fullname && !isNonEmptyString(fullname)) {
      return res.status(400).json({ message: "Invalid field value" });
    }
    if (email && !isValidEmail(email)) {
      return res.status(400).json({ message: "Invalid email format" });
    }
    if (userRole && !isUserRole(userRole)) {
      return res.status(400).json({ message: "Invalid role value" });
    }
    const problem = password ? passwordProblem(password) : null;
    if (problem) return res.status(400).json({ message: problem });

    const user = await User.findOne({
      userId,
      companyId: authReq.user.companyId,
    }).select("+tokenVersion");
    if (!user) return res.status(404).json({ message: "User not found" });

    if (email) {
      const existingUser = await User.findOne({
        email,
        userId: { $ne: userId },
      });
      if (existingUser)
        return res.status(400).json({ message: "Email already in use" });
      user.email = email;
    }
    if (fullname) user.fullname = fullname;
    if (userRole) user.userRole = userRole;
    if (password) {
      user.hashedPassword = await bcrypt.hash(password, 10);
      user.tokenVersion += 1; // Ends sessions opened with the old password
    }

    await user.save();

    res.json({
      success: true,
      message: "User updated successfully",
      user: {
        userId: user.userId,
        email: user.email,
        fullname: user.fullname,
        userRole: user.userRole,
        companyId: user.companyId,
      },
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return res.status(400).json({ message: "Email already in use" });
    }
    console.error("Error updating user:", error);
    res.status(500).json({ message: "Error updating user" });
  }
});

// ----------------------
// DELETE /api/users/:userId
// ACCESS: Admin only
router.delete(
  "/:userId",
  isAdmin as any,
  async (req: Request, res: Response) => {
    const authReq = req as AuthRequest;
    try {
      const userId = Number(req.params.userId);

      if (!authReq.user)
        return res.status(401).json({ message: "Unauthorized" });

      if (userId === authReq.user.userId) {
        return res
          .status(400)
          .json({ message: "You cannot delete your own account" });
      }

      const user = await User.findOneAndDelete({
        userId,
        companyId: authReq.user.companyId,
      });
      if (!user) return res.status(404).json({ message: "User not found" });

      res.json({ success: true, message: "User deleted successfully" });
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ message: "Error deleting user" });
    }
  },
);

export default router;
