import { Availability } from '@prisma/client';
import {
  PrismaAgentRepository
} from '../adapters/outbound/PrismaAgentRepository';

import {
  publishAssignmentUpdates
} from '../../../infrastructure/realtime/conversation-updates';

import {
  publishNotificationUpdates
} from '../../../infrastructure/realtime/notification-updates';

import {
  publishAgentUpdates
} from '../../../infrastructure/realtime/agent-updates';

const repository = new PrismaAgentRepository();

export const agentService = {
  list: () => repository.listAgents(),

  getAvailability: (userId: string) =>
    repository.getAvailability(userId),

  async changeAvailability(
    userId: string,
    value: Availability
  ) {
    const agent = await repository.setAvailability(
      userId,
      value
    );

    await publishAgentUpdates(userId);

    return agent;
  },

  async dispatch(limit?: number) {
    const result = await repository.dispatch(limit);

    await publishAssignmentUpdates(
      result.assigned.map(item => item.ticketId)
    );

    await publishNotificationUpdates(
      result.assigned.map(item => item.agentId)
    );

    return result;
  }
};
