import { beforeEach, describe, expect, it, vi } from 'vitest';

const cam = vi.hoisted(() => ({ getPhoto: vi.fn(), checkPermissions: vi.fn() }));
const settings = vi.hoisted(() => ({ open: vi.fn(async () => undefined) }));

vi.mock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => true },
    registerPlugin: (name: string) => (name === 'AppSettings' ? settings : {}),
}));
vi.mock('@capacitor/camera', () => ({ Camera: cam, CameraResultType: { DataUrl: 'dataUrl' }, CameraSource: { Prompt: 'PROMPT' } }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));
vi.mock('@capacitor/browser', () => ({ Browser: {} }));
vi.mock('@capacitor/haptics', () => ({ Haptics: {}, ImpactStyle: {}, NotificationType: {} }));

import {
    CAMERA_BLOCKED_MESSAGE,
    CAMERA_DENIED_MESSAGE,
    CameraPermissionError,
    ImagePickCancelled,
    getCameraPermission,
    mapCameraPermission,
    openAppSettings,
    pickImageNative,
} from '../services/native';

beforeEach(() => {
    cam.getPhoto.mockReset();
    cam.checkPermissions.mockReset();
    settings.open.mockClear();
});

describe('mapCameraPermission', () => {
    it('separates a first refusal from a permanent one', () => {
        expect(mapCameraPermission('granted')).toBe('granted');
        expect(mapCameraPermission('limited')).toBe('granted');
        expect(mapCameraPermission('prompt')).toBe('prompt');
        expect(mapCameraPermission('prompt-with-rationale')).toBe('denied-retry');
        expect(mapCameraPermission('denied')).toBe('blocked');
        expect(mapCameraPermission(undefined)).toBe('unsupported');
    });

    it('reads the camera alias from the plugin', async () => {
        cam.checkPermissions.mockResolvedValue({ camera: 'denied', photos: 'granted' });
        await expect(getCameraPermission()).resolves.toBe('blocked');
        cam.checkPermissions.mockRejectedValue(new Error('x'));
        await expect(getCameraPermission()).resolves.toBe('unsupported');
    });
});

describe('pickImageNative permission errors', () => {
    it('first refusal → retryable error, no Settings detour', async () => {
        cam.getPhoto.mockRejectedValue(new Error('User denied access to camera'));
        cam.checkPermissions.mockResolvedValue({ camera: 'prompt-with-rationale' });
        const err = await pickImageNative().catch((e) => e);
        expect(err).toBeInstanceOf(CameraPermissionError);
        expect(err.blocked).toBe(false);
        expect(err.message).toBe(CAMERA_DENIED_MESSAGE);
    });

    it('permanent refusal → blocked error pointing to Settings', async () => {
        cam.getPhoto.mockRejectedValue(new Error('User denied access to camera'));
        cam.checkPermissions.mockResolvedValue({ camera: 'denied' });
        const err = await pickImageNative().catch((e) => e);
        expect(err).toBeInstanceOf(CameraPermissionError);
        expect(err.blocked).toBe(true);
        expect(err.message).toBe(CAMERA_BLOCKED_MESSAGE);
    });

    it('cancelling is not an error', async () => {
        cam.getPhoto.mockRejectedValue(new Error('User cancelled photos app'));
        await expect(pickImageNative()).rejects.toBeInstanceOf(ImagePickCancelled);
        expect(cam.checkPermissions).not.toHaveBeenCalled();
    });
});

describe('openAppSettings', () => {
    it('calls the native AppSettings plugin', async () => {
        await expect(openAppSettings()).resolves.toBe(true);
        expect(settings.open).toHaveBeenCalledTimes(1);
    });

    it('reports failure instead of throwing', async () => {
        settings.open.mockRejectedValueOnce(new Error('unavailable'));
        await expect(openAppSettings()).resolves.toBe(false);
    });
});
