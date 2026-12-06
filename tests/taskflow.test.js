const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_taskflow_suite';

const app = require('../server/app');
const { isValidEmail, parseDueDate, AppError } = require('../server/utils/validation');
const {
  computeStats,
  filterAndSortTasks,
  validateTaskPayload
} = require('../server/controllers/taskController');
const { signToken, requireAuth } = require('../server/middleware/auth');

test('validation: isValidEmail accepts valid addresses and rejects invalid ones', () => {
  assert.equal(isValidEmail('alex@example.com'), true);
  assert.equal(isValidEmail('  Alex.User+work@sub.domain.co  '), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('missing@domain'), false);
  assert.equal(isValidEmail(null), false);
});

test('validation: parseDueDate normalizes YYYY-MM-DD to UTC noon and rejects invalid input', () => {
  assert.equal(parseDueDate(''), null);
  assert.equal(parseDueDate(null), null);

  const parsed = parseDueDate('2026-12-15');
  assert.ok(parsed instanceof Date);
  assert.equal(parsed.toISOString(), '2026-12-15T12:00:00.000Z');

  assert.throws(() => parseDueDate('2026-02-30'), AppError);
  assert.throws(() => parseDueDate('invalid-date'), AppError);
});

test('taskController: validateTaskPayload validates fields for create and update', () => {
  const created = validateTaskPayload({
    title: '  Ship TaskFlow  ',
    description: '  Finish docs  ',
    status: 'in_progress',
    priority: 'high',
    dueDate: '2026-12-20'
  });

  assert.equal(created.title, 'Ship TaskFlow');
  assert.equal(created.description, 'Finish docs');
  assert.equal(created.status, 'in_progress');
  assert.equal(created.priority, 'high');
  assert.equal(created.dueDate.toISOString(), '2026-12-20T12:00:00.000Z');

  assert.throws(() => validateTaskPayload({ title: '   ' }), AppError);
  assert.throws(() => validateTaskPayload({ title: 'Ok', status: 'archived' }), AppError);
  assert.throws(() => validateTaskPayload({ title: 'Ok', priority: 'urgent' }), AppError);

  const partialUpdate = validateTaskPayload({ status: 'completed' }, { isUpdate: true });
  assert.deepEqual(partialUpdate, { status: 'completed' });
});

test('taskController: computeStats counts statuses, overdue, and dueToday accurately', () => {
  const now = new Date('2026-12-05T10:00:00.000Z');
  const tasks = [
    { status: 'todo', dueDate: '2026-12-04T12:00:00.000Z' }, // overdue
    { status: 'in_progress', dueDate: '2026-12-05T12:00:00.000Z' }, // due today
    { status: 'completed', dueDate: '2026-12-01T12:00:00.000Z' }, // completed (not overdue)
    { status: 'todo', dueDate: '2026-12-10T12:00:00.000Z' } // upcoming
  ];

  const stats = computeStats(tasks, now);
  assert.deepEqual(stats, {
    total: 4,
    todo: 2,
    in_progress: 1,
    completed: 1,
    overdue: 1,
    dueToday: 1
  });
});

test('taskController: filterAndSortTasks filters and sorts by priority descending', () => {
  const now = new Date('2026-12-05T10:00:00.000Z');
  const tasks = [
    {
      _id: '1',
      title: 'Low task',
      description: 'alpha',
      status: 'todo',
      priority: 'low',
      dueDate: '2026-12-06T12:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z'
    },
    {
      _id: '2',
      title: 'High priority fix',
      description: 'urgent bug',
      status: 'in_progress',
      priority: 'high',
      dueDate: '2026-12-07T12:00:00.000Z',
      createdAt: '2026-12-02T00:00:00.000Z'
    },
    {
      _id: '3',
      title: 'Medium priority task',
      description: 'urgent review',
      status: 'todo',
      priority: 'medium',
      dueDate: '2026-12-05T12:00:00.000Z',
      createdAt: '2026-12-03T00:00:00.000Z'
    }
  ];

  const prioritySorted = filterAndSortTasks(tasks, { sort: 'priority_desc' }, now);
  assert.deepEqual(
    prioritySorted.map((t) => t._id),
    ['2', '3', '1']
  );

  const searched = filterAndSortTasks(tasks, { search: 'urgent', status: 'todo' }, now);
  assert.deepEqual(
    searched.map((t) => t._id),
    ['3']
  );
});

test('auth middleware: signToken signs JWT and requireAuth rejects missing or invalid tokens', async () => {
  const token = signToken('507f1f77bcf86cd799439011');
  assert.equal(typeof token, 'string');
  assert.equal(token.split('.').length, 3);

  let capturedError = null;
  await requireAuth({ headers: {} }, {}, (err) => {
    capturedError = err;
  });
  assert.equal(capturedError.statusCode, 401);

  capturedError = null;
  await requireAuth({ headers: { authorization: 'Bearer invalid.jwt.token' } }, {}, (err) => {
    capturedError = err;
  });
  assert.equal(capturedError.statusCode, 401);
});

