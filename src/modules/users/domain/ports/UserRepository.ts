export type UserRole = 'ADMIN' | 'AGENT' | 'CUSTOMER';

export type UserView = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  disabledAt: Date | null;
};

export type UpdateUserInput = {
  name?: string;
  email?: string;
};

export class UserError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

export interface UserRepository {
  list(): Promise<UserView[]>;
  get(id: string): Promise<UserView | null>;
  update(id: string, input: UpdateUserInput, actorId: string): Promise<UserView>;
}
