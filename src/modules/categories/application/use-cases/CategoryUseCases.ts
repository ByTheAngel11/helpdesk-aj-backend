import {
  CategoryError,
  type CategoryRepository,
  type CategoryView,
  type CreateCategoryInput,
  type UpdateCategoryInput
} from '../../domain/ports/CategoryRepository';

export class CategoryUseCases {
  constructor(private readonly repository: CategoryRepository) {}

  list(): Promise<CategoryView[]> {
    return this.repository.list();
  }

  create(input: CreateCategoryInput, actorId: string): Promise<CategoryView> {
    return this.repository.create(input, actorId);
  }

  update(id: string, input: UpdateCategoryInput, actorId: string): Promise<CategoryView> {
    if (Object.keys(input).length === 0) {
      throw new CategoryError(400, 'Debes proporcionar al menos un campo');
    }

    return this.repository.update(id, input, actorId);
  }

  deactivate(id: string, actorId: string): Promise<CategoryView> {
    return this.repository.deactivate(id, actorId);
  }
}
