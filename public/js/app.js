(function (window) {
  const THEME_KEY = 'taskflow_theme';

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 3400);
  }

  function applyTheme(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', resolved);
    localStorage.setItem(THEME_KEY, resolved);
    const label = document.getElementById('theme-toggle-label');
    if (label) {
      label.textContent = resolved === 'dark' ? 'Light Mode' : 'Dark Mode';
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const appLoader = document.getElementById('app-loader');
    const authView = document.getElementById('auth-view');
    const dashboardView = document.getElementById('dashboard-view');

    const sidebar = document.getElementById('sidebar');
    const sidebarBackdrop = document.getElementById('sidebar-backdrop');
    const openSidebarBtn = document.getElementById('open-sidebar-btn');
    const closeSidebarBtn = document.getElementById('close-sidebar-btn');

    const userAvatar = document.getElementById('user-avatar');
    const userName = document.getElementById('user-name');
    const userEmail = document.getElementById('user-email');

    applyTheme(localStorage.getItem(THEME_KEY) || 'light');

    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    function openSidebar() {
      sidebar.classList.add('open');
      sidebarBackdrop.classList.remove('hidden');
    }

    function closeSidebar() {
      sidebar.classList.remove('open');
      sidebarBackdrop.classList.add('hidden');
    }

    openSidebarBtn.addEventListener('click', openSidebar);
    closeSidebarBtn.addEventListener('click', closeSidebar);
    sidebarBackdrop.addEventListener('click', closeSidebar);

    let aiController = null;

    const taskController = window.TaskFlowTasks.initTasks({
      showToast,
      closeSidebar,
      onShowTasksWorkspace() {
        if (aiController) aiController.showTasksWorkspace();
      },
      onBreakDownTask(task) {
        if (aiController) aiController.openBreakdownModal(task);
      }
    });

    aiController = window.TaskFlowAI.initAI({
      showToast,
      closeSidebar,
      taskController
    });

    function showAuthView() {
      appLoader.classList.add('hidden');
      dashboardView.classList.add('hidden');
      authView.classList.remove('hidden');
      closeSidebar();
      taskController.closeAllModals();
      taskController.resetState();
      aiController.closeAllModals();
      aiController.resetState();
    }

    function showDashboardView(user) {
      const initials = (user.name || 'U')
        .split(/\s+/)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

      userAvatar.textContent = initials || 'U';
      userName.textContent = user.name || 'User';
      userEmail.textContent = user.email || '';

      appLoader.classList.add('hidden');
      authView.classList.add('hidden');
      dashboardView.classList.remove('hidden');
      taskController.loadTasks();
    }

    const authController = window.TaskFlowAuth.initAuth({
      onAuthSuccess(user) {
        showToast(`Welcome, ${user.name}!`, 'success');
        showDashboardView(user);
      }
    });

    window.TaskFlowAPI.setUnauthorizedHandler(() => {
      const wasOnDashboard = !dashboardView.classList.contains('hidden');
      if (wasOnDashboard) {
        showToast('Your session expired. Please log in again.', 'error');
        authController.resetForms();
        showAuthView();
      }
    });

    document.getElementById('logout-btn').addEventListener('click', () => {
      window.TaskFlowAPI.setToken(null);
      authController.resetForms();
      showAuthView();
      showToast('You have been logged out.', 'info');
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        taskController.closeAllModals();
        aiController.closeAllModals();
        closeSidebar();
      }
    });

    // Bootstrap session if token exists
    const token = window.TaskFlowAPI.getToken();
    if (!token) {
      showAuthView();
      return;
    }

    try {
      const { user } = await window.TaskFlowAPI.auth.me();
      showDashboardView(user);
    } catch (_err) {
      window.TaskFlowAPI.setToken(null);
      showAuthView();
    }
  });
})(window);
