const mongoose = require('mongoose');
const Task = require('../models/Task');
const { asyncHandler } = require('../middleware/errorHandler');
const {
  TASK_STATUSES,
  TASK_PRIORITIES,
  AppError,
  parseDueDate,
  escapeRegex
} = require('../utils/validation');

const PRIORITY_RANK = { high: 3, medium: 2, low: 1 };

function getUtcDayBounds(now = new Date()) {
  const startOfToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
  );
  const endOfToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)
  );
  return { startOfToday, endOfToday };
}

function computeStats(allTasks, now = new Date()) {
  const { startOfToday, endOfToday } = getUtcDayBounds(now);
  const stats = {
    total: allTasks.length,
    todo: 0,
    in_progress: 0,
    completed: 0,
    overdue: 0,
    dueToday: 0
  };

  for (const task of allTasks) {
    if (task.status === 'todo') stats.todo += 1;
    else if (task.status === 'in_progress') stats.in_progress += 1;
    else if (task.status === 'completed') stats.completed += 1;

    if (task.dueDate && task.status !== 'completed') {
      const dueTime = new Date(task.dueDate).getTime();
      if (dueTime < startOfToday.getTime()) {
        stats.overdue += 1;
      } else if (dueTime >= startOfToday.getTime() && dueTime <= endOfToday.getTime()) {
        stats.dueToday += 1;
      }
    }
  }

  return stats;
}

function filterAndSortTasks(tasks, query = {}, now = new Date()) {
  const { status, priority, due, search, sort } = query;
  const { startOfToday, endOfToday } = getUtcDayBounds(now);
  const searchTerm = typeof search === 'string' ? search.trim().toLowerCase() : '';

  const filtered = tasks.filter((task) => {
    if (status && status !== 'all' && task.status !== status) {
      return false;
    }
    if (priority && priority !== 'all' && task.priority !== priority) {
      return false;
    }
    if (due && due !== 'all') {
      const dueTime = task.dueDate ? new Date(task.dueDate).getTime() : null;
      if (due === 'none' && dueTime !== null) return false;
      if (due === 'overdue') {
        if (dueTime === null || task.status === 'completed' || dueTime >= startOfToday.getTime()) {
          return false;
        }
      } else if (due === 'today') {
        if (dueTime === null || dueTime < startOfToday.getTime() || dueTime > endOfToday.getTime()) {
          return false;
        }
      } else if (due === 'upcoming') {
        if (dueTime === null || dueTime <= endOfToday.getTime()) {
          return false;
        }
      }
    }
    if (searchTerm) {
      const titleMatch = (task.title || '').toLowerCase().includes(searchTerm);
      const descMatch = (task.description || '').toLowerCase().includes(searchTerm);
      const catMatch = (task.category || '').toLowerCase().includes(searchTerm);
      if (!titleMatch && !descMatch && !catMatch) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  switch (sort) {
    case 'dueDate_asc':
      sorted.sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return new Date(b.createdAt) - new Date(a.createdAt);
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate) - new Date(b.dueDate);
      });
      break;
    case 'dueDate_desc':
      sorted.sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return new Date(b.createdAt) - new Date(a.createdAt);
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(b.dueDate) - new Date(a.dueDate);
      });
      break;
    case 'priority_desc':
      sorted.sort((a, b) => {
        const diff = (PRIORITY_RANK[b.priority] || 0) - (PRIORITY_RANK[a.priority] || 0);
        if (diff !== 0) return diff;
        if (!a.dueDate && !b.dueDate) return new Date(b.createdAt) - new Date(a.createdAt);
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate) - new Date(b.dueDate);
      });
      break;
    case 'oldest':
      sorted.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      break;
    case 'newest':
    default:
      sorted.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      break;
  }

  return sorted;
}

