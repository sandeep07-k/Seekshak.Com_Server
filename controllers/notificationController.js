const Notification = require("../models/Notification");
const { AppError, asyncHandler } = require("../middleware/errorHandler");
const { parsePagination, buildPaginationMeta } = require("../utils/helpers");

// GET /api/notifications  (Protected)
exports.getMyNotifications = asyncHandler(async (req, res) => {
  const { unreadOnly } = req.query;
  const { page, limit, skip } = parsePagination(req.query, 20, 50);

  const filter = { recipientUserId: req.user.userId };
  if (unreadOnly === "true") filter.isRead = false;

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipientUserId: req.user.userId, isRead: false }),
  ]);

  res.status(200).json({
    success: true,
    unreadCount,
    notifications,
    pagination: buildPaginationMeta(total, page, limit),
  });
});

// GET /api/notifications/unread-count  (Protected)
exports.getUnreadCount = asyncHandler(async (req, res) => {
  const unreadCount = await Notification.countDocuments({
    recipientUserId: req.user.userId,
    isRead: false,
  });
  res.status(200).json({ success: true, unreadCount });
});

// PATCH /api/notifications/:id/read  (Protected)
exports.markAsRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipientUserId: req.user.userId },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  if (!notification) throw new AppError("Notification not found", 404);

  res.status(200).json({
    success: true,
    notification,
  });
});

// PATCH /api/notifications/read-all  (Protected)
exports.markAllAsRead = asyncHandler(async (req, res) => {
  const result = await Notification.updateMany(
    { recipientUserId: req.user.userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );

  res.status(200).json({
    success: true,
    message: "All notifications marked as read",
    modifiedCount: result.modifiedCount,
  });
});

// DELETE /api/notifications/:id  (Protected)
exports.deleteNotification = asyncHandler(async (req, res) => {
  const deleted = await Notification.findOneAndDelete({
    _id: req.params.id,
    recipientUserId: req.user.userId,
  });
  if (!deleted) throw new AppError("Notification not found", 404);

  res.status(200).json({
    success: true,
    message: "Notification deleted",
  });
});
