const TASK_STATUSES = ['todo', 'in_progress', 'completed'];
const TASK_PRIORITIES = ['low', 'medium', 'high'];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class AppError extends Error {
  constructor(message, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'AppError';
  }
}

function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim());
}

/**
 * Parse an optional due date string (e.g. "2026-12-10" or ISO timestamp).
 * Returns null if empty/null, a Date instance if valid, or throws AppError(400) if invalid.
 */
function parseDueDate(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  if (typeof value !== 'string' && !(value instanceof Date)) {
    throw new AppError('Invalid due date format', 400);
  }

  // Date-only strings from <input type="date"> ("YYYY-MM-DD") are normalized to UTC noon
  // so timezone offsets do not shift the calendar day across regions.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [year, month, day] = value.trim().split('-').map(Number);
    const normalized = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
    if (
      Number.isNaN(normalized.getTime()) ||
      normalized.getUTCFullYear() !== year ||
      normalized.getUTCMonth() !== month - 1 ||
      normalized.getUTCDate() !== day
    ) {
      throw new AppError('Invalid due date', 400);
    }
    return normalized;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError('Invalid due date', 400);
  }
  return parsed;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = {
  TASK_STATUSES,
  TASK_PRIORITIES,
  AppError,
  isValidEmail,
  parseDueDate,
  escapeRegex
};
