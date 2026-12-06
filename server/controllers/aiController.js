const mongoose = require('mongoose');
const Task = require('../models/Task');
const { asyncHandler } = require('../middleware/errorHandler');
const { AppError, TASK_PRIORITIES, TASK_STATUSES, parseDueDate } = require('../utils/validation');
const { computeStats, filterAndSortTasks } = require('./taskController');
const aiService = require('../services/aiService');

function getTodayIso(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * Compute deterministic analytics across a user's tasks for the Insights dashboard.
 */
function computeAnalytics(tasks, now = new Date()) {
  const stats = computeStats(tasks, now);
  const completionRate = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;

  const weeklyTrend = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset));
    const dateKey = day.toISOString().slice(0, 10);
    const label = day.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });

    let created = 0;
    let completed = 0;
    for (const task of tasks) {
      if (task.createdAt && new Date(task.createdAt).toISOString().slice(0, 10) === dateKey) {
        created += 1;
      }
      if (task.completedAt && new Date(task.completedAt).toISOString().slice(0, 10) === dateKey) {
        completed += 1;
      }
    }
    weeklyTrend.push({ date: dateKey, label, created, completed });
  }

  const priorityBreakdown = {
    high: { total: 0, completed: 0 },
    medium: { total: 0, completed: 0 },
    low: { total: 0, completed: 0 }
  };

  const categoryMap = new Map();
  const fallingBehind = [];
  const startOfTodayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  for (const task of tasks) {
    const prio = TASK_PRIORITIES.includes(task.priority) ? task.priority : 'medium';
    priorityBreakdown[prio].total += 1;
    if (task.status === 'completed') priorityBreakdown[prio].completed += 1;

    const cat = task.category && task.category.trim() ? task.category.trim() : 'General';
    if (!categoryMap.has(cat)) {
      categoryMap.set(cat, { category: cat, total: 0, completed: 0 });
    }
    const catEntry = categoryMap.get(cat);
    catEntry.total += 1;
    if (task.status === 'completed') catEntry.completed += 1;

    if (task.status !== 'completed') {
      if (task.dueDate && new Date(task.dueDate).getTime() < startOfTodayMs) {
        fallingBehind.push({
          id: task._id ? task._id.toString() : String(task.id),
          title: task.title,
          priority: task.priority,
          dueDate: task.dueDate,
          reason: 'Overdue'
        });
      } else if (task.priority === 'high' && task.status === 'todo') {
        fallingBehind.push({
          id: task._id ? task._id.toString() : String(task.id),
          title: task.title,
          priority: task.priority,
          dueDate: task.dueDate,
          reason: 'High priority not started'
        });
      }
    }
  }

  const categoryBreakdown = Array.from(categoryMap.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  return {
    ...stats,
    completionRate,
    weeklyTrend,
    priorityBreakdown,
    categoryBreakdown,
    fallingBehind: fallingBehind.slice(0, 8)
  };
}

/**
 * Execute validated natural-language search parameters against user's tasks.
 */
