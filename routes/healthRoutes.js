import { Router } from 'express';
import {
  getApiInfo,
  getHealth,
  getReadiness,
} from '../controllers/healthController.js';

const router = Router();
router.get('/', getApiInfo);
router.get('/health', getHealth);
router.get('/ready', getReadiness);

export default router;
