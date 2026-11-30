'use client'

// The photo parts of a booking's message thread, shared by the customer's and
// the Tidy Pro's views: the composer's attach button and preview, and a sent
// photo inside a bubble, which opens full screen when tapped.
import { useEffect, useRef, useState } from 'react'
import { PHOTO_UPLOAD_FAILED_MESSAGE, prepareMessagePhoto } from '@/lib/photoUpload'

export type DraftPhoto = { file: File; previewUrl: string }

// A photo chosen in the composer, waiting to be sent: shrunk once when picked so
// sending is quick.
export function useDraftPhoto() {
  const [photo, setPhoto] = useState<DraftPhoto | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function replace(next: DraftPhoto | null) {
    setPhoto((prev) => {
      if (prev && prev.previewUrl !== next?.previewUrl) URL.revokeObjectURL(prev.previewUrl)
      return next
    })
  }

  async function pick(file: File) {
    setError(null)
    setPreparing(true)
    try {
      const prepared = await prepareMessagePhoto(file)
      if ('error' in prepared) {
        setError(prepared.error)
        return
      }
      replace({ file: prepared, previewUrl: URL.createObjectURL(prepared) })
    } catch {
      setError(PHOTO_UPLOAD_FAILED_MESSAGE)
    } finally {
      setPreparing(false)
    }
  }

  return {
    photo,
    preparing,
    error,
    pick,
    // Removed by the sender: its preview goes too.
    clear: () => replace(null),
    // Taken out for sending. The caller keeps the preview URL (it stands in for the
    // photo until the sent message arrives) and calls releasePhoto when done.
    take: () => {
      const taken = photo
      setPhoto(null)
      return taken
    },
    // Put back after a failed send.
    restore: (p: DraftPhoto) => setPhoto(p),
    clearError: () => setError(null),
  }
}

export function releasePhoto(photo: DraftPhoto | null) {
  if (photo) URL.revokeObjectURL(photo.previewUrl)
}

export function AttachPhotoButton({ onPick, disabled }: { onPick: (file: File) => void; disabled?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
        aria-label="Add a photo"
        className="w-9 h-9 flex-shrink-0 flex items-center justify-center rounded-full border border-slate-200 text-slate-500 disabled:opacity-40"
      >
        <IconPhoto />
      </button>
      {/* image/* lets a phone offer the camera as well as the photo library. */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
      />
    </>
  )
}

export function DraftPhotoPreview({ photo, preparing, onRemove }: { photo: DraftPhoto | null; preparing: boolean; onRemove: () => void }) {
  if (!photo && !preparing) return null
  return (
    <div className="max-w-sm mx-auto w-full mb-2">
      {photo ? (
        <div className="relative inline-block">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
          <img src={photo.previewUrl} alt="Photo to send" className="h-20 w-20 rounded-xl object-cover border border-slate-200" />
          <button
            type="button"
            onClick={onRemove}
            aria-label="Remove photo"
            className="absolute -top-2 -right-2 w-6 h-6 flex items-center justify-center rounded-full bg-slate-800 text-white"
          >
            <IconClose size={12} />
          </button>
        </div>
      ) : (
        <p role="status" className="text-xs text-slate-500">
          Getting your photo ready…
        </p>
      )}
    </div>
  )
}

// A photo in a message bubble. `onLoad` lets the thread keep its place at the
// bottom once the image's height is known.
export function MessagePhoto({ src, alt, onLoad, hasCaption }: { src: string; alt: string; onLoad?: () => void; hasCaption: boolean }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="View photo full screen" className={`block ${hasCaption ? 'mb-2' : ''}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- served by our own authenticated route */}
        <img src={src} alt={alt} onLoad={onLoad} className="max-h-64 w-auto max-w-full rounded-xl object-cover bg-white/10" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          onClick={() => setOpen(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own authenticated route */}
          <img src={src} alt={alt} className="max-h-full max-w-full object-contain" />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close photo"
            autoFocus
            className="absolute top-4 right-4 w-10 h-10 flex items-center justify-center rounded-full bg-white/15 text-white safe-area-inset-top"
          >
            <IconClose size={16} />
          </button>
        </div>
      )}
    </>
  )
}

function IconPhoto() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
    </svg>
  )
}

function IconClose({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
