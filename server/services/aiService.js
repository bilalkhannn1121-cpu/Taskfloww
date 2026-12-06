const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');
const {
  TASK_STATUSES,
  TASK_PRIORITIES,
  AppError,
  parseDueDate
} = require('../utils/validation');

const DEFAULT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;

const responseCache = new Map();
let customAiRunner = null;

function isAiConfigured() {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return Boolean(key && !key.startsWith('your_') && !key.includes('replace_with'));
}

function getModelName() {
  return (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

function setAiRunner(fn) {
  customAiRunner = typeof fn === 'function' ? fn : null;
}

function clearAiCache() {
  responseCache.clear();
}

function getCacheKey(userId, action, payload) {
  const hash = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return `${userId}:${action}:${hash}`;
}

function getCached(key) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS
  });
}

function formatDateIso(dateValue) {
  if (!dateValue) return null;
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function serializeTasksForPrompt(tasks, maxTasks = 40) {
  return tasks.slice(0, maxTasks).map((t) => ({
    id: t._id ? t._id.toString() : String(t.id),
    title: String(t.title || '').slice(0, 100),
    desc: String(t.description || '').slice(0, 140),
    status: t.status,
    priority: t.priority,
    due: formatDateIso(t.dueDate),
    cat: t.category || '',
    estMin: t.estimatedMinutes || null
  }));
}

function computeTaskSignature(tasks) {
  return tasks
    .map((t) => `${t._id}:${t.status}:${t.priority}:${formatDateIso(t.dueDate) || ''}:${t.updatedAt || ''}`)
    .join('|');
}

function sanitizeAiErrorMessage(err) {
  let raw = err && err.message ? err.message : 'AI service request failed';
  if (err && err.body) {
    try {
      const parsedBody = typeof err.body === 'string' ? JSON.parse(err.body) : err.body;
      const bodyMsg = parsedBody?.error?.message || parsedBody?.message;
      if (bodyMsg) raw = bodyMsg;
    } catch {
      raw = String(err.body);
    }
  }
  const activeKey = (process.env.GEMINI_API_KEY || '').trim();
  if (activeKey) {
    raw = raw.split(activeKey).join('[REDACTED_KEY]');
  }
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/AQ\.[A-Za-z0-9._-]{10,}/g, '[REDACTED_KEY]');
}

function isRateLimitError(err) {
  const status = err && (err.statusCode || err.status);
  const msg = sanitizeAiErrorMessage(err);
  return status === 429 || /rate limit|quota|too_many_requests/i.test(msg);
}

async function callModelStructured(client, model, { systemInstruction, prompt, schema, maxOutputTokens }) {
  const generationConfig = {
    max_output_tokens: Math.max(maxOutputTokens, 2048)
  };
  if (/^gemini-4-/i.test(model)) {
    generationConfig.thinking_level = 'low';
  }

  return client.interactions.create(
    {
      model,
      input: prompt,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema
      },
      generation_config: generationConfig,
      store: false
    },
    // Disable SDK auto-retries to avoid Node 22 Request.clone() "TypeError: unusable" on 429/5xx.
    { retries: { strategy: 'none' } }
  );
}

async function runStructuredJson({ systemInstruction, prompt, schema, maxOutputTokens = 2048 }) {
  if (customAiRunner) {
    return customAiRunner({ systemInstruction, prompt, schema, maxOutputTokens });
  }

  if (!isAiConfigured()) {
    throw new AppError(
      'Gemini API key is not configured on the server. Add GEMINI_API_KEY to your .env file.',
      503
    );
  }

  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY.trim() });
  const primaryModel = getModelName();

  try {
    let interaction;
    try {
      interaction = await callModelStructured(client, primaryModel, {
        systemInstruction,
        prompt,
        schema,
        maxOutputTokens
      });
    } catch (primaryErr) {
      if (isRateLimitError(primaryErr) && primaryModel !== FALLBACK_MODEL) {
        interaction = await callModelStructured(client, FALLBACK_MODEL, {
          systemInstruction,
          prompt,
          schema,
          maxOutputTokens
        });
      } else {
        throw primaryErr;
      }
    }

    const text = interaction && interaction.output_text ? interaction.output_text.trim() : '';
    if (!text) {
      if (interaction && interaction.status === 'incomplete') {
        throw new AppError('AI response exceeded token budget before completing. Please try again.', 502);
      }
      throw new AppError('AI returned an empty response. Please try again.', 502);
    }

    return JSON.parse(text);
  } catch (err) {
    if (err instanceof AppError) throw err;
    const status = err.statusCode || err.status;
    const msg = sanitizeAiErrorMessage(err);
    if (status === 429 || /rate limit|quota|too_many_requests/i.test(msg)) {
      throw new AppError('AI rate limit reached. Please wait a moment and try again.', 429);
    }
    if (
      status === 401 ||
      status === 403 ||
      /api_key_invalid|api key not valid|api key|unauthorized|permission/i.test(msg)
    ) {
      throw new AppError('Invalid Gemini API key or insufficient permissions. Check GEMINI_API_KEY in .env.', 502);
    }
    if (err instanceof SyntaxError) {
      throw new AppError('AI response could not be parsed cleanly. Please try again.', 502);
    }
    throw new AppError(`AI request failed: ${msg}`, 502);
  }
}

