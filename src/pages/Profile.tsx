import PageHeader from '../components/PageHeader'
import StatusMessage from '../components/StatusMessage'
import { Input } from '../components/FormControls'
import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, LogOut, User as UserIcon, StickyNote, Sun, Moon, Monitor, X } from 'lucide-react'
import { useThemeStore } from '../store/themeStore'
import { useAuthStore } from '../store/authStore'
import { updateProfile, uploadAvatar } from '../lib/profile'
import { signOut } from '../lib/auth'
import Card from '../components/card'
import Button from '../components/Button'
import Avatar from '../components/Avatar'
import ImageCropModal from '../components/ImageCropModal'

export default function Profile() {
  const { profile, setProfile } = useAuthStore()
  const { theme, setTheme } = useThemeStore()
  const navigate = useNavigate()
  const [fullName, setFullName] = useState(profile?.full_name || '')
  const [upiId, setUpiId] = useState(profile?.upi_id || '')
  const [message, setMessage] = useState('')
  const [phone, setPhone] = useState(profile?.phone || '')

  const [loading, setLoading] = useState(false)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [cropperOpen, setCropperOpen] = useState(false)
  const [showEnlargeModal, setShowEnlargeModal] = useState(false)
  const [selectedImgSrc, setSelectedImgSrc] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!showEnlargeModal) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowEnlargeModal(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showEnlargeModal])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setMessage('')
    try {
      const updated = await updateProfile({ full_name: fullName, upi_id: upiId, phone })
      setProfile(updated)
      setMessage('Saved')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setLoading(false)
    }
  }

  const handleLogout = async () => {
    await signOut()
    navigate('/login')
  }

  const handleAvatarFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Read the file as data URL to pass to cropper modal
    const reader = new FileReader()
    reader.onload = () => {
      setSelectedImgSrc(reader.result as string)
      setCropperOpen(true)
    }
    reader.readAsDataURL(file)

    // Reset input value so selecting the same file again triggers change event
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleCropApply = async (croppedBlob: Blob) => {
    setAvatarUploading(true)
    setMessage('')
    try {
      // Create a File from the cropped blob
      const file = new File([croppedBlob], `avatar-${Date.now()}.jpg`, { type: 'image/jpeg' })
      const newUrl = await uploadAvatar(file)
      if (profile) setProfile({ ...profile, avatar_url: newUrl })
      setCropperOpen(false)
      setSelectedImgSrc('')
      setMessage('Profile picture updated successfully')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to upload photo')
    } finally {
      setAvatarUploading(false)
    }
  }

  const handleCropperClose = () => {
    if (avatarUploading) return
    setCropperOpen(false)
    setSelectedImgSrc('')
  }

  return (
    <div className="app-page">
      <PageHeader title={<> Profile </>} />

      <div className="flex items-center gap-3 mb-5">
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              if (profile?.avatar_url) {
                setShowEnlargeModal(true)
              } else {
                fileInputRef.current?.click()
              }
            }}
            className="relative group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl shrink-0 transition-transform active:scale-95 block"
            style={{ opacity: avatarUploading ? 0.6 : 1 }}
            title={profile?.avatar_url ? 'Click to view full photo' : 'Click to upload profile picture'}
            aria-label={profile?.avatar_url ? 'View full profile photo' : 'Upload profile picture'}
            disabled={avatarUploading}
          >
            <Avatar name={fullName || 'U'} size="lg" src={profile?.avatar_url || undefined} />
            {profile?.avatar_url && (
              <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl flex items-center justify-center text-white text-[11px] font-medium backdrop-blur-[1px]">
                View
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              fileInputRef.current?.click()
            }}
            className="absolute -bottom-1 -right-1 bg-primary text-white rounded-full p-1 flex items-center justify-center shadow-md hover:scale-110 active:scale-95 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            style={{ width: 24, height: 24 }}
            title="Change profile picture"
            aria-label="Change profile picture"
            disabled={avatarUploading}
          >
            <Camera size={13} />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={handleAvatarFileSelect}
            disabled={avatarUploading}
          />
        </div>
        <div>
          <p className="font-semibold">{profile?.full_name}</p>
          <p className="text-sm text-text-muted">{profile?.email}</p>
          <p className="text-sm text-text-muted">{profile?.phone}</p>
        </div>
      </div>

      {/* Enlarged Photo Modal */}
      {showEnlargeModal && profile?.avatar_url && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Your profile photo"
          onClick={() => setShowEnlargeModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-sm w-full bg-[var(--color-bg)] rounded-2xl border border-[var(--color-border)] shadow-2xl overflow-hidden flex flex-col items-center p-4"
          >
            <div className="w-full flex items-center justify-between pb-3 border-b border-[var(--color-border)] mb-3">
              <div className="min-w-0 pr-2">
                <h3 className="font-bold text-base leading-tight truncate">{fullName || 'Your Profile'}</h3>
                <p className="text-xs text-[var(--color-text-muted)]">Profile Picture</p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnlargeModal(false)}
                className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] transition-colors"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="w-full aspect-square rounded-xl overflow-hidden bg-neutral-950 flex items-center justify-center border border-[var(--color-border)]">
              <img
                src={profile.avatar_url}
                alt={fullName || 'Profile'}
                className="w-full h-full object-cover rounded-xl select-none"
              />
            </div>

            <div className="w-full mt-3.5 flex gap-2">
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setShowEnlargeModal(false)
                  fileInputRef.current?.click()
                }}
                className="flex-1 text-xs py-2 flex items-center justify-center gap-1.5 font-semibold"
              >
                <Camera size={14} /> Change Photo
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowEnlargeModal(false)}
                className="flex-1 text-xs py-2"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      <ImageCropModal
        isOpen={cropperOpen}
        imageSrc={selectedImgSrc}
        onClose={handleCropperClose}
        onApply={handleCropApply}
        loading={avatarUploading}
      />

      <form onSubmit={handleSave}>
        <Card className="p-4 mb-4">
          {message && (
            <StatusMessage tone={message.includes('Saved') || message.includes('updated') ? 'success' : 'error'}>
              {message}
            </StatusMessage>
          )}

          <label htmlFor="profile-field-20" className="flex items-center gap-1.5 text-sm mb-1 text-text-muted font-medium">
            <UserIcon size={14} /> Full Name
          </label>
          <Input
            id="profile-field-20"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full mb-4 px-3 py-2.5 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
          />

          <label htmlFor="profile-field-21" className="flex items-center gap-1.5 text-sm mb-1 text-text-muted font-medium">
            <UserIcon size={14} /> Phone Number
          </label>
          <Input
            id="profile-field-21"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 9876543210"
            className="w-full mb-4 px-3 py-2.5 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <label htmlFor="profile-upi" className="block text-sm mb-1 font-medium">UPI ID</label>
          <Input
            id="profile-upi"
            type="text"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="yourname@upi"
            className="w-full mb-1 px-3 py-2.5 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <p className="text-xs text-text-muted mb-4">Needed so friends can pay you via UPI</p>

          <Button type="submit" loading={loading} className="w-full">
            {loading ? 'Saving...' : 'Save Changes'}
          </Button>
        </Card>
      </form>

      <Card className="p-4 mb-3">
        <p className="text-sm font-semibold mb-3">Appearance</p>
        <div className="flex gap-2">
          <button
            type="button"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
            className="flex-1 flex flex-col items-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors"
            style={{
              borderColor: theme === 'light' ? 'var(--color-primary)' : 'var(--color-border)',
              background: theme === 'light' ? 'var(--color-accent-soft)' : 'transparent',
              color: theme === 'light' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            }}
          >
            <Sun size={18} />
            Light
          </button>
          <button
            type="button"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
            className="flex-1 flex flex-col items-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors"
            style={{
              borderColor: theme === 'dark' ? 'var(--color-primary)' : 'var(--color-border)',
              background: theme === 'dark' ? 'var(--color-accent-soft)' : 'transparent',
              color: theme === 'dark' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            }}
          >
            <Moon size={18} />
            Dark
          </button>
          <button
            type="button"
            aria-pressed={theme === 'system'}
            onClick={() => setTheme('system')}
            className="flex-1 flex flex-col items-center gap-1.5 py-2.5 rounded-xl border text-sm font-semibold transition-colors"
            style={{
              borderColor: theme === 'system' ? 'var(--color-primary)' : 'var(--color-border)',
              background: theme === 'system' ? 'var(--color-accent-soft)' : 'transparent',
              color: theme === 'system' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            }}
          >
            <Monitor size={18} />
            System
          </button>
        </div>
      </Card>
      <Button variant="secondary" onClick={() => navigate('/personal-notes')} className="w-full flex items-center justify-center gap-2 mb-3">
        <StickyNote size={16} /> Personal Notes
      </Button>

      <Button variant="danger" onClick={handleLogout} className="w-full flex items-center justify-center gap-2">
        <LogOut size={16} /> Logout
      </Button>
    </div>
  )
}
