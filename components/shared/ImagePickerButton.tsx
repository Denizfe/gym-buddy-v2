import React, { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import {
    isNative,
    pickImageNative,
    resizeToJpeg,
    ImagePickCancelled,
    CameraPermissionError,
    getCameraPermission,
    openAppSettings,
    type PickedImage,
} from '../../services/native';

interface Props {
    onPicked: (image: PickedImage) => void;
    onError: (message: string) => void;
    disabled?: boolean;
    className?: string;
    children: React.ReactNode;
    ariaLabel?: string;
    /**
     * Show picker errors right under the button. Without this, screens that
     * render errors further down the page left the message below the fold.
     * Default true. Camera-permission problems are always shown inline, because
     * they come with the "Ayarlara Git" button.
     */
    inlineError?: boolean;
}

const CAMERA_ALLOWED_MESSAGE = 'Kamera izni verildi. Fotoğraf çekmek için düğmeye tekrar dokunun.';

/**
 * Camera / gallery picker. Android: native chooser (@capacitor/camera).
 * Web: file input. Either way the image is downscaled to ≤1280 px JPEG before upload.
 */
const ImagePickerButton: React.FC<Props> = ({ onPicked, onError, disabled, className, children, ariaLabel, inlineError = true }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const [pickError, setPickError] = useState<string | null>(null);
    const [cameraBlocked, setCameraBlocked] = useState(false);
    const [info, setInfo] = useState<string | null>(null);
    const fail = (message: string) => (inlineError ? setPickError(message) : onError(message));

    // Back from Android Settings: re-check the permission, but never start the
    // camera on our own; the user taps the button again.
    useEffect(() => {
        if (!isNative || !cameraBlocked) return;
        let remove: (() => void) | undefined;
        let cancelled = false;
        CapApp.addListener('appStateChange', async ({ isActive }) => {
            if (!isActive) return;
            const state = await getCameraPermission();
            if (cancelled) return;
            if (state === 'granted') {
                setCameraBlocked(false);
                setPickError(null);
                setInfo(CAMERA_ALLOWED_MESSAGE);
            } else if (state !== 'blocked') {
                // e.g. Android reset the permission to "ask every time".
                setCameraBlocked(false);
            }
        }).then((h) => {
            if (cancelled) h.remove();
            else remove = () => h.remove();
        });
        return () => {
            cancelled = true;
            remove?.();
        };
    }, [cameraBlocked]);

    const handleClick = async () => {
        setPickError(null);
        setInfo(null);
        if (!isNative) {
            inputRef.current?.click();
            return;
        }
        try {
            const image = await pickImageNative();
            setCameraBlocked(false);
            onPicked(image);
        } catch (e) {
            if (e instanceof ImagePickCancelled) return;
            if (e instanceof CameraPermissionError) {
                setCameraBlocked(e.blocked);
                setPickError(e.message);
                return;
            }
            fail(e instanceof Error ? e.message : 'Fotoğraf alınamadı.');
        }
    };

    const handleOpenSettings = async () => {
        const opened = await openAppSettings();
        if (!opened) setPickError('Ayarlar açılamadı. Ayarlar > Uygulamalar > Gym Buddy > İzinler bölümünden kameraya izin verin.');
    };

    const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        try {
            onPicked(await resizeToJpeg(file));
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Fotoğraf okunamadı.');
        }
    };

    return (
        <>
            {!isNative && (
                <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFile} />
            )}
            <button type="button" onClick={handleClick} disabled={disabled} className={className} aria-label={ariaLabel}>
                {children}
            </button>
            {pickError && (
                <div className="mt-2 text-center" role="alert">
                    <p className="text-sm text-red-400">{pickError}</p>
                    {cameraBlocked && (
                        <button
                            type="button"
                            onClick={handleOpenSettings}
                            className="mt-2 inline-flex items-center justify-center min-h-[40px] px-4 rounded-lg bg-slate-700 text-white text-sm font-semibold active:bg-slate-600"
                        >
                            Ayarlara Git
                        </button>
                    )}
                </div>
            )}
            {info && (
                <p className="mt-2 text-sm text-emerald-400 text-center" role="status">
                    {info}
                </p>
            )}
        </>
    );
};

export default ImagePickerButton;
