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

const repository = new PrismaAgentRepository();

export const agentService = {
  list: () => repository.listAgents(),

  getAvailability: (userId: string) =>
    repository.getAvailability(userId),

  changeAvailability: (
    userId: string,
    value: Availability
  ) => repository.setAvailability(userId, value),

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
