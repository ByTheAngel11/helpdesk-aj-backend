export const CATEGORY_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

export type CategoryPriority = typeof CATEGORY_PRIORITIES[number];

export type CreateCategoryInput = {
  name: string;
  defaultPriority: CategoryPriority;
  requiresOrder: boolean;
};

export type UpdateCategoryInput = Partial<CreateCategoryInput>;

export type CategoryView = CreateCategoryInput & {
  id: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export class CategoryError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

export interface CategoryRepository {
  list(): Promise<CategoryView[]>;
  create(input: CreateCategoryInput, actorId: string): Promise<CategoryView>;
  update(id: string, input: UpdateCategoryInput, actorId: string): Promise<CategoryView>;
  deactivate(id: string, actorId: string): Promise<CategoryView>;
}
