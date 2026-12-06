const express = require('express');
const { requireAuth } = require('../middleware/auth');
const {
  getAiStatus,
  generateTask,
  breakdownTask,
  applyTaskBreakdown,
  getSmartPriority,
  askAssistant,
  getProductivityInsights,
  suggestSchedule,
  applySchedule,
  naturalLanguageSearch
} = require('../controllers/aiController');

const router = express.Router();

router.use(requireAuth);

router.get('/status', getAiStatus);
router.post('/generate-task', generateTask);
router.post('/breakdown/:id', breakdownTask);
router.post('/breakdown/:id/apply', applyTaskBreakdown);
router.post('/smart-priority', getSmartPriority);
router.post('/assistant', askAssistant);
router.get('/insights', getProductivityInsights);
router.post('/schedule', suggestSchedule);
router.post('/schedule/apply', applySchedule);
router.post('/search', naturalLanguageSearch);

module.exports = router;
