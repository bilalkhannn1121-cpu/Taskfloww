(function (window) {
  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMinutesLabel(minutes) {
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins <= 0) return '30m';
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  function initAI({ showToast, closeSidebar, taskController }) {
    const viewTitle = document.getElementById('view-title');
    const viewSubtitle = document.getElementById('view-subtitle');
    const tasksWorkspace = document.getElementById('tasks-workspace');
    const assistantPanel = document.getElementById('ai-assistant-panel');
    const insightsPanel = document.getElementById('ai-insights-panel');
    const schedulerPanel = document.getElementById('ai-scheduler-panel');

    // Natural Language Search elements
    const searchInput = document.getElementById('search-input');
    const aiSearchToggle = document.getElementById('ai-search-toggle');
    const aiSearchRunBtn = document.getElementById('ai-search-run-btn');
    const aiSearchPanel = document.getElementById('ai-search-panel');
    const aiSearchBanner = document.getElementById('ai-search-banner');
    const aiSearchInterpretation = document.getElementById('ai-search-interpretation');
    const clearAiSearchBtn = document.getElementById('clear-ai-search-btn');

    // AI Task Generator elements
    const aiGenBtn = document.getElementById('ai-generate-btn');
    const aiGenModal = document.getElementById('ai-generator-modal');
    const aiGenPromptForm = document.getElementById('ai-gen-prompt-form');
    const aiGenPromptInput = document.getElementById('ai-gen-prompt');
    const aiGenSubmitBtn = document.getElementById('ai-gen-submit');
    const aiGenLoading = document.getElementById('ai-gen-loading');
    const aiGenError = document.getElementById('ai-gen-error');
    const aiGenReviewForm = document.getElementById('ai-gen-review-form');
    const aiGenTitle = document.getElementById('ai-gen-title');
    const aiGenDesc = document.getElementById('ai-gen-description');
    const aiGenPriority = document.getElementById('ai-gen-priority');
    const aiGenDueDate = document.getElementById('ai-gen-due-date');
    const aiGenCategory = document.getElementById('ai-gen-category');
    const aiGenMinutes = document.getElementById('ai-gen-minutes');
    const aiGenSaveBtn = document.getElementById('ai-gen-save-btn');

    // AI Breakdown elements
    const aiBreakdownModal = document.getElementById('ai-breakdown-modal');
    const aiBreakdownParentTitle = document.getElementById('ai-breakdown-parent-title');
    const aiBreakdownLoading = document.getElementById('ai-breakdown-loading');
    const aiBreakdownError = document.getElementById('ai-breakdown-error');
    const aiBreakdownSummary = document.getElementById('ai-breakdown-summary');
    const aiBreakdownList = document.getElementById('ai-breakdown-list');
    const aiBreakdownApplyBtn = document.getElementById('ai-breakdown-apply-btn');

    // AI Smart Priority elements
    const analyzePriorityBtn = document.getElementById('analyze-priority-btn');
    const smartPriorityLoading = document.getElementById('smart-priority-loading');
    const smartPriorityError = document.getElementById('smart-priority-error');
    const smartPrioritySummary = document.getElementById('smart-priority-summary');
    const smartPriorityResults = document.getElementById('smart-priority-results');

    // AI Assistant elements
    const assistantMessages = document.getElementById('assistant-messages');
    const assistantLoading = document.getElementById('assistant-loading');
    const assistantForm = document.getElementById('assistant-form');
    const assistantInput = document.getElementById('assistant-input');
    const assistantSendBtn = document.getElementById('assistant-send-btn');
    const assistantClearBtn = document.getElementById('assistant-clear-btn');

    // AI Insights elements
    const insightsRefreshBtn = document.getElementById('insights-refresh-btn');
    const insightsLoading = document.getElementById('insights-loading');
    const insightsContent = document.getElementById('insights-content');

    // AI Scheduler elements
    const schedulerForm = document.getElementById('scheduler-form');
    const scheduleDateInput = document.getElementById('schedule-date');
    const scheduleStartInput = document.getElementById('schedule-start');
    const scheduleEndInput = document.getElementById('schedule-end');
    const generateScheduleBtn = document.getElementById('generate-schedule-btn');
    const schedulerLoading = document.getElementById('scheduler-loading');
    const schedulerError = document.getElementById('scheduler-error');
    const schedulerResults = document.getElementById('scheduler-results');

    const aiState = {
      activeSection: 'tasks',
      aiSearchEnabled: false,
      breakdownParentId: null,
      breakdownSubtasks: [],
      chatHistory: [],
      scheduleData: null
    };

    if (scheduleDateInput) {
      scheduleDateInput.value = new Date().toISOString().slice(0, 10);
    }

    function showTasksWorkspace() {
      aiState.activeSection = 'tasks';
      tasksWorkspace.classList.remove('hidden');
      assistantPanel.classList.add('hidden');
      insightsPanel.classList.add('hidden');
      schedulerPanel.classList.add('hidden');
    }

    function showAiSection(section) {
      aiState.activeSection = section;
      tasksWorkspace.classList.add('hidden');
      assistantPanel.classList.toggle('hidden', section !== 'assistant');
      insightsPanel.classList.toggle('hidden', section !== 'insights');
      schedulerPanel.classList.toggle('hidden', section !== 'scheduler');

      document.querySelectorAll('.nav-item').forEach((item) => {
        item.classList.toggle('active', item.dataset.section === section);
      });

      const titles = {
        assistant: ['AI Assistant', 'Ask questions grounded in your live MongoDB tasks'],
        insights: ['AI Insights', 'Weekly trends, completion rate, and coaching recommendations'],
        scheduler: ['AI Scheduler', 'Time-blocked daily schedules tailored to your deadlines']
      };
      const [t, s] = titles[section] || titles.assistant;
      viewTitle.textContent = t;
      viewSubtitle.textContent = s;

      closeSidebar();
      if (section === 'insights') {
        loadInsights();
      }
    }

    document.querySelectorAll('.nav-item[data-section]').forEach((btn) => {
      btn.addEventListener('click', () => showAiSection(btn.dataset.section));
    });

    // ==================== 1. AI TASK GENERATOR ====================
    aiGenBtn.addEventListener('click', () => {
      aiGenError.classList.add('hidden');
      aiGenReviewForm.classList.add('hidden');
      aiGenPromptForm.reset();
      aiGenModal.classList.remove('hidden');
      aiGenPromptInput.focus();
    });

    document.querySelectorAll('.ai-example-prompt').forEach((chip) => {
      chip.addEventListener('click', () => {
        aiGenPromptInput.value = chip.dataset.prompt || '';
        aiGenPromptInput.focus();
      });
    });

    aiGenPromptForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      aiGenError.classList.add('hidden');

      const prompt = aiGenPromptInput.value.trim();
      if (prompt.length < 3) {
        aiGenError.textContent = 'Please enter a short description of the task.';
        aiGenError.classList.remove('hidden');
        return;
      }

      aiGenSubmitBtn.disabled = true;
      aiGenLoading.classList.remove('hidden');
      try {
        const { generatedTask } = await window.TaskFlowAPI.ai.generateTask(prompt);
        aiGenTitle.value = generatedTask.title || '';
        aiGenDesc.value = generatedTask.description || '';
        aiGenPriority.value = generatedTask.priority || 'medium';
        aiGenDueDate.value = generatedTask.dueDate || '';
        aiGenCategory.value = generatedTask.category || 'General';
        aiGenMinutes.value = generatedTask.estimatedMinutes || 30;
        aiGenReviewForm.classList.remove('hidden');
        aiGenTitle.focus();
      } catch (err) {
        aiGenError.textContent = err.message || 'Could not generate task.';
        aiGenError.classList.remove('hidden');
      } finally {
        aiGenSubmitBtn.disabled = false;
        aiGenLoading.classList.add('hidden');
      }
    });

    aiGenReviewForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      aiGenError.classList.add('hidden');

      const title = aiGenTitle.value.trim();
      if (!title) {
        aiGenError.textContent = 'Task title cannot be empty.';
        aiGenError.classList.remove('hidden');
        return;
      }

      aiGenSaveBtn.disabled = true;
      try {
        await window.TaskFlowAPI.tasks.create({
          title,
          description: aiGenDesc.value.trim(),
          status: 'todo',
          priority: aiGenPriority.value,
          dueDate: aiGenDueDate.value || null,
          category: aiGenCategory.value.trim(),
          estimatedMinutes: aiGenMinutes.value ? Number(aiGenMinutes.value) : null
        });
        aiGenModal.classList.add('hidden');
        showToast('AI-generated task saved!', 'success');
        showTasksWorkspace();
        await taskController.loadTasks();
      } catch (err) {
        aiGenError.textContent = err.message || 'Failed to save generated task.';
        aiGenError.classList.remove('hidden');
      } finally {
        aiGenSaveBtn.disabled = false;
      }
    });

    // ==================== 2. AI TASK BREAKDOWN ====================
    async function openBreakdownModal(task) {
      aiState.breakdownParentId = task._id;
      aiState.breakdownSubtasks = [];
      aiBreakdownParentTitle.textContent = task.title;
      aiBreakdownError.classList.add('hidden');
      aiBreakdownSummary.classList.add('hidden');
      aiBreakdownApplyBtn.classList.add('hidden');
      aiBreakdownList.innerHTML = '';
      aiBreakdownLoading.classList.remove('hidden');
      aiBreakdownModal.classList.remove('hidden');

      try {
        const data = await window.TaskFlowAPI.ai.breakdown(task._id);
        aiState.breakdownSubtasks = data.subtasks || [];
        aiBreakdownSummary.textContent = data.summary || '';
        aiBreakdownSummary.classList.toggle('hidden', !data.summary);

        aiBreakdownList.innerHTML = aiState.breakdownSubtasks
          .map(
            (sub, idx) => `
            <label class="breakdown-item">
              <input type="checkbox" class="breakdown-check" data-index="${idx}" checked />
              <div class="breakdown-item-body">
                <div class="breakdown-item-top">
                  <span class="step-pill">Step ${escapeHtml(sub.order || idx + 1)}</span>
                  <strong>${escapeHtml(sub.title)}</strong>
                  <span class="badge badge-priority-${escapeHtml(sub.priority)}">${escapeHtml(sub.priority)}</span>
                  <span class="badge badge-estimate">~${formatMinutesLabel(sub.estimatedMinutes)}</span>
                </div>
                ${sub.description ? `<p class="breakdown-desc">${escapeHtml(sub.description)}</p>` : ''}
              </div>
            </label>
          `
          )
          .join('');

        aiBreakdownApplyBtn.classList.toggle('hidden', aiState.breakdownSubtasks.length === 0);
      } catch (err) {
        aiBreakdownError.textContent = err.message || 'Could not break down task.';
        aiBreakdownError.classList.remove('hidden');
      } finally {
        aiBreakdownLoading.classList.add('hidden');
      }
    }

    aiBreakdownApplyBtn.addEventListener('click', async () => {
      const checkedIndices = Array.from(aiBreakdownList.querySelectorAll('.breakdown-check:checked')).map((el) =>
        Number(el.dataset.index)
      );
      const selected = checkedIndices.map((idx) => aiState.breakdownSubtasks[idx]).filter(Boolean);

      if (selected.length === 0) {
        aiBreakdownError.textContent = 'Select at least one subtask to add.';
        aiBreakdownError.classList.remove('hidden');
        return;
      }

      aiBreakdownApplyBtn.disabled = true;
      try {
        const result = await window.TaskFlowAPI.ai.applyBreakdown(aiState.breakdownParentId, selected);
        aiBreakdownModal.classList.add('hidden');
        showToast(`Added ${result.createdCount} subtasks to your list!`, 'success');
        await taskController.loadTasks();
      } catch (err) {
        aiBreakdownError.textContent = err.message || 'Could not save subtasks.';
        aiBreakdownError.classList.remove('hidden');
      } finally {
        aiBreakdownApplyBtn.disabled = false;
      }
    });

    // ==================== 3. AI SMART PRIORITY ====================
    async function runSmartPriority(forceRefresh = false) {
      smartPriorityError.classList.add('hidden');
      smartPriorityLoading.classList.remove('hidden');
      analyzePriorityBtn.disabled = true;

      try {
        const data = await window.TaskFlowAPI.ai.smartPriority(forceRefresh);
        smartPrioritySummary.textContent = data.summary || '';
        const recs = data.recommendations || [];
        taskController.setSmartPriorityRanks(recs);

        if (recs.length === 0) {
          smartPriorityResults.innerHTML = '<p class="stat-hint">No pending tasks need prioritization right now.</p>';
          smartPriorityResults.classList.remove('hidden');
        } else {
          const allTasks = taskController.getTasks();
          const taskMap = new Map(allTasks.map((t) => [t._id, t]));
          smartPriorityResults.innerHTML = recs
            .slice(0, 3)
            .map((rec) => {
              const t = taskMap.get(rec.taskId);
              const title = t ? t.title : 'Recommended task';
              return `
                <div class="priority-rec-card ${rec.rank === 1 ? 'is-top' : ''}">
                  <div class="priority-rec-top">
                    <span class="badge badge-ai-rank">#${rec.rank} ${escapeHtml(rec.urgencyLabel)}</span>
                    <button type="button" class="link-btn" data-open-task="${escapeHtml(rec.taskId)}">${escapeHtml(title)}</button>
                  </div>
                  <p class="priority-rec-reason">${escapeHtml(rec.reason)}</p>
                  ${rec.suggestedAction ? `<p class="priority-rec-action">Next: ${escapeHtml(rec.suggestedAction)}</p>` : ''}
                </div>
              `;
            })
            .join('');
          smartPriorityResults.classList.remove('hidden');
        }
        analyzePriorityBtn.textContent = 'Refresh Priority';
      } catch (err) {
        smartPriorityError.textContent = err.message || 'Smart Priority failed.';
        smartPriorityError.classList.remove('hidden');
      } finally {
        smartPriorityLoading.classList.add('hidden');
        analyzePriorityBtn.disabled = false;
      }
    }

    analyzePriorityBtn.addEventListener('click', () => {
      const isRefresh = analyzePriorityBtn.textContent.includes('Refresh');
      runSmartPriority(isRefresh);
    });

    smartPriorityResults.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-open-task]');
      if (btn) taskController.openTaskById(btn.dataset.openTask);
    });

    // ==================== 4. AI PRODUCTIVITY ASSISTANT ====================
    function appendChatMessage(role, text, extra = {}) {
      const msgEl = document.createElement('div');
      msgEl.className = `chat-msg chat-${role}`;

      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble';
      bubble.textContent = text;
      msgEl.appendChild(bubble);

      if (role === 'assistant' && Array.isArray(extra.followUpSuggestions) && extra.followUpSuggestions.length > 0) {
        const followWrap = document.createElement('div');
        followWrap.className = 'prompt-chips chat-followups';
        extra.followUpSuggestions.forEach((suggestion) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip-btn';
          btn.textContent = suggestion;
          btn.addEventListener('click', () => sendAssistantQuestion(suggestion));
          followWrap.appendChild(btn);
        });
        msgEl.appendChild(followWrap);
      }

      assistantMessages.appendChild(msgEl);
      assistantMessages.scrollTop = assistantMessages.scrollHeight;
    }

    async function sendAssistantQuestion(question) {
      const trimmed = question.trim();
      if (!trimmed) return;

      appendChatMessage('user', trimmed);
      aiState.chatHistory.push({ role: 'user', text: trimmed });
      assistantInput.value = '';
      assistantSendBtn.disabled = true;
      assistantLoading.classList.remove('hidden');

      try {
        const data = await window.TaskFlowAPI.ai.assistant(trimmed, aiState.chatHistory.slice(-4));
        appendChatMessage('assistant', data.answer, {
          followUpSuggestions: data.followUpSuggestions
        });
        aiState.chatHistory.push({ role: 'assistant', text: data.answer });
      } catch (err) {
        appendChatMessage('assistant', `Error: ${err.message || 'Unable to reach TaskFlow AI.'}`);
      } finally {
        assistantSendBtn.disabled = false;
        assistantLoading.classList.add('hidden');
      }
    }

    assistantForm.addEventListener('submit', (event) => {
      event.preventDefault();
      sendAssistantQuestion(assistantInput.value);
    });

    document.querySelectorAll('.assistant-chip').forEach((btn) => {
      btn.addEventListener('click', () => sendAssistantQuestion(btn.dataset.question || ''));
    });

    assistantClearBtn.addEventListener('click', () => {
      aiState.chatHistory = [];
      assistantMessages.innerHTML = `
        <div class="chat-msg chat-assistant">
          <div class="chat-bubble">Chat cleared. Ask me anything about your current tasks and schedule.</div>
        </div>
      `;
    });

    // ==================== 5. AI PRODUCTIVITY INSIGHTS ====================
    function buildWeeklyBarSvg(weeklyTrend) {
      const maxVal = Math.max(1, ...weeklyTrend.flatMap((d) => [d.created, d.completed]));
      const width = 460;
      const height = 165;
      const chartHeight = 120;
      const groupWidth = width / Math.max(1, weeklyTrend.length);

      const bars = weeklyTrend
        .map((d, idx) => {
          const xBase = idx * groupWidth + 14;
          const createdH = Math.round((d.created / maxVal) * chartHeight);
          const completedH = Math.round((d.completed / maxVal) * chartHeight);
          return `
            <g>
              <rect x="${xBase}" y="${chartHeight - createdH + 10}" width="14" height="${createdH}" rx="3" fill="#6366f1" opacity="0.45"></rect>
              <rect x="${xBase + 18}" y="${chartHeight - completedH + 10}" width="14" height="${completedH}" rx="3" fill="#059669"></rect>
              <text x="${xBase + 16}" y="${height - 12}" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.7">${escapeHtml(d.label)}</text>
            </g>
          `;
        })
        .join('');

      return `
        <svg viewBox="0 0 ${width} ${height}" class="insights-svg-chart" role="img" aria-label="7-day created vs completed chart">
          <line x1="8" y1="${chartHeight + 10}" x2="${width - 8}" y2="${chartHeight + 10}" stroke="currentColor" stroke-opacity="0.15" />
          ${bars}
        </svg>
      `;
    }

    function buildDonutSvg(completed, pending) {
      const total = completed + pending;
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      const radius = 46;
      const circumference = 2 * Math.PI * radius;
      const dash = total > 0 ? (completed / total) * circumference : 0;

      return `
        <svg viewBox="0 0 120 120" class="donut-svg" role="img" aria-label="Completion rate ${pct}%">
          <circle cx="60" cy="60" r="${radius}" fill="none" stroke="currentColor" stroke-opacity="0.12" stroke-width="14" />
          <circle
            cx="60"
            cy="60"
            r="${radius}"
            fill="none"
            stroke="#059669"
            stroke-width="14"
            stroke-dasharray="${dash} ${circumference}"
            stroke-linecap="round"
            transform="rotate(-90 60 60)"
          />
          <text x="60" y="64" text-anchor="middle" font-size="18" font-weight="700" fill="currentColor">${pct}%</text>
        </svg>
      `;
    }

    async function loadInsights() {
      insightsLoading.classList.remove('hidden');
      insightsRefreshBtn.disabled = true;

      try {
        const { analytics, aiInsights, aiAvailable, aiMessage } = await window.TaskFlowAPI.ai.insights();
        const pending = (analytics.todo || 0) + (analytics.in_progress || 0);

        const priorityRows = ['high', 'medium', 'low']
          .map((p) => {
            const item = analytics.priorityBreakdown?.[p] || { total: 0, completed: 0 };
            const pct = item.total > 0 ? Math.round((item.completed / item.total) * 100) : 0;
            return `
              <div class="priority-bar-row">
                <div class="label-row">
                  <span class="badge badge-priority-${p}">${p.toUpperCase()}</span>
                  <span class="stat-hint">${item.completed}/${item.total} completed (${pct}%)</span>
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
              </div>
            `;
          })
          .join('');

        const fallingBehindHtml =
          analytics.fallingBehind && analytics.fallingBehind.length > 0
            ? analytics.fallingBehind
                .map(
                  (item) => `
                  <li class="behind-item">
                    <span><strong>${escapeHtml(item.title)}</strong></span>
                    <span class="badge badge-due overdue">${escapeHtml(item.reason)}</span>
                  </li>
                `
                )
                .join('')
            : '<li class="stat-hint">No overdue or stalled high-priority items!</li>';

        const aiSectionHtml = aiAvailable && aiInsights
          ? `
            <div class="ai-coach-card">
              <div class="ai-title-wrap"><span class="ai-spark-badge">AI Productivity Coach</span></div>
              <p class="ai-coach-summary">${escapeHtml(aiInsights.weeklySummary)}</p>
              <div class="insights-lists-grid">
                <div>
                  <h4>Strengths</h4>
                  <ul>${(aiInsights.strengths || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
                </div>
                <div>
                  <h4>Bottlenecks</h4>
                  <ul>${(aiInsights.bottlenecks || []).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
                </div>
                <div>
                  <h4>Actionable Suggestions</h4>
                  <ul>${(aiInsights.suggestions || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul>
                </div>
              </div>
            </div>
          `
          : `
            <div class="alert-error">
              AI coaching summary unavailable: ${escapeHtml(aiMessage || 'Configure GEMINI_API_KEY in .env to enable AI narrative insights.')}
            </div>
          `;

        insightsContent.innerHTML = `
          <div class="stats-grid">
            <article class="stat-card"><span class="stat-label">Completion Rate</span><strong class="stat-value accent-green">${analytics.completionRate}%</strong><span class="stat-hint">${analytics.completed} of ${analytics.total} tasks</span></article>
            <article class="stat-card"><span class="stat-label">Pending Workload</span><strong class="stat-value accent-indigo">${pending}</strong><span class="stat-hint">${analytics.in_progress} in progress</span></article>
            <article class="stat-card"><span class="stat-label">Overdue Items</span><strong class="stat-value accent-red">${analytics.overdue}</strong><span class="stat-hint">Needs attention</span></article>
            <article class="stat-card"><span class="stat-label">Due Today</span><strong class="stat-value">${analytics.dueToday}</strong><span class="stat-hint">Scheduled for today</span></article>
          </div>

          <div class="insights-charts-grid">
            <article class="ai-panel-card">
              <h3>7-Day Productivity Trend</h3>
              <p class="stat-hint">Created (indigo) vs Completed (green)</p>
              ${buildWeeklyBarSvg(analytics.weeklyTrend || [])}
            </article>
            <article class="ai-panel-card donut-card">
              <h3>Completed vs Pending</h3>
              <div class="donut-wrap">
                ${buildDonutSvg(analytics.completed, pending)}
                <div class="donut-legend">
                  <div><span class="legend-dot dot-green"></span> Completed: <strong>${analytics.completed}</strong></div>
                  <div><span class="legend-dot dot-muted"></span> Pending: <strong>${pending}</strong></div>
                </div>
              </div>
            </article>
          </div>

          <div class="insights-charts-grid">
            <article class="ai-panel-card">
              <h3>Priority Completion Breakdown</h3>
              <div class="priority-bars">${priorityRows}</div>
            </article>
            <article class="ai-panel-card">
              <h3>Where You Are Falling Behind</h3>
              <ul class="behind-list">${fallingBehindHtml}</ul>
            </article>
          </div>

          ${aiSectionHtml}
        `;
      } catch (err) {
        insightsContent.innerHTML = `<div class="alert-error">${escapeHtml(err.message || 'Failed to load insights.')}</div>`;
      } finally {
        insightsLoading.classList.add('hidden');
        insightsRefreshBtn.disabled = false;
      }
    }

    insightsRefreshBtn.addEventListener('click', loadInsights);

    // ==================== 6. AI SMART SCHEDULER ====================
    function renderScheduleResults(data) {
      aiState.scheduleData = data;
      const slots = data.slots || [];

      if (slots.length === 0) {
        schedulerResults.innerHTML = `<p class="ai-summary-text">${escapeHtml(data.scheduleSummary || 'No pending tasks to schedule.')}</p>`;
        schedulerResults.classList.remove('hidden');
        return;
      }

      schedulerResults.innerHTML = `
        <div class="schedule-summary-bar">
          <div>
            <strong>${escapeHtml(data.scheduleSummary)}</strong>
            <p class="stat-hint">Planned time: ${formatMinutesLabel(data.totalPlannedMinutes)} across ${slots.length} tasks</p>
          </div>
          <label class="checkbox-inline">
            <input type="checkbox" id="schedule-update-due-dates" />
            <span>Also update task due dates to ${escapeHtml(data.targetDate)}</span>
          </label>
        </div>

        <div class="schedule-slots-list">
          ${slots
            .map(
              (slot, idx) => `
              <div class="schedule-slot-card" data-slot-index="${idx}">
                <div class="schedule-slot-check">
                  <input type="checkbox" class="slot-accept-check" data-index="${idx}" checked aria-label="Accept schedule for ${escapeHtml(slot.taskTitle)}" />
                </div>
                <div class="schedule-slot-times">
                  <input type="time" class="slot-start-input" data-index="${idx}" value="${escapeHtml(slot.startTime)}" aria-label="Start time" />
                  <span>to</span>
                  <input type="time" class="slot-end-input" data-index="${idx}" value="${escapeHtml(slot.endTime)}" aria-label="End time" />
                </div>
                <div class="schedule-slot-body">
                  <div class="breakdown-item-top">
                    <strong>${escapeHtml(slot.taskTitle)}</strong>
                    <span class="badge badge-priority-${escapeHtml(slot.priority)}">${escapeHtml(slot.priority)}</span>
                    <span class="badge badge-estimate">~${formatMinutesLabel(slot.durationMinutes)}</span>
                  </div>
                  ${slot.rationale ? `<p class="breakdown-desc">${escapeHtml(slot.rationale)}</p>` : ''}
                </div>
              </div>
            `
            )
            .join('')}
        </div>

        <div class="schedule-apply-bar">
          <button type="button" id="apply-schedule-btn" class="btn btn-primary">Apply Accepted Schedule</button>
        </div>
      `;
      schedulerResults.classList.remove('hidden');

      document.getElementById('apply-schedule-btn').addEventListener('click', applyAcceptedSchedule);
    }

    async function applyAcceptedSchedule() {
      if (!aiState.scheduleData) return;
      const updateDueDate = Boolean(document.getElementById('schedule-update-due-dates')?.checked);
      const targetDate = aiState.scheduleData.targetDate;

      const accepted = [];
      schedulerResults.querySelectorAll('.schedule-slot-card').forEach((card) => {
        const idx = Number(card.dataset.slotIndex);
        const checked = card.querySelector('.slot-accept-check')?.checked;
        if (!checked) return;

        const original = aiState.scheduleData.slots[idx];
        const startTime = card.querySelector('.slot-start-input')?.value || original.startTime;
        const endTime = card.querySelector('.slot-end-input')?.value || original.endTime;
        accepted.push({
          taskId: original.taskId,
          date: targetDate,
          startTime,
          endTime,
          updateDueDate
        });
      });

      if (accepted.length === 0) {
        showToast('Select at least one schedule slot to apply.', 'error');
        return;
      }

      const applyBtn = document.getElementById('apply-schedule-btn');
      applyBtn.disabled = true;
      try {
        const res = await window.TaskFlowAPI.ai.applySchedule(accepted);
        showToast(`Applied schedule to ${res.updatedCount} task(s)!`, 'success');
        await taskController.loadTasks();
      } catch (err) {
        showToast(err.message || 'Could not apply schedule.', 'error');
      } finally {
        applyBtn.disabled = false;
      }
    }

    schedulerForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      schedulerError.classList.add('hidden');
      schedulerLoading.classList.remove('hidden');
      generateScheduleBtn.disabled = true;

      try {
        const data = await window.TaskFlowAPI.ai.suggestSchedule({
          targetDate: scheduleDateInput.value,
          workStart: scheduleStartInput.value,
          workEnd: scheduleEndInput.value
        });
        renderScheduleResults(data);
      } catch (err) {
        schedulerError.textContent = err.message || 'Could not generate schedule.';
        schedulerError.classList.remove('hidden');
      } finally {
        schedulerLoading.classList.add('hidden');
        generateScheduleBtn.disabled = false;
      }
    });

    // ==================== 7. NATURAL LANGUAGE SEARCH ====================
    function setAiSearchMode(enabled, { reload = true } = {}) {
      aiState.aiSearchEnabled = enabled;
      taskController.setAiSearchMode(enabled);
      aiSearchToggle.classList.toggle('active', enabled);
      aiSearchToggle.setAttribute('aria-pressed', String(enabled));
      aiSearchRunBtn.classList.toggle('hidden', !enabled);
      aiSearchPanel.classList.toggle('hidden', !enabled);
      searchInput.placeholder = enabled
        ? 'Ask naturally: "high priority due this week"...'
        : 'Search tasks...';

      if (!enabled) {
        aiSearchBanner.classList.add('hidden');
        taskController.clearAiSearch({ reload });
      }
    }

    async function runNaturalLanguageSearch(queryText) {
      const q = (queryText ?? searchInput.value).trim();
      if (q.length < 2) {
        showToast('Enter a search phrase (at least 2 characters).', 'error');
        return;
      }

      showTasksWorkspace();
      aiSearchRunBtn.disabled = true;
      aiSearchRunBtn.textContent = '...';
      try {
        const res = await window.TaskFlowAPI.ai.search(q);
        aiSearchInterpretation.textContent = `AI Search: ${res.interpretation} (${res.tasks.length} match${res.tasks.length === 1 ? '' : 'es'})`;
        aiSearchBanner.classList.remove('hidden');
        taskController.setAiSearchResults(res);
      } catch (err) {
        showToast(err.message || 'Natural language search failed.', 'error');
      } finally {
        aiSearchRunBtn.disabled = false;
        aiSearchRunBtn.textContent = 'Ask';
      }
    }

    aiSearchToggle.addEventListener('click', () => {
      setAiSearchMode(!aiState.aiSearchEnabled);
      searchInput.focus();
    });

    aiSearchRunBtn.addEventListener('click', () => runNaturalLanguageSearch());

    searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && aiState.aiSearchEnabled) {
        event.preventDefault();
        runNaturalLanguageSearch();
      }
    });

    document.querySelectorAll('.nl-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        if (!aiState.aiSearchEnabled) setAiSearchMode(true);
        searchInput.value = chip.dataset.nlQuery || '';
        runNaturalLanguageSearch(searchInput.value);
      });
    });

    clearAiSearchBtn.addEventListener('click', () => {
      aiSearchBanner.classList.add('hidden');
      taskController.clearAiSearch();
    });

    return {
      showTasksWorkspace,
      openBreakdownModal,
      closeAllModals() {
        aiGenModal.classList.add('hidden');
        aiBreakdownModal.classList.add('hidden');
      },
      resetState() {
        showTasksWorkspace();
        setAiSearchMode(false, { reload: false });
        smartPriorityResults.classList.add('hidden');
        smartPriorityResults.innerHTML = '';
        smartPriorityError.classList.add('hidden');
        smartPrioritySummary.textContent =
          'Analyze your pending tasks, deadlines, and workload to see what to tackle first.';
        schedulerResults.classList.add('hidden');
        schedulerResults.innerHTML = '';
        aiState.chatHistory = [];
      }
    };
  }

  window.TaskFlowAI = { initAI };
})(window);
