import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Barcode, Camera, ImageUp, Search, VideoOff } from 'lucide-react';
import { normalizeIsbn } from '@family-bookshelf/shared';

export interface BarcodeScannerProps {
  onIsbnDetected: (isbn: string) => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.readAsDataURL(file);
  });
}

function stopVideoTracks(video: HTMLVideoElement | null): void {
  if (!video || !video.srcObject) return;
  const stream = video.srcObject as MediaStream;
  if (typeof stream.getTracks === 'function') {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  video.srcObject = null;
}

/**
 * ISBN barcode scanner supporting live camera scanning over HTTPS/localhost
 * and graceful ISBN text entry + photo capture fallback on plain HTTP LANs.
 */
export function BarcodeScanner({ onIsbnDetected }: BarcodeScannerProps) {
  const isbnInputId = useId();
  const photoInputId = useId();

  const canUseLiveCamera =
    typeof window !== 'undefined' &&
    Boolean(window.isSecureContext) &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const [isbnInput, setIsbnInput] = useState('');
  const [isbnError, setIsbnError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decodingPhoto, setDecodingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const mountedRef = useRef(true);
  const onIsbnDetectedRef = useRef(onIsbnDetected);
  onIsbnDetectedRef.current = onIsbnDetected;

  const stopCamera = useCallback(() => {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // Ignore teardown errors from browser camera controls
      }
      controlsRef.current = null;
    }
    stopVideoTracks(videoRef.current);
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!cameraActive || !canUseLiveCamera) return;
    let cancelled = false;
    setCameraStarting(true);
    setCameraError(null);

    const reader = new BrowserMultiFormatReader();
    reader
      .decodeFromVideoDevice(undefined, videoRef.current ?? undefined, (result) => {
        if (cancelled || !mountedRef.current || !result) return;
        const rawText = result.getText();
        const normalized = normalizeIsbn(rawText);
        if (normalized) {
          setIsbnInput(normalized);
          setIsbnError(null);
          stopCamera();
          onIsbnDetectedRef.current(normalized);
        } else {
          setCameraError(`Detected barcode "${rawText}", which is not a valid ISBN.`);
        }
      })
      .then((controls) => {
        if (cancelled || !mountedRef.current) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setCameraStarting(false);
      })
      .catch((err: unknown) => {
        if (cancelled || !mountedRef.current) return;
        setCameraActive(false);
        setCameraStarting(false);
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Camera access was unavailable. Try typing the ISBN or taking a barcode photo.'
        );
      });

    return () => {
      cancelled = true;
      if (controlsRef.current) {
        try {
          controlsRef.current.stop();
        } catch {
          // Ignore teardown errors
        }
        controlsRef.current = null;
      }
      stopVideoTracks(videoRef.current);
    };
  }, [cameraActive, canUseLiveCamera, stopCamera]);

  const handleIsbnSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeIsbn(isbnInput);
    if (!normalized) {
      setIsbnError('Please enter a valid 10- or 13-digit ISBN.');
      return;
    }
    setIsbnError(null);
    setPhotoFeedback(null);
    onIsbnDetectedRef.current(normalized);
  };

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || decodingPhoto) return;

    setDecodingPhoto(true);
    setPhotoFeedback(null);
    setIsbnError(null);

    let objectUrl: string | null = null;
    try {
      const imageUrl =
        typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
          ? (objectUrl = URL.createObjectURL(file))
          : await readFileAsDataUrl(file);

      const reader = new BrowserMultiFormatReader();
      const result = await reader.decodeFromImageUrl(imageUrl);
      const rawText = result.getText();
      const normalized = normalizeIsbn(rawText);

      if (!normalized) {
        setPhotoFeedback(`Found "${rawText}", but it is not a valid ISBN barcode.`);
        return;
      }

      setIsbnInput(normalized);
      onIsbnDetectedRef.current(normalized);
    } catch {
      setPhotoFeedback('No ISBN barcode detected in that photo. Try typing the ISBN instead.');
    } finally {
      if (objectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
      if (mountedRef.current) {
        setDecodingPhoto(false);
      }
    }
  };

  return (
    <div
      className="rounded-2xl p-4 sm:p-5"
      style={{
        backgroundColor: 'var(--bg-surface-elevated)',
        border: '1px solid var(--border-color)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--badge-bg)', color: 'var(--badge-text)' }}
          >
            <Barcode className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-extrabold sm:text-base">Barcode &amp; ISBN</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {canUseLiveCamera
                ? 'Use your camera, snap a barcode photo, or type an ISBN.'
                : 'Live camera requires HTTPS or localhost. Use ISBN typing or snap a barcode photo below.'}
            </p>
          </div>
        </div>

        {canUseLiveCamera && (
          <button
            type="button"
            onClick={() => (cameraActive ? stopCamera() : setCameraActive(true))}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition"
            style={{
              backgroundColor: cameraActive ? 'var(--bg-surface)' : 'var(--accent-primary)',
              color: cameraActive ? 'var(--text-primary)' : 'var(--accent-contrast)',
              border: '1px solid var(--border-color)',
            }}
          >
            {cameraActive ? (
              <>
                <VideoOff className="h-4 w-4" />
                Stop Camera
              </>
            ) : (
              <>
                <Camera className="h-4 w-4" />
                Start Camera
              </>
            )}
          </button>
        )}
      </div>

      {canUseLiveCamera && cameraActive && (
        <div className="mt-4 overflow-hidden rounded-xl border border-black/20 bg-black/80">
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label="Barcode camera viewfinder"
            className="aspect-video w-full object-cover"
          />
          <p className="px-3 py-1.5 text-center text-xs font-semibold text-white/80">
            {cameraStarting
              ? 'Starting camera...'
              : 'Point the camera at the ISBN barcode on the back cover'}
          </p>
        </div>
      )}

      {cameraError && (
        <p className="mt-3 text-xs font-semibold text-amber-600" role="status">
          {cameraError}
        </p>
      )}

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
        <form onSubmit={handleIsbnSubmit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-[180px] flex-1">
            <label
              htmlFor={isbnInputId}
              className="mb-1 block text-xs font-bold"
              style={{ color: 'var(--text-secondary)' }}
            >
              ISBN-10 or ISBN-13
            </label>
            <input
              id={isbnInputId}
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              value={isbnInput}
              onChange={(e) => {
                setIsbnInput(e.target.value);
                if (isbnError) setIsbnError(null);
              }}
              placeholder="e.g. 9780140328721"
              className="w-full rounded-xl px-3 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
              }}
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-contrast)',
            }}
          >
            <Search className="h-3.5 w-3.5" />
            Look up ISBN
          </button>
        </form>

        <div className="flex items-end">
          <input
            id={photoInputId}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label="Read barcode photo"
            onChange={(e) => void handlePhotoUpload(e)}
            className="sr-only"
          />
          <label
            htmlFor={photoInputId}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-color)',
            }}
          >
            <ImageUp className="h-4 w-4" />
            {decodingPhoto ? 'Reading Photo...' : 'Read Barcode Photo'}
          </label>
        </div>
      </div>

      {isbnError && (
        <p className="mt-2 text-xs font-semibold text-red-500" role="status">
          {isbnError}
        </p>
      )}

      {photoFeedback && (
        <p className="mt-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }} role="status">
          {photoFeedback}
        </p>
      )}
    </div>
  );
}
