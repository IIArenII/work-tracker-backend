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
