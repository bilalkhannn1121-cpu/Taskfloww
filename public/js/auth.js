(function (window) {
  function initAuth({ onAuthSuccess }) {
    const tabLogin = document.getElementById('tab-login');
    const tabSignup = document.getElementById('tab-signup');
    const loginForm = document.getElementById('login-form');
    const signupForm = document.getElementById('signup-form');
    const authError = document.getElementById('auth-error');

    const loginEmail = document.getElementById('login-email');
    const loginPassword = document.getElementById('login-password');
    const loginSubmit = document.getElementById('login-submit');

    const signupName = document.getElementById('signup-name');
    const signupEmail = document.getElementById('signup-email');
    const signupPassword = document.getElementById('signup-password');
    const signupSubmit = document.getElementById('signup-submit');

    function showError(message) {
      authError.textContent = message;
      authError.classList.remove('hidden');
    }

    function clearError() {
      authError.textContent = '';
      authError.classList.add('hidden');
    }

    function switchMode(mode) {
      clearError();
      const isLogin = mode === 'login';
      tabLogin.classList.toggle('active', isLogin);
      tabSignup.classList.toggle('active', !isLogin);
      tabLogin.setAttribute('aria-selected', String(isLogin));
      tabSignup.setAttribute('aria-selected', String(!isLogin));
      loginForm.classList.toggle('hidden', !isLogin);
      signupForm.classList.toggle('hidden', isLogin);
    }

    tabLogin.addEventListener('click', () => switchMode('login'));
    tabSignup.addEventListener('click', () => switchMode('signup'));

    document.querySelectorAll('.toggle-password').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        const showing = target.type === 'text';
        target.type = showing ? 'password' : 'text';
        btn.textContent = showing ? 'Show' : 'Hide';
        btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      });
    });

    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearError();

      const email = loginEmail.value.trim();
      const password = loginPassword.value;

      if (!email || !password) {
        showError('Please enter both your email and password.');
        return;
      }

      loginSubmit.disabled = true;
      loginSubmit.textContent = 'Logging in...';

      try {
        const result = await window.TaskFlowAPI.auth.login({ email, password });
        window.TaskFlowAPI.setToken(result.token);
        loginForm.reset();
        onAuthSuccess(result.user);
      } catch (err) {
        showError(err.message);
      } finally {
        loginSubmit.disabled = false;
        loginSubmit.textContent = 'Log In to TaskFlow';
      }
    });

    signupForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearError();

      const name = signupName.value.trim();
      const email = signupEmail.value.trim();
      const password = signupPassword.value;

      if (name.length < 2) {
        showError('Name must be at least 2 characters long.');
        return;
      }
      if (!email) {
        showError('Please enter a valid email address.');
        return;
      }
      if (password.length < 6) {
        showError('Password must be at least 6 characters long.');
        return;
      }

      signupSubmit.disabled = true;
      signupSubmit.textContent = 'Creating account...';

      try {
        const result = await window.TaskFlowAPI.auth.signup({ name, email, password });
        window.TaskFlowAPI.setToken(result.token);
        signupForm.reset();
        onAuthSuccess(result.user);
      } catch (err) {
        showError(err.message);
      } finally {
        signupSubmit.disabled = false;
        signupSubmit.textContent = 'Create Free Account';
      }
    });

    return {
      resetForms() {
        loginForm.reset();
        signupForm.reset();
        switchMode('login');
      }
    };
  }

  window.TaskFlowAuth = { initAuth };
})(window);
