export type SavedSearch = { query: string; savedAt: string }
const STORAGE_KEY = "portada-saved-searches"

export function readSavedSearches(): SavedSearch[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]")
    return Array.isArray(data)
      ? data.filter(
          (item): item is SavedSearch =>
            item &&
            typeof item.query === "string" &&
            typeof item.savedAt === "string",
        )
      : []
  } catch {
    return []
  }
}

export function writeSavedSearches(searches: SavedSearch[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(searches))
    return true
  } catch {
    return false
  }
}