function validateTaskPayload(body, { isUpdate = false } = {}) {
  const payload = {};

  if (!isUpdate || body.title !== undefined) {
    if (typeof body.title !== 'string' || body.title.trim().length === 0) {
      throw new AppError('Task title is required', 400);
    }
    if (body.title.trim().length > 140) {
      throw new AppError('Task title cannot exceed 140 characters', 400);
    }
    payload.title = body.title.trim();
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      throw new AppError('Description must be text', 400);
    }
    if (body.description.trim().length > 2000) {
      throw new AppError('Description cannot exceed 2000 characters', 400);
    }
    payload.description = body.description.trim();
  }

  if (body.status !== undefined) {
    if (!TASK_STATUSES.includes(body.status)) {
      throw new AppError(`Invalid status. Must be one of: ${TASK_STATUSES.join(', ')}`, 400);
    }
    payload.status = body.status;
  }

  if (body.priority !== undefined) {
    if (!TASK_PRIORITIES.includes(body.priority)) {
      throw new AppError(`Invalid priority. Must be one of: ${TASK_PRIORITIES.join(', ')}`, 400);
    }
    payload.priority = body.priority;
  }

  if (!isUpdate || body.dueDate !== undefined) {
    payload.dueDate = parseDueDate(body.dueDate);
  }

  if (body.category !== undefined) {
    if (body.category === null) {
      payload.category = '';
    } else if (typeof body.category !== 'string') {
      throw new AppError('Category must be text', 400);
    } else if (body.category.trim().length > 40) {
      throw new AppError('Category cannot exceed 40 characters', 400);
    } else {
      payload.category = body.category.trim();
    }
  }

  if (body.estimatedMinutes !== undefined) {
    if (body.estimatedMinutes === null || body.estimatedMinutes === '') {
      payload.estimatedMinutes = null;
    } else {
      const mins = Number(body.estimatedMinutes);
      if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
        throw new AppError('Estimated time must be between 1 and 1440 minutes', 400);
      }
      payload.estimatedMinutes = Math.round(mins);
    }
  }

  if (body.parentTask !== undefined) {
    if (body.parentTask === null || body.parentTask === '') {
      payload.parentTask = null;
    } else if (!mongoose.Types.ObjectId.isValid(body.parentTask)) {
      throw new AppError('Invalid parent task ID', 400);
    } else {
      payload.parentTask = body.parentTask;
    }
  }

  if (body.scheduledSlot !== undefined) {
    if (body.scheduledSlot === null) {
      payload.scheduledSlot = null;
    } else if (typeof body.scheduledSlot !== 'object') {
      throw new AppError('Invalid scheduled slot format', 400);
    } else {
      const date = String(body.scheduledSlot.date || '').trim();
      const startTime = String(body.scheduledSlot.startTime || '').trim();
      const endTime = String(body.scheduledSlot.endTime || '').trim();
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new AppError('Scheduled date must be YYYY-MM-DD', 400);
      }
      if ((startTime && !/^\d{2}:\d{2}$/.test(startTime)) || (endTime && !/^\d{2}:\d{2}$/.test(endTime))) {
        throw new AppError('Scheduled time must be HH:MM', 400);
      }
      payload.scheduledSlot = date || startTime || endTime ? { date, startTime, endTime } : null;
    }
  }

  return payload;
}

const getTasks = asyncHandler(async (req, res) => {
  const { status, priority, due, search, sort } = req.query;

  if (status && status !== 'all' && !TASK_STATUSES.includes(status)) {
    throw new AppError('Invalid status filter', 400);
  }
  if (priority && priority !== 'all' && !TASK_PRIORITIES.includes(priority)) {
    throw new AppError('Invalid priority filter', 400);
  }

  // Fetch user's tasks once so KPI stats reflect the whole workspace while returning filtered/sorted list.
  const allUserTasks = await Task.find({ user: req.user._id }).lean();
  const stats = computeStats(allUserTasks);
  const tasks = filterAndSortTasks(allUserTasks, { status, priority, due, search, sort });

  res.status(200).json({
    tasks,
    stats
  });
});

const createTask = asyncHandler(async (req, res) => {
  const payload = validateTaskPayload(req.body || {}, { isUpdate: false });
  const status = payload.status || 'todo';

  const task = await Task.create({
    user: req.user._id,
    title: payload.title,
    description: payload.description || '',
    status,
    priority: payload.priority || 'medium',
    dueDate: payload.dueDate || null,
    category: payload.category || '',
    estimatedMinutes: payload.estimatedMinutes ?? null,
    parentTask: payload.parentTask || null,
    scheduledSlot: payload.scheduledSlot || null,
    completedAt: status === 'completed' ? new Date() : null
  });

  res.status(201).json({ task });
});

const updateTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid task ID', 400);
  }

  const existing = await Task.findOne({ _id: id, user: req.user._id });
  if (!existing) {
    throw new AppError('Task not found', 404);
  }

  const updates = validateTaskPayload(req.body || {}, { isUpdate: true });
  Object.assign(existing, updates);

  if (updates.status !== undefined) {
    if (updates.status === 'completed' && !existing.completedAt) {
      existing.completedAt = new Date();
    } else if (updates.status !== 'completed') {
      existing.completedAt = null;
    }
  }

  await existing.save();
  res.status(200).json({ task: existing });
});

const deleteTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid task ID', 400);
  }

  const deleted = await Task.findOneAndDelete({ _id: id, user: req.user._id });
  if (!deleted) {
    throw new AppError('Task not found', 404);
  }

  res.status(200).json({
    message: 'Task deleted successfully',
    id: deleted._id.toString()
  });
});

module.exports = {
  getTasks,
  createTask,
  updateTask,
  deleteTask,
  // Exported for unit testing
  computeStats,
  filterAndSortTasks,
  validateTaskPayload,
  escapeRegex
};
