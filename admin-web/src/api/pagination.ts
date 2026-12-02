import type { Paginated } from './types';

/** Selection controls need all available options, not just a table's current page. */
export async function fetchAllPages<T>(loadPage: (page: number) => Promise<Paginated<T>>): Promise<T[]> {
  const first = await loadPage(1);
  const items = [...first.items];
  for (let page = 2; page <= first.totalPages; page += 1) {
    items.push(...(await loadPage(page)).items);
  }
  return items;
}
