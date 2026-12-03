import { Availability } from '@prisma/client';
import { PrismaAgentRepository } from '../adapters/outbound/PrismaAgentRepository';

const repository = new PrismaAgentRepository();
export const agentService = {
  list: () => repository.listAgents(),
  changeAvailability: (userId: string, value: Availability) => repository.setAvailability(userId, value),
  dispatch: (limit?: number) => repository.dispatch(limit),
};
