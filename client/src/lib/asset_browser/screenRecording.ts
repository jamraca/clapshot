export interface ScreenRecording {
    finished: Promise<File | null>;
    stop: () => void;
    discard: () => void;
}

export function recordDisplay(stream: MediaStream): ScreenRecording {
    const tracks = stream.getTracks();
    const release = () => tracks.forEach(track => track.stop());
    let recorder: MediaRecorder;
    try {
        recorder = new MediaRecorder(stream);
        recorder.start();
    } catch (error) {
        release();
        throw error;
    }

    const chunks: Blob[] = [];
    const recordedAt = new Date().toISOString().replaceAll(':', '-');
    let discarded = false;
    const stop = () => {
        if (recorder.state !== 'inactive') recorder.stop();
    };
    stream.getVideoTracks().forEach(track => track.addEventListener('ended', stop, { once: true }));

    const finished = new Promise<File | null>((resolve, reject) => {
        recorder.addEventListener('dataavailable', event => {
            if (event.data.size > 0) chunks.push(event.data);
        });
        recorder.addEventListener('error', () => {
            release();
            reject(new Error('Screen recording failed'));
        }, { once: true });
        recorder.addEventListener('stop', () => {
            release();
            if (discarded || chunks.length === 0) {
                resolve(null);
                return;
            }
            const [type] = (recorder.mimeType || chunks[0].type).split(';');
            const extension = type === 'video/mp4' ? 'mp4' : type === 'video/webm' ? 'webm' : undefined;
            if (!extension) {
                reject(new Error('Unsupported screen recording format'));
                return;
            }
            resolve(new File(chunks, `screen-${recordedAt}.${extension}`, { type }));
        }, { once: true });
    });

    return {
        finished,
        stop,
        discard: () => {
            discarded = true;
            stop();
        },
    };
}