test('Express HTTP app: serves health endpoint, frontend HTML, and protects /api/tasks', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');

    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /TaskFlow/);

    const tasksRes = await fetch(`${baseUrl}/api/tasks`);
    assert.equal(tasksRes.status, 401);

    const notFoundRes = await fetch(`${baseUrl}/api/nonexistent`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

const aiService = require('../server/services/aiService');
const { computeAnalytics, applyNaturalLanguageFilters } = require('../server/controllers/aiController');

test('taskController: validateTaskPayload accepts AI-extended fields (category, estimatedMinutes, scheduledSlot)', () => {
  const payload = validateTaskPayload({
    title: 'Database assignment',
    category: 'Study',
    estimatedMinutes: 90,
    scheduledSlot: { date: '2026-12-06', startTime: '09:00', endTime: '10:30' }
  });

  assert.equal(payload.category, 'Study');
  assert.equal(payload.estimatedMinutes, 90);
  assert.deepEqual(payload.scheduledSlot, {
    date: '2026-12-06',
    startTime: '09:00',
    endTime: '10:30'
  });

  assert.throws(() => validateTaskPayload({ title: 'Bad time', estimatedMinutes: 5000 }), AppError);
});

test('aiService: detects placeholder API key and rejects unconfigured calls with 503', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'your_gemini_api_key_here';
  aiService.setAiRunner(null);

  try {
    assert.equal(aiService.isAiConfigured(), false);
    await assert.rejects(
      () => aiService.generateTaskFromPrompt('Finish report tomorrow', '2026-12-05'),
      (err) => err instanceof AppError && err.statusCode === 503
    );
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('aiService: validates and sanitizes AI outputs across generator, breakdown, priority, assistant, scheduler, and search', async () => {
  aiService.clearAiCache();
  const sampleTasks = [
    {
      _id: '507f1f77bcf86cd799439011',
      title: 'Finish algorithm homework',
      description: 'Graphs chapter',
      status: 'todo',
      priority: 'high',
      dueDate: '2026-12-06T12:00:00.000Z',
      category: 'Study',
      estimatedMinutes: 60
    },
    {
      _id: '507f1f77bcf86cd799439012',
      title: 'Completed task',
      description: 'Already done',
      status: 'completed',
      priority: 'low',
      dueDate: '2026-12-04T12:00:00.000Z',
      category: 'General',
      estimatedMinutes: 15
    }
  ];

  try {
    // 1. Task generator
    aiService.setAiRunner(async () => ({
      title: '  Complete college assignment  ',
      description: 'Write report and submit PDF',
      priority: 'invalid_prio',
      dueDate: '2026-12-11',
      category: 'Study',
      estimatedMinutes: 9999
    }));
    const generated = await aiService.generateTaskFromPrompt('Complete my college assignment by Friday', '2026-12-05');
    assert.equal(generated.title, 'Complete college assignment');
    assert.equal(generated.priority, 'medium');
    assert.equal(generated.dueDate, '2026-12-11');
    assert.equal(generated.estimatedMinutes, 1440);

    // 2. Breakdown
    aiService.setAiRunner(async () => ({
      summary: 'Two-step plan',
      subtasks: [
        { order: 2, title: 'Step two', description: 'Verify', priority: 'medium', estimatedMinutes: 20 },
        { order: 1, title: 'Step one', description: 'Outline', priority: 'high', estimatedMinutes: 25 }
      ]
    }));
    const breakdown = await aiService.breakdownTaskWithAI(sampleTasks[0], '2026-12-05');
    assert.equal(breakdown.subtasks[0].title, 'Step one');
    assert.equal(breakdown.subtasks[1].title, 'Step two');

    // 3. Smart priority filters out unknown/completed IDs
    aiService.setAiRunner(async () => ({
      topTaskId: 'hallucinated_id',
      summary: 'Focus on homework first',
      recommendations: [
        { taskId: '507f1f77bcf86cd799439011', rank: 1, urgencyLabel: 'Urgent', reason: 'Due tomorrow', suggestedAction: 'Start now' },
        { taskId: '507f1f77bcf86cd799439012', rank: 2, urgencyLabel: 'Done', reason: 'Should be filtered out', suggestedAction: 'Ignore' }
      ]
    }));
    const prioPlan = await aiService.prioritizeTasksWithAI({
      userId: 'user1',
      tasks: sampleTasks,
      todayIso: '2026-12-05'
    });
    assert.equal(prioPlan.topTaskId, '507f1f77bcf86cd799439011');
    assert.equal(prioPlan.recommendations.length, 1);

    // 4. Smart scheduler excludes completed tasks
    aiService.setAiRunner(async () => ({
      scheduleSummary: 'Morning focus plan',
      slots: [
        { taskId: '507f1f77bcf86cd799439011', startTime: '09:00', endTime: '10:00', durationMinutes: 60, rationale: 'High priority' },
        { taskId: '507f1f77bcf86cd799439012', startTime: '10:15', endTime: '10:30', durationMinutes: 15, rationale: 'Completed - must filter' }
      ],
      unscheduledTaskIds: []
    }));
    const schedule = await aiService.generateSmartSchedule({
      tasks: sampleTasks,
      targetDate: '2026-12-05',
      workStart: '09:00',
      workEnd: '18:00',
      todayIso: '2026-12-05'
    });
    assert.equal(schedule.slots.length, 1);
    assert.equal(schedule.slots[0].taskId, '507f1f77bcf86cd799439011');

    // 5. Assistant & NL search
    aiService.setAiRunner(async () => ({
      answer: 'Work on your algorithm homework first.',
      highlightedTaskIds: ['507f1f77bcf86cd799439011', 'invalid_id'],
      followUpSuggestions: ['Break down homework']
    }));
    const chat = await aiService.askProductivityAssistant({
      question: 'What should I work on today?',
      tasks: sampleTasks,
      stats: { total: 2, todo: 1, in_progress: 0, completed: 1, overdue: 0, dueToday: 0 },
      todayIso: '2026-12-05'
    });
    assert.deepEqual(chat.highlightedTaskIds, ['507f1f77bcf86cd799439011']);

    aiService.setAiRunner(async () => ({
      interpretation: 'High-priority pending tasks',
      status: 'pending',
      priority: 'high',
      dueRange: 'all',
      dateFrom: null,
      dateTo: null,
      category: '',
      keywords: [],
      sort: 'dueDate_asc'
    }));
    const parsedSearch = await aiService.parseNaturalLanguageSearch('Show my high-priority tasks', '2026-12-05');
    assert.equal(parsedSearch.status, 'pending');
    assert.equal(parsedSearch.priority, 'high');
  } finally {
    aiService.setAiRunner(null);
    aiService.clearAiCache();
  }
});

test('aiController: computeAnalytics and applyNaturalLanguageFilters work accurately on MongoDB-shaped data', () => {
  const now = new Date('2026-12-05T10:00:00.000Z');
  const tasks = [
    {
      _id: 'a1',
      title: 'Assignment 1',
      description: 'Math',
      status: 'todo',
      priority: 'high',
      category: 'Study',
      dueDate: '2026-12-04T12:00:00.000Z',
      createdAt: '2026-12-01T10:00:00.000Z',
      completedAt: null
    },
    {
      _id: 'a2',
      title: 'Monthly tax review',
      description: 'Receipt check',
      status: 'completed',
      priority: 'medium',
      category: 'Finance',
      dueDate: '2026-11-20T12:00:00.000Z',
      createdAt: '2026-11-15T10:00:00.000Z',
      completedAt: '2026-11-22T10:00:00.000Z'
    },
    {
      _id: 'a3',
      title: 'Weekly sprint plan',
      description: 'Draft notes',
      status: 'in_progress',
      priority: 'high',
      category: 'Work',
      dueDate: '2026-12-05T12:00:00.000Z',
      createdAt: '2026-12-05T08:00:00.000Z',
      completedAt: null
    }
  ];

  const analytics = computeAnalytics(tasks, now);
  assert.equal(analytics.completionRate, 33);
  assert.equal(analytics.weeklyTrend.length, 7);
  assert.equal(analytics.fallingBehind.length, 1);
  assert.equal(analytics.fallingBehind[0].reason, 'Overdue');

  const highPending = applyNaturalLanguageFilters(
    tasks,
    { status: 'pending', priority: 'high', dueRange: 'all', keywords: [], sort: 'dueDate_asc' },
    now
  );
  assert.deepEqual(
    highPending.map((t) => t._id),
    ['a1', 'a3']
  );

  const completedLastMonth = applyNaturalLanguageFilters(
    tasks,
    { status: 'completed', priority: 'all', dueRange: 'last_month', keywords: [], sort: 'newest' },
    now
  );
  assert.deepEqual(
    completedLastMonth.map((t) => t._id),
    ['a2']
  );
});

test('Express HTTP app: protects all /api/ai/* endpoints with 401 when unauthenticated', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const endpoints = [
      ['GET', '/api/ai/status'],
      ['POST', '/api/ai/generate-task'],
      ['POST', '/api/ai/smart-priority'],
      ['POST', '/api/ai/assistant'],
      ['GET', '/api/ai/insights'],
      ['POST', '/api/ai/schedule'],
      ['POST', '/api/ai/search']
    ];

    for (const [method, endpoint] of endpoints) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({}) : undefined
      });
      assert.equal(res.status, 401, `Expected 401 for ${method} ${endpoint}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
