export type NoteDraft = { title: string; content: string; tags: string }
export type SavedNoteDraft = NoteDraft & { id: string; updatedAt: number }
export const emptyNoteDraft: NoteDraft = { title: '', content: '', tags: '' }
export const noteDraftEvent = 'sv:note-drafts-changed'
const prefix = (userId: number) => `sv-note-new-draft:${userId}:`
const valid = (value: unknown): value is NoteDraft => !!value && typeof value === 'object' && ['title', 'content', 'tags'].every(key => typeof (value as Record<string, unknown>)[key] === 'string')

export function readNewDraft(userId: number, id: string): SavedNoteDraft | null {
  try {
    const value = JSON.parse(localStorage.getItem(prefix(userId) + id) || 'null')
    return valid(value) && 'updatedAt' in value && typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt)
      ? { title: value.title, content: value.content, tags: value.tags, updatedAt: value.updatedAt, id } : null
  } catch { return null }
}
export function listNewDrafts(userId: number): SavedNoteDraft[] {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(prefix(userId)))
      .map(key => readNewDraft(userId, key.slice(prefix(userId).length)))
      .filter((draft): draft is SavedNoteDraft => !!draft)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  } catch { return [] }
}
export function saveNewDraft(userId: number, id: string, draft: NoteDraft) {
  const previous = readNewDraft(userId, id)
  if (previous && previous.title === draft.title && previous.content === draft.content && previous.tags === draft.tags) return
  localStorage.setItem(prefix(userId) + id, JSON.stringify({ title: draft.title, content: draft.content, tags: draft.tags, updatedAt: Date.now() }))
  window.dispatchEvent(new Event(noteDraftEvent))
}
export function removeNewDraft(userId: number, id: string) {
  localStorage.removeItem(prefix(userId) + id)
  window.dispatchEvent(new Event(noteDraftEvent))
}
export function migrateNewDraft(userId: number) {
  try {
    const legacy = JSON.parse(sessionStorage.getItem('sv-note-draft:new') || 'null')
    if (!valid(legacy)) return
    saveNewDraft(userId, crypto.randomUUID(), legacy)
    sessionStorage.removeItem('sv-note-draft:new')
  } catch { /* Keep the legacy draft if persistent storage is unavailable. */ }
}
