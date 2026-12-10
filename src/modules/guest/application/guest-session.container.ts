import { GuestSessionService } from './GuestSessionService';
import { PrismaGuestSessionRepository } from '../adapters/outbound/PrismaGuestSessionRepository';
import { PrismaVerificationEmailQueue } from '../../notifications/adapters/outbound/PrismaVerificationEmailQueue';

export const guestSessionService = new GuestSessionService(
  new PrismaGuestSessionRepository(),
  new PrismaVerificationEmailQueue()
);

export function getGuestSession(token: unknown) {
  return typeof token === 'string' ? guestSessionService.authenticate(token) : Promise.resolve(null);
}