function clampMinutes(value, fallback = 30, max = 480) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(5, Math.min(max, Math.round(num)));
}

function safeDueIso(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  try {
    const parsed = parseDueDate(trimmed);
    return parsed ? parsed.toISOString().slice(0, 10) : null;
  } catch {
    return null;
  }
}

function safeTimeHHMM(value, fallback) {
  if (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

async function generateTaskFromPrompt(userPrompt, todayIso) {
  const schema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      priority: { type: 'string', enum: TASK_PRIORITIES },
      dueDate: { type: 'string' },
      category: { type: 'string' },
      estimatedMinutes: { type: 'integer' }
    },
    required: ['title', 'description', 'priority', 'dueDate', 'category', 'estimatedMinutes']
  };

  const raw = await runStructuredJson({
    systemInstruction:
      'You are TaskFlow AI, a productivity assistant. Convert a user natural-language task description into a clear, structured task JSON object. Use YYYY-MM-DD for dueDate (or empty string "" if no deadline is implied). Keep title concise (under 100 chars).',
    prompt: `Today is ${todayIso}. User request: "${userPrompt}"`,
    schema,
    maxOutputTokens: 2048
  });

  const title = String(raw.title || '').trim().slice(0, 140);
  if (!title) {
    throw new AppError('AI could not extract a valid task title from your prompt.', 422);
  }

  return {
    title,
    description: String(raw.description || '').trim().slice(0, 2000),
    priority: TASK_PRIORITIES.includes(raw.priority) ? raw.priority : 'medium',
    dueDate: safeDueIso(raw.dueDate),
    category: String(raw.category || 'General').trim().slice(0, 40) || 'General',
    estimatedMinutes: clampMinutes(raw.estimatedMinutes, 30, 1440)
  };
}

async function breakdownTaskWithAI(task, todayIso) {
  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      subtasks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            order: { type: 'integer' },
            title: { type: 'string' },
            description: { type: 'string' },
            priority: { type: 'string', enum: TASK_PRIORITIES },
            estimatedMinutes: { type: 'integer' }
          },
          required: ['order', 'title', 'description', 'priority', 'estimatedMinutes']
        }
      }
    },
    required: ['summary', 'subtasks']
  };

  const compactTask = serializeTasksForPrompt([task], 1)[0];

  const raw = await runStructuredJson({
    systemInstruction:
      'You are TaskFlow AI. Break down a single task into 3 to 6 concrete, sequential, actionable subtasks with realistic time estimates in minutes.',
    prompt: `Today is ${todayIso}. Break down this task:\n${JSON.stringify(compactTask)}`,
    schema,
    maxOutputTokens: 900
  });

  const subtasks = Array.isArray(raw.subtasks)
    ? raw.subtasks
        .map((sub, idx) => ({
          order: Number.isFinite(Number(sub.order)) ? Number(sub.order) : idx + 1,
          title: String(sub.title || '').trim().slice(0, 140),
          description: String(sub.description || '').trim().slice(0, 500),
          priority: TASK_PRIORITIES.includes(sub.priority) ? sub.priority : task.priority || 'medium',
          estimatedMinutes: clampMinutes(sub.estimatedMinutes, 25, 240)
        }))
        .filter((s) => s.title.length > 0)
        .sort((a, b) => a.order - b.order)
        .slice(0, 8)
    : [];

  if (subtasks.length === 0) {
    throw new AppError('AI could not generate subtasks for this item.', 422);
  }

  return {
    summary: String(raw.summary || 'Suggested step-by-step execution plan').trim().slice(0, 400),
    subtasks
  };
}