function applyNaturalLanguageFilters(tasks, filters, now = new Date()) {
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
  const endOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));

  const dayOfWeek = startOfToday.getUTCDay(); // 0=Sun..6=Sat
  const daysToEndOfWeek = 6 - dayOfWeek;
  const endOfThisWeek = new Date(endOfToday.getTime() + daysToEndOfWeek * 86400000);
  const startOfNextWeek = new Date(endOfThisWeek.getTime() + 1);
  const endOfNextWeek = new Date(startOfNextWeek.getTime() + 7 * 86400000 - 1);

  const startOfThisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const endOfThisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
  const startOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1, 0, 0, 0, 0));
  const endOfLastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 23, 59, 59, 999));

  const customFrom = filters.dateFrom ? new Date(`${filters.dateFrom}T00:00:00.000Z`) : null;
  const customTo = filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999Z`) : null;

  const filtered = tasks.filter((task) => {
    if (filters.status === 'pending') {
      if (task.status === 'completed') return false;
    } else if (filters.status && filters.status !== 'all') {
      if (task.status !== filters.status) return false;
    }

    if (filters.priority && filters.priority !== 'all' && task.priority !== filters.priority) {
      return false;
    }

    if (filters.category && filters.category.toLowerCase() !== 'all') {
      const cat = (task.category || '').toLowerCase();
      if (!cat.includes(filters.category.toLowerCase())) return false;
    }

    const dueMs = task.dueDate ? new Date(task.dueDate).getTime() : null;
    const completedOrRefDateMs =
      task.status === 'completed' && task.completedAt
        ? new Date(task.completedAt).getTime()
        : dueMs ?? (task.createdAt ? new Date(task.createdAt).getTime() : null);

    switch (filters.dueRange) {
      case 'none':
        if (dueMs !== null) return false;
        break;
      case 'overdue':
        if (dueMs === null || task.status === 'completed' || dueMs >= startOfToday.getTime()) return false;
        break;
      case 'today':
        if (dueMs === null || dueMs < startOfToday.getTime() || dueMs > endOfToday.getTime()) return false;
        break;
      case 'this_week':
        if (dueMs === null || dueMs < startOfToday.getTime() || dueMs > endOfThisWeek.getTime()) return false;
        break;
      case 'next_week':
        if (dueMs === null || dueMs < startOfNextWeek.getTime() || dueMs > endOfNextWeek.getTime()) return false;
        break;
      case 'this_month': {
        const refMs = filters.status === 'completed' ? completedOrRefDateMs : dueMs;
        if (refMs === null || refMs < startOfThisMonth.getTime() || refMs > endOfThisMonth.getTime()) return false;
        break;
      }
      case 'last_month': {
        const refMs = filters.status === 'completed' ? completedOrRefDateMs : dueMs;
        if (refMs === null || refMs < startOfLastMonth.getTime() || refMs > endOfLastMonth.getTime()) return false;
        break;
      }
      case 'custom': {
        const refMs = filters.status === 'completed' ? completedOrRefDateMs : dueMs;
        if (refMs === null) return false;
        if (customFrom && refMs < customFrom.getTime()) return false;
        if (customTo && refMs > customTo.getTime()) return false;
        break;
      }
      case 'all':
      default:
        break;
    }

    if (Array.isArray(filters.keywords) && filters.keywords.length > 0) {
      const haystack = `${task.title || ''} ${task.description || ''} ${task.category || ''}`.toLowerCase();
      const anyKeywordMatches = filters.keywords.some((kw) => haystack.includes(kw));
      if (!anyKeywordMatches) return false;
    }

    return true;
  });

  return filterAndSortTasks(filtered, { sort: filters.sort || 'dueDate_asc' }, now);
}

const getAiStatus = asyncHandler(async (_req, res) => {
  res.status(200).json({
    configured: aiService.isAiConfigured(),
    model: aiService.getModelName()
  });
});

const generateTask = asyncHandler(async (req, res) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  if (prompt.length < 3 || prompt.length > 500) {
    throw new AppError('Please provide a task description between 3 and 500 characters.', 400);
  }

  const generatedTask = await aiService.generateTaskFromPrompt(prompt, getTodayIso());
  res.status(200).json({ generatedTask });
});

const breakdownTask = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid task ID', 400);
  }

  const task = await Task.findOne({ _id: id, user: req.user._id }).lean();
  if (!task) {
    throw new AppError('Task not found', 404);
  }

  const breakdown = await aiService.breakdownTaskWithAI(task, getTodayIso());
  res.status(200).json({
    parentTaskId: id,
    parentTitle: task.title,
    ...breakdown
  });
});

const applyTaskBreakdown = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid task ID', 400);
  }

  const parentTask = await Task.findOne({ _id: id, user: req.user._id }).lean();
  if (!parentTask) {
    throw new AppError('Task not found', 404);
  }

  const items = Array.isArray(req.body?.subtasks) ? req.body.subtasks : [];
  if (items.length === 0 || items.length > 10) {
    throw new AppError('Select between 1 and 10 subtasks to add.', 400);
  }

  const docs = items.map((item) => {
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 140) : '';
    if (!title) {
      throw new AppError('Every subtask must have a title.', 400);
    }
    const mins = Number(item.estimatedMinutes);
    return {
      user: req.user._id,
      title,
      description: typeof item.description === 'string' ? item.description.trim().slice(0, 2000) : '',
      status: 'todo',
      priority: TASK_PRIORITIES.includes(item.priority) ? item.priority : parentTask.priority || 'medium',
      dueDate: parentTask.dueDate || null,
      category: parentTask.category || '',
      estimatedMinutes: Number.isFinite(mins) && mins >= 1 && mins <= 1440 ? Math.round(mins) : null,
      parentTask: parentTask._id
    };
  });

  const createdTasks = await Task.insertMany(docs);
  res.status(201).json({
    createdCount: createdTasks.length,
    tasks: createdTasks
  });
});

const getSmartPriority = asyncHandler(async (req, res) => {
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const tasks = await Task.find({ user: req.user._id }).lean();
  const priorityPlan = await aiService.prioritizeTasksWithAI({
    userId: req.user._id.toString(),
    tasks,
    todayIso: getTodayIso(),
    forceRefresh
  });

  res.status(200).json(priorityPlan);
});

const askAssistant = asyncHandler(async (req, res) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (question.length < 2 || question.length > 600) {
    throw new AppError('Please enter a question between 2 and 600 characters.', 400);
  }

  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  const tasks = await Task.find({ user: req.user._id }).lean();
  const stats = computeStats(tasks);

  const response = await aiService.askProductivityAssistant({
    question,
    history,
    tasks,
    stats,
    todayIso: getTodayIso()
  });

  res.status(200).json(response);
});

const getProductivityInsights = asyncHandler(async (req, res) => {
  const tasks = await Task.find({ user: req.user._id }).lean();
  const analytics = computeAnalytics(tasks);

  let aiInsights = null;
  let aiAvailable = true;
  let aiMessage = null;

  try {
    aiInsights = await aiService.generateInsightsNarrative({
      userId: req.user._id.toString(),
      analytics,
      tasks,
      todayIso: getTodayIso()
    });
  } catch (err) {
    aiAvailable = false;
    aiMessage = err.message;
  }

  res.status(200).json({
    analytics,
    aiInsights,
    aiAvailable,
    aiMessage
  });
});

const suggestSchedule = asyncHandler(async (req, res) => {
  const todayIso = getTodayIso();
  const targetDate =
    typeof req.body?.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.targetDate)
      ? req.body.targetDate
      : todayIso;
  const workStart =
    typeof req.body?.workStart === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(req.body.workStart)
      ? req.body.workStart
      : '09:00';
  const workEnd =
    typeof req.body?.workEnd === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(req.body.workEnd)
      ? req.body.workEnd
      : '18:00';

  if (workStart >= workEnd) {
    throw new AppError('Work end time must be after work start time.', 400);
  }

  const tasks = await Task.find({ user: req.user._id }).lean();
  const schedule = await aiService.generateSmartSchedule({
    tasks,
    targetDate,
    workStart,
    workEnd,
    todayIso
  });

  res.status(200).json(schedule);
});

const applySchedule = asyncHandler(async (req, res) => {
  const slots = Array.isArray(req.body?.slots) ? req.body.slots : [];
  if (slots.length === 0 || slots.length > 20) {
    throw new AppError('Select at least one schedule slot to apply.', 400);
  }

  const updatedTasks = [];
  for (const slot of slots) {
    if (!mongoose.Types.ObjectId.isValid(slot.taskId)) {
      throw new AppError('Invalid task ID in schedule slot.', 400);
    }

    const task = await Task.findOne({ _id: slot.taskId, user: req.user._id });
    if (!task) {
      throw new AppError('One or more scheduled tasks were not found.', 404);
    }
    if (task.status === 'completed') {
      continue;
    }

    const date = typeof slot.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(slot.date) ? slot.date : getTodayIso();
    const startTime = typeof slot.startTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime) ? slot.startTime : '';
    const endTime = typeof slot.endTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(slot.endTime) ? slot.endTime : '';

    task.scheduledSlot = { date, startTime, endTime };
    if (slot.updateDueDate === true && date) {
      task.dueDate = parseDueDate(date);
    }
    await task.save();
    updatedTasks.push(task);
  }

  res.status(200).json({
    updatedCount: updatedTasks.length,
    tasks: updatedTasks
  });
});

const naturalLanguageSearch = asyncHandler(async (req, res) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (query.length < 2 || query.length > 300) {
    throw new AppError('Please enter a search query between 2 and 300 characters.', 400);
  }

  const filters = await aiService.parseNaturalLanguageSearch(query, getTodayIso());
  const allUserTasks = await Task.find({ user: req.user._id }).lean();
  const tasks = applyNaturalLanguageFilters(allUserTasks, filters);
  const stats = computeStats(allUserTasks);

  res.status(200).json({
    query,
    interpretation: filters.interpretation,
    filters,
    tasks,
    stats
  });
});

module.exports = {
  getAiStatus,
  generateTask,
  breakdownTask,
  applyTaskBreakdown,
  getSmartPriority,
  askAssistant,
  getProductivityInsights,
  suggestSchedule,
  applySchedule,
  naturalLanguageSearch,
  // Exported for unit tests
  computeAnalytics,
  applyNaturalLanguageFilters
};
