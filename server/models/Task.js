const mongoose = require('mongoose');
const { TASK_STATUSES, TASK_PRIORITIES } = require('../utils/validation');

const taskSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      minlength: [1, 'Task title cannot be empty'],
      maxlength: [140, 'Task title cannot exceed 140 characters']
    },
    description: {
      type: String,
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
      default: ''
    },
    status: {
      type: String,
      enum: {
        values: TASK_STATUSES,
        message: 'Status must be todo, in_progress, or completed'
      },
      default: 'todo'
    },
    priority: {
      type: String,
      enum: {
        values: TASK_PRIORITIES,
        message: 'Priority must be low, medium, or high'
      },
      default: 'medium'
    },
    dueDate: {
      type: Date,
      default: null
    },
    category: {
      type: String,
      trim: true,
      maxlength: [40, 'Category cannot exceed 40 characters'],
      default: ''
    },
    estimatedMinutes: {
      type: Number,
      min: [1, 'Estimated minutes must be at least 1'],
      max: [1440, 'Estimated minutes cannot exceed 1440'],
      default: null
    },
    parentTask: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null
    },
    scheduledSlot: {
      type: {
        date: { type: String, trim: true, default: '' },
        startTime: { type: String, trim: true, default: '' },
        endTime: { type: String, trim: true, default: '' }
      },
      default: null
    },
    completedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

taskSchema.index({ user: 1, status: 1, priority: 1, dueDate: 1 });

module.exports = mongoose.model('Task', taskSchema);