async function prioritizeTasksWithAI({ userId, tasks, todayIso, forceRefresh = false }) {
  const pendingTasks = tasks.filter((t) => t.status !== 'completed');
  if (pendingTasks.length === 0) {
    return {
      topTaskId: null,
      summary: 'You have no pending tasks right now. Great job staying caught up!',
      recommendations: []
    };
  }

  const cacheKey = getCacheKey(userId, 'smart-priority', {
    todayIso,
    sig: computeTaskSignature(pendingTasks)
  });

  if (!forceRefresh) {
    const cached = getCached(cacheKey);
    if (cached) return cached;
  }

  const validIds = new Set(pendingTasks.map((t) => t._id.toString()));
  const compactPending = serializeTasksForPrompt(pendingTasks, 35);

  const schema = {
    type: 'object',
    properties: {
      topTaskId: { type: 'string' },
      summary: { type: 'string' },
      recommendations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            taskId: { type: 'string' },
            rank: { type: 'integer' },
            urgencyLabel: { type: 'string' },
            reason: { type: 'string' },
            suggestedAction: { type: 'string' }
          },
          required: ['taskId', 'rank', 'urgencyLabel', 'reason', 'suggestedAction']
        }
      }
    },
    required: ['topTaskId', 'summary', 'recommendations']
  };

  const raw = await runStructuredJson({
    systemInstruction:
      'You are TaskFlow AI Smart Prioritizer. Rank the top pending tasks (up to 6) considering overdue status, upcoming due dates, priority level, current status (in_progress vs todo), and workload. Only reference task IDs present in the provided list.',
    prompt: `Today is ${todayIso}. Pending tasks (${pendingTasks.length} total):\n${JSON.stringify(compactPending)}`,
    schema,
    maxOutputTokens: 1000
  });

  const recommendations = Array.isArray(raw.recommendations)
    ? raw.recommendations
        .filter((rec) => validIds.has(String(rec.taskId || '')))
        .slice(0, 6)
        .map((rec, idx) => ({
          taskId: String(rec.taskId),
          rank: idx + 1,
          urgencyLabel: String(rec.urgencyLabel || 'Recommended').trim().slice(0, 32),
          reason: String(rec.reason || '').trim().slice(0, 260),
          suggestedAction: String(rec.suggestedAction || '').trim().slice(0, 160)
        }))
    : [];

  const topTaskId = validIds.has(String(raw.topTaskId || ''))
    ? String(raw.topTaskId)
    : recommendations[0]?.taskId || pendingTasks[0]._id.toString();

  const result = {
    topTaskId,
    summary: String(raw.summary || 'Prioritized based on deadlines, importance, and active progress.').trim().slice(0, 400),
    recommendations
  };

  setCached(cacheKey, result);
  return result;
}

async function askProductivityAssistant({ question, history = [], tasks, stats, todayIso }) {
  const validIds = new Set(tasks.map((t) => t._id.toString()));
  const compactTasks = serializeTasksForPrompt(tasks, 45);
  const compactHistory = Array.isArray(history)
    ? history
        .slice(-4)
        .map((turn) => ({
          role: turn.role === 'assistant' ? 'assistant' : 'user',
          text: String(turn.text || '').slice(0, 350)
        }))
    : [];

  const schema = {
    type: 'object',
    properties: {
      answer: { type: 'string' },
      highlightedTaskIds: { type: 'array', items: { type: 'string' } },
      followUpSuggestions: { type: 'array', items: { type: 'string' } }
    },
    required: ['answer', 'highlightedTaskIds', 'followUpSuggestions']
  };

  const raw = await runStructuredJson({
    systemInstruction:
      'You are TaskFlow AI Productivity Assistant. Answer the user accurately using ONLY their actual task data and statistics provided. Never invent tasks. Be concise, practical, and structured with clear bullet points when helpful.',
    prompt: `Today is ${todayIso}.
Stats: ${JSON.stringify(stats)}
User tasks: ${JSON.stringify(compactTasks)}
Recent chat history: ${JSON.stringify(compactHistory)}
User question: "${question}"`,
    schema,
    maxOutputTokens: 900
  });

  return {
    answer: String(raw.answer || '').trim() || 'I reviewed your tasks, but could not form a response. Please rephrase your question.',
    highlightedTaskIds: Array.isArray(raw.highlightedTaskIds)
      ? raw.highlightedTaskIds.map(String).filter((id) => validIds.has(id)).slice(0, 6)
      : [],
    followUpSuggestions: Array.isArray(raw.followUpSuggestions)
      ? raw.followUpSuggestions.map((s) => String(s).trim().slice(0, 80)).filter(Boolean).slice(0, 3)
      : []
  };
}

