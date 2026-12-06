(function (window) {
  const TOKEN_KEY = 'taskflow_token';
  let onUnauthorizedCallback = null;

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function setToken(token) {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  }

  function setUnauthorizedHandler(fn) {
    onUnauthorizedCallback = fn;
  }

  async function request(path, options = {}) {
    const token = getToken();
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`/api${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    let data = {};
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    }

    if (!response.ok) {
      if (response.status === 401 && !options.skipAuthRedirect && typeof onUnauthorizedCallback === 'function') {
        setToken(null);
        onUnauthorizedCallback();
      }
      const error = new Error(data.error || `Request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }

    return data;
  }

  window.TaskFlowAPI = {
    getToken,
    setToken,
    setUnauthorizedHandler,
    auth: {
      signup(payload) {
        return request('/auth/signup', { method: 'POST', body: payload, skipAuthRedirect: true });
      },
      login(payload) {
        return request('/auth/login', { method: 'POST', body: payload, skipAuthRedirect: true });
      },
      me() {
        return request('/auth/me', { method: 'GET', skipAuthRedirect: true });
      }
    },
    tasks: {
      list(params = {}) {
        const query = new URLSearchParams();
        Object.entries(params).forEach(([key, value]) => {
          if (value !== undefined && value !== null && value !== '') {
            query.set(key, value);
          }
        });
        const qs = query.toString();
        return request(`/tasks${qs ? `?${qs}` : ''}`);
      },
      create(payload) {
        return request('/tasks', { method: 'POST', body: payload });
      },
      update(id, payload) {
        return request(`/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload });
      },
      remove(id) {
        return request(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      }
    },
    ai: {
      status() {
        return request('/ai/status');
      },
      generateTask(prompt) {
        return request('/ai/generate-task', { method: 'POST', body: { prompt } });
      },
      breakdown(id) {
        return request(`/ai/breakdown/${encodeURIComponent(id)}`, { method: 'POST' });
      },
      applyBreakdown(id, subtasks) {
        return request(`/ai/breakdown/${encodeURIComponent(id)}/apply`, {
          method: 'POST',
          body: { subtasks }
        });
      },
      smartPriority(forceRefresh = false) {
        return request('/ai/smart-priority', { method: 'POST', body: { forceRefresh } });
      },
      assistant(question, history = []) {
        return request('/ai/assistant', { method: 'POST', body: { question, history } });
      },
      insights() {
        return request('/ai/insights');
      },
      suggestSchedule(payload) {
        return request('/ai/schedule', { method: 'POST', body: payload });
      },
      applySchedule(slots) {
        return request('/ai/schedule/apply', { method: 'POST', body: { slots } });
      },
      search(query) {
        return request('/ai/search', { method: 'POST', body: { query } });
      }
    }
  };
})(window);
