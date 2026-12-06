# TaskFlow

A modern, responsive full-stack task management web application built with **HTML, CSS, and Vanilla JavaScript** on the frontend, **Node.js and Express** on the backend, and **MongoDB Atlas** for cloud database persistence.

## Features

- **User Authentication**: Secure signup and login with `bcryptjs` password hashing and JWT session tokens.
- **Dashboard & KPIs**: Live workspace overview showing Total, In Progress, Completed (with progress bar), Overdue, and Due Today counts.
- **Full Task CRUD**: Create, edit, and delete tasks via clean modal workflows with validation and confirmation dialogs.
- **Status, Priorities & Due Dates**:
  - Statuses: `To Do`, `In Progress`, `Completed` (with one-click completion toggle and quick status switcher).
  - Priorities: `Low`, `Medium`, `High`.
  - Due Dates: Quick date chips (`Today`, `Tomorrow`, `Clear`), overdue highlighting, and UTC-safe date handling.
- **Search, Filter, Sort & Views**: Filter by schedule (`All`, `Due Today`, `Overdue`, `Upcoming`), status, and priority; search by title/description; sort by due date, priority, or creation date; toggle between **List** and **Board** views.
- **Responsive UI & Dark Mode**: Mobile drawer sidebar, responsive cards/grid, and persisted Light/Dark theme toggle.

## Project Structure

```text
taskflow/
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
├── README.md
├── server/
│   ├── app.js                     # Express app configuration, middleware, static serving
│   ├── server.js                  # Entry point that connects to MongoDB Atlas and starts HTTP server
│   ├── config/
│   │   └── db.js                  # Mongoose connection helper
│   ├── controllers/
│   │   ├── aiController.js        # AI generation, breakdown, priority, chat, insights, schedule, search
│   │   ├── authController.js      # Signup, login, current user endpoint
│   │   └── taskController.js      # Task CRUD, stats, filtering, sorting
│   ├── middleware/
│   │   ├── auth.js                # JWT verification middleware
│   │   └── errorHandler.js        # Centralized JSON error handler
│   ├── models/
│   │   ├── User.js                # User schema and password hashing
│   │   └── Task.js                # Task schema, AI fields, and indexes
│   ├── routes/
│   │   ├── aiRoutes.js            # /api/ai/*
│   │   ├── authRoutes.js          # /api/auth/*
│   │   └── taskRoutes.js          # /api/tasks/*
│   ├── services/
│   │   └── aiService.js           # Google Gemini AI service & schema validation
│   └── utils/
│       └── validation.js          # Shared validation & date helpers
├── public/
│   ├── index.html                 # SPA layout (Auth, Dashboard, AI Assistant, Insights, Scheduler)
│   ├── css/
│   │   └── styles.css             # Responsive Light/Dark theme styles
│   └── js/
│       ├── api.js                 # Fetch API client with JWT management
│       ├── auth.js                # Signup & login UI logic
│       ├── ai.js                  # AI Assistant, Insights charts, Scheduler, Search, Breakdown UI
│       ├── tasks.js               # Dashboard, List/Board views, task modals
│       └── app.js                 # App bootstrap, theme, sidebar, toasts
└── tests/
    └── taskflow.test.js           # Node test suite for validation, controllers, AI, auth, and HTTP routes
```

## Prerequisites

- **Node.js** v18+ (tested on Node v22)
- A free **MongoDB Atlas** account and cluster

## Setup & Running Locally

### 1. Configure MongoDB Atlas

1. Sign in to [MongoDB Atlas](https://www.mongodb.com/atlas) and create a free cluster (M0).
2. Under **Database Access**, create a database user with a username and password (e.g., `Read and write to any database`).
3. Under **Network Access**, add your current IP address (or `0.0.0.0/0` for development).
4. Click **Connect** -> **Drivers** -> copy your connection string:
   ```text
   mongodb+srv://<username>:<password>@<cluster-url>/taskflow?retryWrites=true&w=majority&appName=TaskFlow
   ```

### 2. Configure `.env`

Copy `.env.example` to `.env` in the project root:
```bash
cp .env.example .env
```
*(On Windows PowerShell/CMD: `copy .env.example .env`)*

Open `.env` and replace `MONGODB_URI` with your actual MongoDB Atlas connection string (replacing `<username>`, `<password>`, and `<cluster-url>`), set a strong random `JWT_SECRET`, and add your `GEMINI_API_KEY`.

### 3. Install Dependencies (if not already installed)

```bash
npm install
```

### 4. Start the Application

For development (auto-restarts on file changes):
```bash
npm run dev
```

For standard start:
```bash
npm start
```

Then open your browser to:
```text
http://localhost:5000
```

## Running Tests

Run the built-in test suite with:
```bash
npm test
```

## API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server & database status |
| `POST` | `/api/auth/signup` | Public | Register a new user |
| `POST` | `/api/auth/login` | Public | Authenticate user and return JWT |
| `GET` | `/api/auth/me` | Bearer JWT | Get current user profile |
| `GET` | `/api/tasks` | Bearer JWT | List tasks (supports `status`, `priority`, `due`, `search`, `sort`) and stats |
| `POST` | `/api/tasks` | Bearer JWT | Create a new task |
| `PATCH` | `/api/tasks/:id` | Bearer JWT | Update an existing task |
| `DELETE` | `/api/tasks/:id` | Bearer JWT | Delete a task |

## TaskFlow AI Features

- **AI Task Generator (`AI Create`)**: Enter a natural-language prompt and let Gemini generate title, description, priority, due date, category, and estimated time for review before saving.
- **AI Task Breakdown (`Break Down with AI`)**: Splits any task into ordered actionable subtasks with time estimates that you can select and add to your list.
- **AI Smart Priority**: Ranks pending tasks by urgency, deadline, workload, and active progress with clear reasoning and task card badges.
- **AI Productivity Assistant**: Dedicated chat workspace grounded in your authenticated MongoDB tasks and stats.
- **AI Productivity Insights**: 7-day trend SVG bar chart, Completed vs Pending donut chart, priority completion bars, overdue/stalled items, and Gemini AI coaching.
- **AI Smart Scheduler**: Generates daily time blocks from pending tasks only, allowing you to adjust or accept slots before saving (never modifies deadlines without confirmation).
- **Natural Language Search (`AI Search`)**: Translates natural-language queries (e.g., `"Show my high-priority tasks"`) into validated filters over your MongoDB tasks.

### AI Environment Setup

1. Obtain a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Add it to your `.env` file on the server:
   ```text
   GEMINI_API_KEY=your_actual_gemini_api_key
   GEMINI_MODEL=gemini-4-hydrogen
   ```
3. Restart `npm run dev` (or `npm start`) to load the updated `.env`.

### AI API Endpoints (Authenticated)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/ai/status` | Check if Gemini API is configured |
| `POST` | `/api/ai/generate-task` | Generate structured task fields from natural language |
| `POST` | `/api/ai/breakdown/:id` | Break down a task into ordered subtasks |
| `POST` | `/api/ai/breakdown/:id/apply` | Save selected subtasks into MongoDB |
| `POST` | `/api/ai/smart-priority` | Rank pending tasks and explain priorities |
| `POST` | `/api/ai/assistant` | Answer productivity questions using user task data |
| `GET` | `/api/ai/insights` | Return analytics charts data and AI coaching narrative |
| `POST` | `/api/ai/schedule` | Suggest a daily time-blocked schedule |
| `POST` | `/api/ai/schedule/apply` | Save accepted schedule slots to tasks |
| `POST` | `/api/ai/search` | Natural-language search over user's tasks |