async function generateInsightsNarrative({ userId, analytics, tasks, todayIso }) {
  const cacheKey = getCacheKey(userId, 'insights', {
    todayIso,
    sig: computeTaskSignature(tasks)
  });
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const schema = {
    type: 'object',
    properties: {
      weeklySummary: { type: 'string' },
      strengths: { type: 'array', items: { type: 'string' } },
      bottlenecks: { type: 'array', items: { type: 'string' } },
      suggestions: { type: 'array', items: { type: 'string' } }
    },
    required: ['weeklySummary', 'strengths', 'bottlenecks', 'suggestions']
  };

  const compactSummary = {
    completionRate: analytics.completionRate,
    total: analytics.total,
    completed: analytics.completed,
    todo: analytics.todo,
    in_progress: analytics.in_progress,
    overdue: analytics.overdue,
    dueToday: analytics.dueToday,
    weeklyTrend: analytics.weeklyTrend,
    priorityBreakdown: analytics.priorityBreakdown,
    fallingBehindTitles: analytics.fallingBehind.slice(0, 6).map((t) => `${t.title} (${t.priority}, ${t.reason})`)
  };

  const raw = await runStructuredJson({
    systemInstruction:
      'You are TaskFlow AI Analytics Coach. Summarize the user’s productivity trends, highlight strengths, identify where they are falling behind, and give concrete improvement suggestions grounded in the numbers.',
    prompt: `Today is ${todayIso}. User productivity metrics:\n${JSON.stringify(compactSummary)}`,
    schema,
    maxOutputTokens: 700
  });

  const result = {
    weeklySummary: String(raw.weeklySummary || '').trim().slice(0, 500),
    strengths: Array.isArray(raw.strengths) ? raw.strengths.map((s) => String(s).trim()).filter(Boolean).slice(0, 4) : [],
    bottlenecks: Array.isArray(raw.bottlenecks) ? raw.bottlenecks.map((s) => String(s).trim()).filter(Boolean).slice(0, 4) : [],
    suggestions: Array.isArray(raw.suggestions) ? raw.suggestions.map((s) => String(s).trim()).filter(Boolean).slice(0, 4) : []
  };

  setCached(cacheKey, result);
  return result;
}

async function generateSmartSchedule({ tasks, targetDate, workStart, workEnd, todayIso }) {
  const pendingTasks = tasks.filter((t) => t.status !== 'completed');
  if (pendingTasks.length === 0) {
    return {
      targetDate,
      scheduleSummary: 'All tasks are completed! No pending tasks to schedule.',
      totalPlannedMinutes: 0,
      slots: [],
      unscheduledTaskIds: []
    };
  }

  const validPendingMap = new Map(pendingTasks.map((t) => [t._id.toString(), t]));
  const compactPending = serializeTasksForPrompt(pendingTasks, 25);

  const schema = {
    type: 'object',
    properties: {
      scheduleSummary: { type: 'string' },
      slots: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            taskId: { type: 'string' },
            startTime: { type: 'string' },
            endTime: { type: 'string' },
            durationMinutes: { type: 'integer' },
            rationale: { type: 'string' }
          },
          required: ['taskId', 'startTime', 'endTime', 'durationMinutes', 'rationale']
        }
      },
      unscheduledTaskIds: { type: 'array', items: { type: 'string' } }
    },
    required: ['scheduleSummary', 'slots', 'unscheduledTaskIds']
  };

  const raw = await runStructuredJson({
    systemInstruction:
      'You are TaskFlow AI Smart Scheduler. Build a realistic daily time-blocked schedule using 24h HH:MM format within the user work window. Only schedule tasks from the provided pending list. Prioritize overdue, due-today, and high-priority tasks, leave short buffers between deep blocks, and never schedule completed tasks.',
    prompt: `Today is ${todayIso}. Target schedule date: ${targetDate}. Available work window: ${workStart} to ${workEnd}.
Pending tasks: ${JSON.stringify(compactPending)}`,
    schema,
    maxOutputTokens: 1000
  });

  const slots = Array.isArray(raw.slots)
    ? raw.slots
        .filter((slot) => validPendingMap.has(String(slot.taskId || '')))
        .slice(0, 12)
        .map((slot) => {
          const task = validPendingMap.get(String(slot.taskId));
          return {
            taskId: task._id.toString(),
            taskTitle: task.title,
            priority: task.priority,
            dueDate: formatDateIso(task.dueDate),
            startTime: safeTimeHHMM(slot.startTime, workStart),
            endTime: safeTimeHHMM(slot.endTime, workEnd),
            durationMinutes: clampMinutes(slot.durationMinutes, task.estimatedMinutes || 30, 360),
            rationale: String(slot.rationale || '').trim().slice(0, 200)
          };
        })
    : [];

  const totalPlannedMinutes = slots.reduce((sum, s) => sum + s.durationMinutes, 0);
  const unscheduledTaskIds = Array.isArray(raw.unscheduledTaskIds)
    ? raw.unscheduledTaskIds.map(String).filter((id) => validPendingMap.has(id))
    : [];

  return {
    targetDate,
    scheduleSummary: String(raw.scheduleSummary || `Proposed schedule for ${targetDate}`).trim().slice(0, 400),
    totalPlannedMinutes,
    slots,
    unscheduledTaskIds
  };
}

