import type {
  CategoryDetailDto,
  CategoryDto,
  CategoryTreeNodeDto,
} from '@robotics-platform/shared';
import type { CategoryRecord } from './category.model.js';

export function toCategoryDto(record: CategoryRecord): CategoryDto {
  return {
    id: record._id.toString(),
    type: record.type,
    name: record.name,
    nameAr: record.nameAr ?? null,
    slug: record.slug,
    description: record.description ?? null,
    descriptionAr: record.descriptionAr ?? null,
    iconUrl: record.iconUrl ?? null,
    parentId: record.parentId ? record.parentId.toString() : null,
    ancestors: record.ancestors.map((id) => id.toString()),
    sortOrder: record.sortOrder,
    isActive: record.isActive,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function buildCategoryTree(
  flatCategories: readonly CategoryDto[]
): CategoryTreeNodeDto[] {
  const byId = new Map<string, CategoryTreeNodeDto>();
  for (const category of flatCategories) {
    byId.set(category.id, { ...category, children: [] });
  }

  const roots: CategoryTreeNodeDto[] = [];
  for (const category of flatCategories) {
    const node = byId.get(category.id)!;
    if (category.parentId && byId.has(category.parentId)) {
      byId.get(category.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortRecursive = (nodes: CategoryTreeNodeDto[]) => {
    nodes.sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)
    );
    for (const child of nodes) {
      sortRecursive(child.children);
    }
  };
  sortRecursive(roots);

  return roots;
}

export function toCategoryDetailDto(
  record: CategoryRecord,
  ancestorRecords: readonly CategoryRecord[]
): CategoryDetailDto {
  const ancestorMap = new Map(
    ancestorRecords.map((item) => [item._id.toString(), item])
  );
  const breadcrumbs = record.ancestors
    .map((id) => ancestorMap.get(id.toString()))
    .filter((item): item is CategoryRecord => item !== undefined)
    .map((item) => ({
      id: item._id.toString(),
      name: item.name,
      nameAr: item.nameAr ?? null,
      slug: item.slug,
    }));

  return {
    ...toCategoryDto(record),
    breadcrumbs,
  };
}
