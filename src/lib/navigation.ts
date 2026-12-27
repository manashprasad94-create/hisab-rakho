import { Bell, Home, PiggyBank, StickyNote, User, Users, Wallet } from 'lucide-react'

export const destinations = [
  { path: '/dashboard', label: 'Home', icon: Home, matches: ['/dashboard', '/balance/'] },
  { path: '/friends', label: 'Friends', icon: Users, matches: ['/friends', '/add-transaction'] },
  { path: '/expenses', label: 'Expenses', icon: Wallet, matches: ['/expenses', '/add-expense'] },
  { path: '/group-funds', label: 'Group funds', icon: PiggyBank, matches: ['/group-funds', '/group-fund/'], desktop: true },
  { path: '/personal-notes', label: 'Personal notes', icon: StickyNote, matches: ['/personal-notes'], desktop: true },
  { path: '/updates', label: 'Updates', icon: Bell, matches: ['/updates'], desktop: true },
  { path: '/profile', label: 'Profile', icon: User, matches: ['/profile'] },
]

export const mobileTabPaths = destinations.filter(({ desktop }) => !desktop).map(({ path }) => path)
