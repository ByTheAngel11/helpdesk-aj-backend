import {
  UserError,
  type UserRepository,
  type UserView,
  type UpdateUserInput
} from '../../domain/ports/UserRepository';

export class UserUseCases {
  constructor(private readonly repository: UserRepository) {}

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
