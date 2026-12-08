import argon2 from 'argon2';
import {
  UserError,
  type UserRepository,
  type UserView,
  type UpdateUserInput,
  type RegisterAgentInput
} from '../../domain/ports/UserRepository';

export class UserUseCases {
  constructor(private readonly repository: UserRepository) {}

  async registerAgent(input: RegisterAgentInput, actorId: string): Promise<UserView> {
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });

    return this.repository.createAgent({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      passwordHash
    }, actorId);
  }

  setActive(id: string, isActive: boolean, actorId: string): Promise<UserView> {
    if (id === actorId && !isActive) {
      throw new UserError(409, 'No puedes desactivar tu propia cuenta');
    }

    return this.repository.setActive(id, isActive, actorId);
  }

  list(): Promise<UserView[]> {
    return this.repository.list();
  }

  async get(id: string): Promise<UserView> {
    const user = await this.repository.get(id);
    if (!user) {
      throw new UserError(404, 'Usuario no encontrado');
    }
    return user;
  }

  update(id: string, input: UpdateUserInput, actorId: string): Promise<UserView> {
    if (Object.keys(input).length === 0) {
      throw new UserError(400, 'Debes proporcionar al menos un campo');
    }

    const normalizedInput = { ...input };
    if (normalizedInput.name !== undefined) {
      normalizedInput.name = normalizedInput.name.trim();
    }
    if (normalizedInput.email !== undefined) {
      normalizedInput.email = normalizedInput.email.trim().toLowerCase();
    }

    return this.repository.update(id, normalizedInput, actorId);
  }
}
