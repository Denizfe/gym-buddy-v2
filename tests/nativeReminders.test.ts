import { beforeEach, describe, expect, it, vi } from 'vitest';

// Simulate the Android runtime for services/native.ts.
const ln = vi.hoisted(() => ({
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    createChannel: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    schedule: vi.fn(async () => ({ notifications: [] })),
    getPending: vi.fn(async () => ({ notifications: [] as { id: number }[] })),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, registerPlugin: () => ({}) }));
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: ln }));
vi.mock('@capacitor/browser', () => ({ Browser: {} }));
vi.mock('@capacitor/camera', () => ({ Camera: {}, CameraResultType: {}, CameraSource: {} }));
vi.mock('@capacitor/haptics', () => ({ Haptics: {}, ImpactStyle: {}, NotificationType: {} }));

import { scheduleTestReminder, scheduleWaterReminders, TEST_REMINDER_DELAY_SEC, TEST_REMINDER_ID } from '../services/native';

beforeEach(() => {
    Object.values(ln).forEach((f) => f.mockClear());
});

describe('test reminder (device verification helper)', () => {
    it('schedules one inexact notification ~30 s ahead on the water channel', async () => {
        ln.checkPermissions.mockResolvedValue({ display: 'granted' });
        const now = new Date(2026, 10, 29, 12, 0, 0);
        await expect(scheduleTestReminder(now)).resolves.toBe('scheduled');
        expect(ln.createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'water-reminders', importance: 4 }));
        const n = (ln.schedule.mock.calls[0] as unknown as [{ notifications: Record<string, any>[] }])[0].notifications;
        expect(n).toHaveLength(1);
        expect(n[0]).toMatchObject({ id: TEST_REMINDER_ID, channelId: 'water-reminders', isExactNotification: false, smallIcon: 'ic_stat_water' });
        expect(n[0].schedule.at.getTime() - now.getTime()).toBe(TEST_REMINDER_DELAY_SEC * 1000);
    });

    it('does not schedule without notification permission', async () => {
        ln.checkPermissions.mockResolvedValue({ display: 'denied' });
        await expect(scheduleTestReminder()).resolves.toBe('no-permission');
        expect(ln.schedule).not.toHaveBeenCalled();
    });
});

describe('daily reminders', () => {
    it('never request exact alarms (no "Alarms & reminders" settings detour)', async () => {
        ln.checkPermissions.mockResolvedValue({ display: 'granted' });
        await scheduleWaterReminders(60);
        const n = (ln.schedule.mock.calls[0] as unknown as [{ notifications: Record<string, any>[] }])[0].notifications;
        expect(n.length).toBeGreaterThan(0);
        expect(n.every((x) => x.isExactNotification === false && x.id !== TEST_REMINDER_ID)).toBe(true);
    });
});
