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

export type RegisterAgentInput = {
  name: string;
  email: string;
  password: string;
};

export type CreateAgentInput = {
  name: string;
  email: string;
  passwordHash: string;
};

export class UserError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

export interface UserRepository {
  createAgent(input: CreateAgentInput, actorId: string): Promise<UserView>;
  setActive(id: string, isActive: boolean, actorId: string): Promise<UserView>;
  list(): Promise<UserView[]>;
  get(id: string): Promise<UserView | null>;
  update(id: string, input: UpdateUserInput, actorId: string): Promise<UserView>;
}
