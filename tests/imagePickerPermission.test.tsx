// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const cam = vi.hoisted(() => ({ getPhoto: vi.fn(), checkPermissions: vi.fn() }));
const settings = vi.hoisted(() => ({ open: vi.fn(async () => undefined) }));
const appEvents = vi.hoisted(() => ({ listener: null as null | ((s: { isActive: boolean }) => void) }));

vi.mock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => true },
    registerPlugin: (name: string) => (name === 'AppSettings' ? settings : {}),
}));
vi.mock('@capacitor/camera', () => ({ Camera: cam, CameraResultType: { DataUrl: 'dataUrl' }, CameraSource: { Prompt: 'PROMPT' } }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));
vi.mock('@capacitor/browser', () => ({ Browser: {} }));
vi.mock('@capacitor/haptics', () => ({ Haptics: {}, ImpactStyle: {}, NotificationType: {} }));
vi.mock('@capacitor/app', () => ({
    App: {
        addListener: vi.fn(async (_event: string, cb: (s: { isActive: boolean }) => void) => {
            appEvents.listener = cb;
            return { remove: () => (appEvents.listener = null) };
        }),
    },
}));

import ImagePickerButton from '../components/shared/ImagePickerButton';
import { CAMERA_BLOCKED_MESSAGE, CAMERA_DENIED_MESSAGE } from '../services/native';

beforeEach(() => {
    cam.getPhoto.mockReset();
    cam.checkPermissions.mockReset();
    settings.open.mockClear();
    appEvents.listener = null;
});
afterEach(cleanup);

const setup = () => {
    const onPicked = vi.fn();
    const onError = vi.fn();
    render(
        <ImagePickerButton onPicked={onPicked} onError={onError} inlineError={false}>
            Fotoğraf
        </ImagePickerButton>,
    );
    return { onPicked, onError };
};

describe('ImagePickerButton camera permission', () => {
    it('first refusal: inline explanation, no Settings button', async () => {
        cam.getPhoto.mockRejectedValue(new Error('User denied access to camera'));
        cam.checkPermissions.mockResolvedValue({ camera: 'prompt-with-rationale' });
        const { onError } = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Fotoğraf' }));
        expect(await screen.findByText(CAMERA_DENIED_MESSAGE)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Ayarlara Git' })).toBeNull();
        expect(onError).not.toHaveBeenCalled();
    });

    it('permanent refusal: Settings button opens app settings; returning with permission re-checks without starting the camera', async () => {
        cam.getPhoto.mockRejectedValue(new Error('User denied access to camera'));
        cam.checkPermissions.mockResolvedValue({ camera: 'denied' });
        const { onPicked } = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Fotoğraf' }));
        expect(await screen.findByText(CAMERA_BLOCKED_MESSAGE)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Ayarlara Git' }));
        await waitFor(() => expect(settings.open).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(appEvents.listener).not.toBeNull());

        // Back from Settings, still refused: message stays.
        await act(async () => appEvents.listener!({ isActive: true }));
        expect(screen.getByText(CAMERA_BLOCKED_MESSAGE)).toBeTruthy();

        // Back from Settings with the permission granted.
        cam.checkPermissions.mockResolvedValue({ camera: 'granted' });
        await act(async () => appEvents.listener!({ isActive: true }));
        expect(await screen.findByText(/Kamera izni verildi/)).toBeTruthy();
        expect(screen.queryByText(CAMERA_BLOCKED_MESSAGE)).toBeNull();
        expect(cam.getPhoto).toHaveBeenCalledTimes(1); // not restarted automatically
        expect(onPicked).not.toHaveBeenCalled();
    });

    it('other errors still go to the screen when inlineError is false', async () => {
        cam.getPhoto.mockRejectedValue(new Error('Kamera meşgul'));
        const { onError } = setup();
        fireEvent.click(screen.getByRole('button', { name: 'Fotoğraf' }));
        await waitFor(() => expect(onError).toHaveBeenCalledWith('Kamera meşgul'));
    });
});
