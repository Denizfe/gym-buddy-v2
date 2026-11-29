import React, { useRef, useState } from 'react';
import { isNative, pickImageNative, resizeToJpeg, ImagePickCancelled, type PickedImage } from '../../services/native';

interface Props {
    onPicked: (image: PickedImage) => void;
    onError: (message: string) => void;
    disabled?: boolean;
    className?: string;
    children: React.ReactNode;
    ariaLabel?: string;
    /**
     * Show picker errors (e.g. camera permission denied) right under the
     * button. Without this, screens that render errors further down the page
     * left the message below the fold. Default true.
     */
    inlineError?: boolean;
}

/**
 * Camera / gallery picker. Android: native chooser (@capacitor/camera).
 * Web: file input. Either way the image is downscaled to ≤1280 px JPEG before upload.
 */
const ImagePickerButton: React.FC<Props> = ({ onPicked, onError, disabled, className, children, ariaLabel, inlineError = true }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const [pickError, setPickError] = useState<string | null>(null);
    const fail = (message: string) => (inlineError ? setPickError(message) : onError(message));

    const handleClick = async () => {
        setPickError(null);
        if (!isNative) {
            inputRef.current?.click();
            return;
        }
        try {
            onPicked(await pickImageNative());
        } catch (e) {
            if (e instanceof ImagePickCancelled) return;
            fail(e instanceof Error ? e.message : 'Fotoğraf alınamadı.');
        }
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
                <p className="mt-2 text-sm text-red-400 text-center" role="alert">
                    {pickError}
                </p>
            )}
        </>
    );
};

export default ImagePickerButton;