const ALLOWED_DUE_RANGES = ['all', 'overdue', 'today', 'this_week', 'next_week', 'this_month', 'last_month', 'custom', 'none'];
const ALLOWED_SORTS = ['dueDate_asc', 'dueDate_desc', 'priority_desc', 'newest', 'oldest'];

async function parseNaturalLanguageSearch(query, todayIso) {
  const schema = {
    type: 'object',
    properties: {
      interpretation: { type: 'string' },
      status: { type: 'string', enum: ['all', 'pending', ...TASK_STATUSES] },
      priority: { type: 'string', enum: ['all', ...TASK_PRIORITIES] },
      dueRange: { type: 'string', enum: ALLOWED_DUE_RANGES },
      dateFrom: { type: 'string' },
      dateTo: { type: 'string' },
      category: { type: 'string' },
      keywords: { type: 'array', items: { type: 'string' } },
      sort: { type: 'string', enum: ALLOWED_SORTS }
    },
    required: ['interpretation', 'status', 'priority', 'dueRange', 'dateFrom', 'dateTo', 'category', 'keywords', 'sort']
  };

  const raw = await runStructuredJson({
    systemInstruction:
      'You translate natural-language task search queries into structured MongoDB filter parameters. Use "pending" for unfinished/incomplete/open tasks. Use dueRange "last_month", "this_month", "this_week", "next_week", "today", "overdue", "custom", "none", or "all". Use YYYY-MM-DD for dateFrom/dateTo when dueRange is custom, otherwise empty string "". Leave category as empty string "" unless a specific category is requested. Put topic words (like "assignment", "report") into keywords; do not put filter words like "high priority", "overdue", "unfinished", "this week" into keywords.',
    prompt: `Today is ${todayIso}. User search query: "${query}"`,
    schema,
    maxOutputTokens: 2048
  });

  const normalizedCategory = String(raw.category || '').trim().slice(0, 40);
  const category = /^(all|any|none)$/i.test(normalizedCategory) ? '' : normalizedCategory;

  return {
    interpretation: String(raw.interpretation || `Filtered results for "${query}"`).trim().slice(0, 180),
    status: ['all', 'pending', ...TASK_STATUSES].includes(raw.status) ? raw.status : 'all',
    priority: ['all', ...TASK_PRIORITIES].includes(raw.priority) ? raw.priority : 'all',
    dueRange: ALLOWED_DUE_RANGES.includes(raw.dueRange) ? raw.dueRange : 'all',
    dateFrom: safeDueIso(raw.dateFrom),
    dateTo: safeDueIso(raw.dateTo),
    category,
    keywords: Array.isArray(raw.keywords)
      ? raw.keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 5)
      : [],
    sort: ALLOWED_SORTS.includes(raw.sort) ? raw.sort : 'dueDate_asc'
  };
}

module.exports = {
  isAiConfigured,
  getModelName,
  setAiRunner,
  clearAiCache,
  serializeTasksForPrompt,
  generateTaskFromPrompt,
  breakdownTaskWithAI,
  prioritizeTasksWithAI,
  askProductivityAssistant,
  generateInsightsNarrative,
  generateSmartSchedule,
  parseNaturalLanguageSearch
};
