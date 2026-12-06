(function (window) {
  const STATUS_LABELS = {
    todo: 'To Do',
    in_progress: 'In Progress',
    completed: 'Completed'
  };

  const PRIORITY_LABELS = {
    high: 'High',
    medium: 'Medium',
    low: 'Low'
  };

  const NAV_TITLES = {
    all: ['All Tasks', 'Plan, prioritize, and track everything in one place'],
    today: ['Due Today', 'Focus on tasks scheduled for today'],
    overdue: ['Overdue Tasks', 'Items past their due date that need attention'],
    upcoming: ['Upcoming Tasks', 'Tasks scheduled beyond today'],
    'status:todo': ['To Do', 'Tasks waiting to be started'],
    'status:in_progress': ['In Progress', 'Tasks currently underway'],
    'status:completed': ['Completed', 'Finished tasks across your workspace']
  };

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toInputDateValue(isoDate) {
    if (!isoDate) return '';
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '';
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getTodayInputDate(offsetDays = 0) {
    const now = new Date();
    const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
    return target.toISOString().slice(0, 10);
  }

  function formatDueDate(isoDate, status) {
    if (!isoDate) {
      return { text: 'No due date', className: '' };
    }

    const due = new Date(isoDate);
    if (Number.isNaN(due.getTime())) {
      return { text: 'No due date', className: '' };
    }

    const now = new Date();
    const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const dueStart = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
    const diffDays = Math.round((dueStart - todayStart) / 86400000);

    const formatted = due.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: due.getUTCFullYear() !== now.getUTCFullYear() ? 'numeric' : undefined,
      timeZone: 'UTC'
    });

    if (status !== 'completed') {
      if (diffDays < 0) {
        return { text: `Overdue (${formatted})`, className: 'overdue' };
      }
      if (diffDays === 0) {
        return { text: 'Due Today', className: 'today' };
      }
      if (diffDays === 1) {
        return { text: 'Tomorrow', className: '' };
      }
    }

    return { text: formatted, className: '' };
  }

  function initTasks({ showToast, closeSidebar, onShowTasksWorkspace, onBreakDownTask }) {
    const state = {
      tasks: [],
      stats: { total: 0, todo: 0, in_progress: 0, completed: 0, overdue: 0, dueToday: 0 },
      nav: 'all',
      status: 'all',
      priority: 'all',
      due: 'all',
      search: '',
      sort: 'dueDate_asc',
      layout: localStorage.getItem('taskflow_layout') || 'list',
      pendingDeleteId: null,
      aiSearchActive: false,
      aiSearchMode: false,
      aiRanks: new Map()
    };

    const viewTitle = document.getElementById('view-title');
    const viewSubtitle = document.getElementById('view-subtitle');
    const searchInput = document.getElementById('search-input');
    const filterStatus = document.getElementById('filter-status');
    const filterPriority = document.getElementById('filter-priority');
    const sortSelect = document.getElementById('sort-select');
    const resetFiltersBtn = document.getElementById('reset-filters-btn');

    const viewListBtn = document.getElementById('view-list-btn');
    const viewBoardBtn = document.getElementById('view-board-btn');
    const listContainer = document.getElementById('task-list-container');
    const boardContainer = document.getElementById('task-board-container');
    const emptyState = document.getElementById('empty-state');
    const emptyTitle = document.getElementById('empty-title');
    const emptyDescription = document.getElementById('empty-description');
    const tasksLoading = document.getElementById('tasks-loading');

    const taskModal = document.getElementById('task-modal');
    const taskModalTitle = document.getElementById('task-modal-title');
    const taskForm = document.getElementById('task-form');
    const taskFormError = document.getElementById('task-form-error');
    const taskIdInput = document.getElementById('task-id');
    const taskTitleInput = document.getElementById('task-title');
    const taskDescInput = document.getElementById('task-description');
    const taskStatusInput = document.getElementById('task-status');
    const taskPriorityInput = document.getElementById('task-priority');
    const taskDueDateInput = document.getElementById('task-due-date');
    const taskCategoryInput = document.getElementById('task-category');
    const taskEstimatedMinutesInput = document.getElementById('task-estimated-minutes');
    const taskSubmitBtn = document.getElementById('task-submit-btn');

    const deleteModal = document.getElementById('delete-modal');
    const deleteTaskName = document.getElementById('delete-task-name');
    const confirmDeleteBtn = document.getElementById('confirm-delete-btn');

    let searchTimer = null;

    function updateLayoutButtons() {
      const isList = state.layout === 'list';
      viewListBtn.classList.toggle('active', isList);
      viewBoardBtn.classList.toggle('active', !isList);
    }

    function updateResetVisibility() {
      const hasCustomFilter =
        state.nav !== 'all' ||
        state.status !== 'all' ||
        state.priority !== 'all' ||
        state.due !== 'all' ||
        state.search !== '';
      resetFiltersBtn.classList.toggle('hidden', !hasCustomFilter);
    }

    function renderStats() {
      const { stats } = state;
      document.getElementById('stat-total').textContent = stats.total;
      document.getElementById('stat-in-progress').textContent = stats.in_progress;
      document.getElementById('stat-completed').textContent = stats.completed;
      document.getElementById('stat-overdue').textContent = stats.overdue;
      document.getElementById('stat-due-today-hint').textContent = `${stats.dueToday} due today`;

      const pct = stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
      document.getElementById('completion-progress-bar').style.width = `${pct}%`;

      document.getElementById('nav-count-all').textContent = stats.total;
      document.getElementById('nav-count-today').textContent = stats.dueToday;
      document.getElementById('nav-count-overdue').textContent = stats.overdue;
      document.getElementById('nav-count-todo').textContent = stats.todo;
      document.getElementById('nav-count-in_progress').textContent = stats.in_progress;
      document.getElementById('nav-count-completed').textContent = stats.completed;
    }

    function buildTaskCardHtml(task, { compact = false } = {}) {
      const isCompleted = task.status === 'completed';
      const due = formatDueDate(task.dueDate, task.status);
      const safeTitle = escapeHtml(task.title);
      const safeDesc = escapeHtml(task.description || '');
      const statusLabel = STATUS_LABELS[task.status] || 'To Do';
      const priorityLabel = PRIORITY_LABELS[task.priority] || 'Medium';
      const aiRankInfo = !isCompleted ? state.aiRanks.get(task._id) : null;
      const safeCategory = task.category ? escapeHtml(task.category) : '';
      const estMins = task.estimatedMinutes ? `${escapeHtml(task.estimatedMinutes)}m` : '';
      const slot =
        task.scheduledSlot && task.scheduledSlot.startTime && task.scheduledSlot.endTime
          ? `${escapeHtml(task.scheduledSlot.date || '')} ${escapeHtml(task.scheduledSlot.startTime)}-${escapeHtml(task.scheduledSlot.endTime)}`.trim()
          : '';

      return `
        <article class="task-card ${isCompleted ? 'is-completed' : ''} ${aiRankInfo && aiRankInfo.rank === 1 ? 'ai-top-pick-card' : ''}" data-task-id="${escapeHtml(task._id)}">
          <div class="task-card-left">
            <button
              type="button"
              class="task-check ${isCompleted ? 'checked' : ''}"
              data-action="toggle-complete"
              data-id="${escapeHtml(task._id)}"
              aria-label="${isCompleted ? 'Mark task as To Do' : 'Mark task as Completed'}"
              title="${isCompleted ? 'Mark as To Do' : 'Mark as Completed'}"
            >
              ${isCompleted ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6L9 17l-5-5"/></svg>' : ''}
            </button>
            <div class="task-body">
              <div class="task-title-row">
                <h3 class="task-title">${safeTitle}</h3>
                ${
                  aiRankInfo
                    ? `<span class="badge badge-ai-rank" title="${escapeHtml(aiRankInfo.reason || '')}">#${aiRankInfo.rank} ${escapeHtml(aiRankInfo.urgencyLabel || 'AI Pick')}</span>`
                    : ''
                }
              </div>
              ${safeDesc ? `<p class="task-desc">${safeDesc}</p>` : ''}
              <div class="task-meta">
                ${!compact ? `<span class="badge badge-status-${escapeHtml(task.status)}">${escapeHtml(statusLabel)}</span>` : ''}
                <span class="badge badge-priority-${escapeHtml(task.priority)}">${escapeHtml(priorityLabel)} Priority</span>
                <span class="badge badge-due ${escapeHtml(due.className)}">${escapeHtml(due.text)}</span>
                ${safeCategory ? `<span class="badge badge-category">${safeCategory}</span>` : ''}
                ${estMins ? `<span class="badge badge-estimate">~${estMins}</span>` : ''}
                ${slot ? `<span class="badge badge-schedule">${slot}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="task-actions">
            <button
              type="button"
              class="btn btn-ai-soft btn-xs"
              data-action="ai-breakdown"
              data-id="${escapeHtml(task._id)}"
              title="Break Down with AI"
            >
              Break Down with AI
            </button>
            <select
              class="quick-status-select"
              data-action="quick-status"
              data-id="${escapeHtml(task._id)}"
              aria-label="Change status for ${safeTitle}"
            >
              <option value="todo" ${task.status === 'todo' ? 'selected' : ''}>To Do</option>
              <option value="in_progress" ${task.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
              <option value="completed" ${task.status === 'completed' ? 'selected' : ''}>Completed</option>
            </select>
            <button type="button" class="icon-btn" data-action="edit" data-id="${escapeHtml(task._id)}" aria-label="Edit ${safeTitle}" title="Edit task">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
              </svg>
            </button>
            <button type="button" class="icon-btn danger" data-action="delete" data-id="${escapeHtml(task._id)}" aria-label="Delete ${safeTitle}" title="Delete task">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          </div>
        </article>
      `;
    }

    function renderTasks() {
      updateLayoutButtons();
      updateResetVisibility();

      if (state.tasks.length === 0) {
        listContainer.innerHTML = '';
        boardContainer.innerHTML = '';
        listContainer.classList.add('hidden');
        boardContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');

        const isFiltered =
          state.nav !== 'all' || state.status !== 'all' || state.priority !== 'all' || state.search !== '';
        emptyTitle.textContent = isFiltered ? 'No matching tasks' : 'No tasks yet';
        emptyDescription.textContent = isFiltered
          ? 'Try clearing or adjusting your active filters or search query.'
          : 'Create your first task to start organizing your workflow.';
        return;
      }

      emptyState.classList.add('hidden');

      if (state.layout === 'list') {
        boardContainer.classList.add('hidden');
        listContainer.classList.remove('hidden');
        listContainer.innerHTML = state.tasks.map((task) => buildTaskCardHtml(task)).join('');
      } else {
        listContainer.classList.add('hidden');
        boardContainer.classList.remove('hidden');

        const columns = [
          { key: 'todo', label: 'To Do' },
          { key: 'in_progress', label: 'In Progress' },
          { key: 'completed', label: 'Completed' }
        ];

        boardContainer.innerHTML = columns
          .map((col) => {
            const colTasks = state.tasks.filter((t) => t.status === col.key);
            return `
              <section class="board-column" aria-label="${col.label}">
                <div class="board-column-header">
                  <span>${col.label}</span>
                  <span class="nav-count">${colTasks.length}</span>
                </div>
                <div class="board-column-list">
                  ${
                    colTasks.length > 0
                      ? colTasks.map((t) => buildTaskCardHtml(t, { compact: true })).join('')
                      : '<p class="stat-hint">No tasks in this column</p>'
                  }
                </div>
              </section>
            `;
          })
          .join('');
      }
    }

    async function loadTasks() {
      if (!window.TaskFlowAPI.getToken()) {
        return;
      }
      tasksLoading.classList.remove('hidden');
      try {
        const data = await window.TaskFlowAPI.tasks.list({
          status: state.status,
          priority: state.priority,
          due: state.due,
          search: state.search,
          sort: state.sort
        });
        state.tasks = data.tasks || [];
        state.stats = data.stats || state.stats;
        renderStats();
        renderTasks();
      } catch (err) {
        showToast(err.message || 'Failed to load tasks', 'error');
      } finally {
        tasksLoading.classList.add('hidden');
      }
    }

    function openTaskModal(task = null) {
      taskFormError.classList.add('hidden');
      taskFormError.textContent = '';

      if (task) {
        taskModalTitle.textContent = 'Edit Task';
        taskSubmitBtn.textContent = 'Update Task';
        taskIdInput.value = task._id;
        taskTitleInput.value = task.title || '';
        taskDescInput.value = task.description || '';
        taskStatusInput.value = task.status || 'todo';
        taskPriorityInput.value = task.priority || 'medium';
        taskDueDateInput.value = toInputDateValue(task.dueDate);
        taskCategoryInput.value = task.category || '';
        taskEstimatedMinutesInput.value = task.estimatedMinutes || '';
      } else {
        taskModalTitle.textContent = 'New Task';
        taskSubmitBtn.textContent = 'Create Task';
        taskForm.reset();
        taskIdInput.value = '';
        taskStatusInput.value = state.status !== 'all' ? state.status : 'todo';
        taskPriorityInput.value = state.priority !== 'all' ? state.priority : 'medium';
        taskDueDateInput.value = state.due === 'today' ? getTodayInputDate(0) : '';
        taskCategoryInput.value = '';
        taskEstimatedMinutesInput.value = '';
      }

      taskModal.classList.remove('hidden');
      taskTitleInput.focus();
    }

    function closeModal(modalEl) {
      modalEl.classList.add('hidden');
    }

    function openDeleteModal(task) {
      state.pendingDeleteId = task._id;
      deleteTaskName.textContent = `"${task.title}"`;
      deleteModal.classList.remove('hidden');
    }

    async function handleQuickStatusChange(taskId, newStatus) {
      try {
        await window.TaskFlowAPI.tasks.update(taskId, { status: newStatus });
        showToast(`Task marked as ${STATUS_LABELS[newStatus] || newStatus}`, 'success');
        await loadTasks();
      } catch (err) {
        showToast(err.message || 'Could not update status', 'error');
        await loadTasks();
      }
    }

    function handleTaskSectionClick(event) {
      const btn = event.target.closest('[data-action]');
      if (!btn || btn.tagName === 'SELECT') return;

      const { action, id } = btn.dataset;
      const task = state.tasks.find((t) => t._id === id);
      if (!task) return;

      if (action === 'edit') {
        openTaskModal(task);
      } else if (action === 'delete') {
        openDeleteModal(task);
      } else if (action === 'ai-breakdown' && typeof onBreakDownTask === 'function') {
        onBreakDownTask(task);
      } else if (action === 'toggle-complete') {
        const nextStatus = task.status === 'completed' ? 'todo' : 'completed';
        handleQuickStatusChange(id, nextStatus);
      }
    }

    function handleTaskSectionChange(event) {
      const select = event.target.closest('select[data-action="quick-status"]');
      if (!select) return;
      handleQuickStatusChange(select.dataset.id, select.value);
    }

    listContainer.addEventListener('click', handleTaskSectionClick);
    boardContainer.addEventListener('click', handleTaskSectionClick);
    listContainer.addEventListener('change', handleTaskSectionChange);
    boardContainer.addEventListener('change', handleTaskSectionChange);

    document.getElementById('new-task-btn').addEventListener('click', () => openTaskModal());
    document.getElementById('empty-create-btn').addEventListener('click', () => openTaskModal());

    document.querySelectorAll('[data-quick-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.quickDate;
        if (kind === 'today') taskDueDateInput.value = getTodayInputDate(0);
        else if (kind === 'tomorrow') taskDueDateInput.value = getTodayInputDate(1);
        else taskDueDateInput.value = '';
      });
    });

    taskForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      taskFormError.classList.add('hidden');

      const title = taskTitleInput.value.trim();
      if (!title) {
        taskFormError.textContent = 'Please enter a task title.';
        taskFormError.classList.remove('hidden');
        taskTitleInput.focus();
        return;
      }

      const payload = {
        title,
        description: taskDescInput.value.trim(),
        status: taskStatusInput.value,
        priority: taskPriorityInput.value,
        dueDate: taskDueDateInput.value || null,
        category: taskCategoryInput.value.trim(),
        estimatedMinutes: taskEstimatedMinutesInput.value ? Number(taskEstimatedMinutesInput.value) : null
      };

      const existingId = taskIdInput.value;
      taskSubmitBtn.disabled = true;

      try {
        if (existingId) {
          await window.TaskFlowAPI.tasks.update(existingId, payload);
          showToast('Task updated successfully', 'success');
        } else {
          await window.TaskFlowAPI.tasks.create(payload);
          showToast('Task created successfully', 'success');
        }
        closeModal(taskModal);
        await loadTasks();
      } catch (err) {
        taskFormError.textContent = err.message || 'Failed to save task.';
        taskFormError.classList.remove('hidden');
      } finally {
        taskSubmitBtn.disabled = false;
      }
    });

    confirmDeleteBtn.addEventListener('click', async () => {
      if (!state.pendingDeleteId) return;
      confirmDeleteBtn.disabled = true;
      try {
        await window.TaskFlowAPI.tasks.remove(state.pendingDeleteId);
        state.pendingDeleteId = null;
        closeModal(deleteModal);
        showToast('Task deleted', 'success');
        await loadTasks();
      } catch (err) {
        showToast(err.message || 'Failed to delete task', 'error');
      } finally {
        confirmDeleteBtn.disabled = false;
      }
    });

    document.querySelectorAll('[data-close-modal]').forEach((el) => {
      el.addEventListener('click', () => {
        const modal = document.getElementById(el.dataset.closeModal);
        if (modal) closeModal(modal);
      });
    });

    document.querySelectorAll('.nav-item[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const navKey = btn.dataset.nav;
        state.nav = navKey;
        state.aiSearchActive = false;

        document.querySelectorAll('.nav-item').forEach((item) => {
          item.classList.toggle('active', item.dataset.nav === navKey);
        });

        if (navKey.startsWith('status:')) {
          state.status = navKey.split(':')[1];
          state.due = 'all';
        } else if (navKey === 'today' || navKey === 'overdue' || navKey === 'upcoming') {
          state.due = navKey;
          state.status = 'all';
        } else {
          state.due = 'all';
          state.status = 'all';
        }

        filterStatus.value = state.status;
        const [title, subtitle] = NAV_TITLES[navKey] || NAV_TITLES.all;
        viewTitle.textContent = title;
        viewSubtitle.textContent = subtitle;

        if (typeof onShowTasksWorkspace === 'function') {
          onShowTasksWorkspace();
        }
        closeSidebar();
        loadTasks();
      });
    });

    filterStatus.addEventListener('change', () => {
      state.status = filterStatus.value;
      loadTasks();
    });

    filterPriority.addEventListener('change', () => {
      state.priority = filterPriority.value;
      loadTasks();
    });

    sortSelect.addEventListener('change', () => {
      state.sort = sortSelect.value;
      loadTasks();
    });

    searchInput.addEventListener('input', () => {
      if (state.aiSearchMode) return;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = searchInput.value.trim();
        loadTasks();
      }, 220);
    });

    resetFiltersBtn.addEventListener('click', () => {
      state.nav = 'all';
      state.status = 'all';
      state.priority = 'all';
      state.due = 'all';
      state.search = '';
      filterStatus.value = 'all';
      filterPriority.value = 'all';
      searchInput.value = '';
      document.querySelectorAll('.nav-item').forEach((item) => {
        item.classList.toggle('active', item.dataset.nav === 'all');
      });
      viewTitle.textContent = NAV_TITLES.all[0];
      viewSubtitle.textContent = NAV_TITLES.all[1];
      loadTasks();
    });

    [viewListBtn, viewBoardBtn].forEach((btn) => {
      btn.addEventListener('click', () => {
        state.layout = btn.dataset.layout;
        localStorage.setItem('taskflow_layout', state.layout);
        renderTasks();
      });
    });

    return {
      loadTasks,
      getTasks() {
        return state.tasks;
      },
      openTaskById(id) {
        const task = state.tasks.find((t) => t._id === id);
        if (task) openTaskModal(task);
      },
      setAiSearchMode(enabled) {
        state.aiSearchMode = Boolean(enabled);
      },
      setAiSearchResults({ tasks, stats }) {
        state.aiSearchActive = true;
        state.tasks = tasks || [];
        if (stats) state.stats = stats;
        renderStats();
        renderTasks();
      },
      clearAiSearch({ reload = true } = {}) {
        state.aiSearchActive = false;
        state.search = '';
        searchInput.value = '';
        if (reload && window.TaskFlowAPI.getToken()) {
          loadTasks();
        }
      },
      setSmartPriorityRanks(recommendations) {
        state.aiRanks = new Map();
        (recommendations || []).forEach((rec) => {
          state.aiRanks.set(rec.taskId, rec);
        });
        renderTasks();
      },
      closeAllModals() {
        closeModal(taskModal);
        closeModal(deleteModal);
      },
      resetState() {
        state.tasks = [];
        state.nav = 'all';
        state.status = 'all';
        state.priority = 'all';
        state.due = 'all';
        state.search = '';
        state.aiSearchActive = false;
        state.aiRanks = new Map();
        filterStatus.value = 'all';
        filterPriority.value = 'all';
        searchInput.value = '';
      }
    };
  }

  window.TaskFlowTasks = { initTasks };
})(window);
