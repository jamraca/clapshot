import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordDisplay } from '../lib/asset_browser/screenRecording';

class TestTrack extends EventTarget {
    stop = vi.fn();
}

class TestRecorder extends EventTarget {
    static mimeType = 'video/webm;codecs=vp9';
    state = 'inactive';
    mimeType = TestRecorder.mimeType;

    start() {
        this.state = 'recording';
    }

    stop() {
        this.state = 'inactive';
        const event = new Event('dataavailable');
        Object.defineProperty(event, 'data', { value: new Blob(['frame'], { type: this.mimeType }) });
        this.dispatchEvent(event);
        this.dispatchEvent(new Event('stop'));
    }
}

function displayStream() {
    const track = new TestTrack();
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
    return { stream, track };
}

afterEach(() => vi.unstubAllGlobals());

describe('Capture a screen recording for upload', () => {
    it.each([
        ['video/webm;codecs=vp9', 'video/webm', '.webm'],
        ['video/mp4;codecs=avc1', 'video/mp4', '.mp4'],
    ])('retains the browser-selected format %s', async (mime, type, extension) => {
        TestRecorder.mimeType = mime;
        vi.stubGlobal('MediaRecorder', TestRecorder);
        const { stream, track } = displayStream();
        const capture = recordDisplay(stream);
        capture.stop();
        const result = await capture.finished;
        expect(result?.type).toBe(type);
        expect(result?.name.endsWith(extension)).toBe(true);
        expect(result?.size).toBe(5);
        expect(track.stop).toHaveBeenCalledTimes(1);
    });

    it('finishes when the browser ends screen sharing', async () => {
        vi.stubGlobal('MediaRecorder', TestRecorder);
        const { stream, track } = displayStream();
        const capture = recordDisplay(stream);
        track.dispatchEvent(new Event('ended'));
        expect((await capture.finished)?.size).toBe(5);
        expect(track.stop).toHaveBeenCalledTimes(1);
    });

    it('releases the shared screen and drops the recording when canceled', async () => {
        vi.stubGlobal('MediaRecorder', TestRecorder);
        const { stream, track } = displayStream();
        const capture = recordDisplay(stream);
        capture.discard();
        expect(await capture.finished).toBeNull();
        expect(track.stop).toHaveBeenCalledTimes(1);
    });

    it('releases the shared screen if the browser refuses to start encoding', () => {
        vi.stubGlobal('MediaRecorder', class {
            constructor() { throw new Error('Cannot encode'); }
        });
        const { stream, track } = displayStream();
        expect(() => recordDisplay(stream)).toThrow('Cannot encode');
        expect(track.stop).toHaveBeenCalledTimes(1);
    });
});
