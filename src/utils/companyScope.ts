import { Task } from "../models/Task";
import { User } from "../models/User";

/**
 * Filter for the tasks a company may manage. Tasks have no company of their
 * own, so they belong to the company of the assignee or of the assignor (the
 * latter keeps tasks of deleted workers visible).
 */
export const companyTaskFilter = async (companyId: number) => {
  const userIds = await User.distinct("userId", { companyId });
  return {
    $or: [{ assigneeId: { $in: userIds } }, { assignorId: { $in: userIds } }],
  };
};

/**
 * Tells whether tasks outside the company still refer to a user id, which
 * happens after a user is deleted. Whoever gets that id would get those tasks.
 */
export const isIdUsedByOtherCompany = async (
  userId: number,
  companyId: number,
): Promise<boolean> => {
  const ownTasks = await companyTaskFilter(companyId);
  const task = await Task.exists({
    $or: [{ assigneeId: userId }, { assignorId: userId }],
    $nor: ownTasks.$or,
  });
  return task !== null;
};
