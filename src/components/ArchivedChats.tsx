import { Archive, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { listArchivedChats } from '../lib/friends'
import Avatar from './Avatar'

export default function ArchivedChats({ chats }: {
  chats: Awaited<ReturnType<typeof listArchivedChats>>
}) {
  if (!chats.length) return null
  return (
    <section aria-label="Archived chats" className="mb-5">
      <h2 className="mb-2 flex items-center gap-2">
        <Archive size={16} aria-hidden="true" /> Archived chats
      </h2>
      <div className="record-list">
        {chats.map(person => (
          <Link key={person.id} to={`/friends/${person.id}?archive=1`}
            className="flex items-center gap-3 p-4 hover:bg-surface-muted">
            <Avatar name={person.full_name} src={person.avatar_url || undefined} />
            <span className="flex-1 truncate font-semibold">{person.full_name}</span>
            <span className="shrink-0 text-xs text-text-muted">Read-only</span>
            <ChevronRight size={18} className="text-text-muted" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </section>
  )
}
