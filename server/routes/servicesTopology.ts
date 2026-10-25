import express from 'express';
import { ServiceRegistry } from '../services/ServiceRegistry';

export const servicesTopologyRouter = express.Router();

servicesTopologyRouter.get('/topology', (req, res) => {
  return res.json({
    success: true,
    data: ServiceRegistry.getServicesTopology()
  });
});
