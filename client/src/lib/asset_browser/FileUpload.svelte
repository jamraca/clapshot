<script lang="ts">
import LocalStorageCookies from "@/cookies";
import Dropzone from "svelte-file-dropzone"
import { t } from "@/i18n";
import { onDestroy } from "svelte";
import { recordDisplay, type ScreenRecording } from "./screenRecording";

let dragActive: boolean = $state(false);
let files = {
    accepted: [] as File[],
    rejected: [] as File[]
};


    interface Props {
        postUrl: string;
        // Passed to HTTP POST request:
        listingData: Object;
        mediaFileAddedAction: string|undefined;
        children?: import('svelte').Snippet;
    }

    let {
        postUrl,
        listingData,
        mediaFileAddedAction,
        children
    }: Props = $props();


let progressBar: HTMLProgressElement | undefined = $state();
let statusTxt: string = $state("");
let uploadingNow: boolean = $state(false);
let form: HTMLFormElement | undefined;
const canRecord = typeof navigator !== 'undefined'
    && typeof navigator.mediaDevices?.getDisplayMedia === 'function'
    && typeof MediaRecorder !== 'undefined';
let askingToRecord = $state(false);
let recording = $state<ScreenRecording | undefined>(undefined);
let recordedFile = $state<File | undefined>(undefined);
let recordingError = $state('');
let closed = false;

onDestroy(() => {
    closed = true;
    recording?.discard();
});

async function startScreenRecording() {
    askingToRecord = true;
    recordingError = '';
    try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        if (closed) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }
        recording = recordDisplay(stream);
        askingToRecord = false;
        recordedFile = (await recording.finished) ?? undefined;
        if (!closed && !recordedFile) recordingError = $t('The recording was empty.');
    } catch (error) {
        if (!closed && !(error instanceof DOMException && error.name === 'NotAllowedError')) {
            recordingError = $t('Could not record the screen.');
        }
    } finally {
        askingToRecord = false;
        recording = undefined;
    }
}

function uploadRecording() {
    if (!recordedFile) return;
    uploadingNow = true;
    upload([recordedFile], uploaded => {
        if (recordedFile === uploaded) recordedFile = undefined;
    });
}

function afterUpload()
{
    // Delay for 3 secs to allow user to see the progress bar
    setTimeout(() => {
        statusTxt = "";
        uploadingNow = false;
        if (form) { form.reset(); }
        if (progressBar) progressBar.value = 0;
    }, 3000);
}

function progressHandler(event: ProgressEvent<XMLHttpRequestEventTarget>)
{
    uploadingNow = true;
    // loaded_total = "Uploaded " + event.loaded + " bytes of " + event.total;
    var percent = (event.loaded / event.total) * 100;
    if (progressBar) progressBar.value = Math.round(percent);
    statusTxt = $t("{percent}% uploaded... please wait", { percent: Math.round(percent) });
}

function completeHandler(event: ProgressEvent<XMLHttpRequestEventTarget>) {
    statusTxt = (event.target as any).responseText;
    if (progressBar) progressBar.value = 100;
    afterUpload();
}

function errorHandler(_event: ProgressEvent<XMLHttpRequestEventTarget>) {
    statusTxt = $t("Upload Failed");
    afterUpload();
}

function abortHandler(_event: ProgressEvent<XMLHttpRequestEventTarget>) {
    statusTxt = $t("Upload Aborted");
    afterUpload();
}

function upload(acceptedFiles: readonly File[], onUploaded?: (file: File) => void) {
    for (const file of acceptedFiles) {
        var formdata = new FormData();
        formdata.append("fileupload", file);
        var ajax = new XMLHttpRequest();
        statusTxt = $t("Uploading: {filename}...", { filename: file.name });
        ajax.upload.addEventListener("progress", progressHandler, false);
        ajax.addEventListener("load", event => {
            // The upload endpoint acknowledges accepted files with HTTP 200 and "Ok".
            // A login page reached after a redirect can also return HTTP 200.
            if (onUploaded && (ajax.status !== 200 || ajax.responseText !== "Ok")) {
                statusTxt = $t("Upload Failed");
                afterUpload();
                return;
            }
            completeHandler(event);
            onUploaded?.(file);
        }, false);
        ajax.addEventListener("error", errorHandler, false) ;
        ajax.addEventListener("abort", abortHandler, false);
        ajax.open("POST", postUrl);
        ajax.setRequestHeader("X-FILE-NAME", encodeURIComponent(file.name));

        let upload_cookies = { ...LocalStorageCookies.getAllNonExpired() };
        if (mediaFileAddedAction)
            upload_cookies["media_file_added_action"] = mediaFileAddedAction;
        upload_cookies["listing_data_json"] = JSON.stringify(listingData);
        ajax.setRequestHeader("X-CLAPSHOT-COOKIES", JSON.stringify(upload_cookies));

        ajax.send(formdata);
    }
}

function onDropFiles(e: any) {
    dragActive = false;
    files.accepted = e.detail.acceptedFiles || [];
    files.rejected = e.detail.fileRejections || [];
    if (files.rejected.length > 0 && files.accepted.length == 0) {
        alert($t("Drop rejected. Only video, audio and image files are allowed."));
    }
    upload(files.accepted);
    files.accepted = [];
    files.rejected = [];
}
</script>


<div class="w-full h-full inline-block p-0 m-0">
    {#if recording || (canRecord && !uploadingNow)}
        <div class="flex flex-wrap items-center gap-2 px-2 py-2 text-sm">
            {#if recording}
                <button type="button" class="rounded bg-slate-700 px-3 py-1 text-white" onclick={recording.stop}>
                    {$t('Stop recording')}
                </button>
            {:else if recordedFile}
                <button type="button" class="rounded bg-slate-700 px-3 py-1 text-white" onclick={uploadRecording}>
                    {$t('Upload recording')}
                </button>
                <button type="button" class="rounded px-3 py-1" onclick={() => { recordedFile = undefined; }}>
                    {$t('Discard recording')}
                </button>
            {:else}
                <button type="button" class="rounded bg-slate-700 px-3 py-1 text-white" disabled={askingToRecord} onclick={startScreenRecording}>
                    {$t('Record screen')}
                </button>
            {/if}
            {#if recordingError}<span role="status">{recordingError}</span>{/if}
        </div>
    {/if}
    <div class="w-full h-full" class:display-none={uploadingNow} >
        <Dropzone
            accept={['video/*', 'image/*', 'audio/*']}
            disableDefaultStyles={true}
            containerClasses="custom-dropzone {dragActive ? 'drag-active' : ''}"
            containerStyles = "borderColor: '#fff', color: '#90cdf4'"
            on:drop={onDropFiles}
            on:dragenter={() => { dragActive = true; }}
            on:dragleave={() => { dragActive = false; }}
        >
          {#if uploadingNow}
            <div class="p-2">
                <progress bind:this={progressBar} value="0" max="100" class="w-[90%] m-2"></progress>
                <div class="text-xs overflow-ellipsis break-words">{statusTxt}</div>
            </div>
          {:else}
            {@render children?.()}
          {/if}
        </Dropzone>
    </div>
</div>


<style>
:global(.custom-dropzone) {
    text-align: center;
    background-color: rgb(15, 23, 42);
    color: #64748b;
    width: 100%;
    height: 100%;

}
:global(.custom-dropzone.drag-active) {
    border-color: #90cdf4;
    color: #9fd0ee;
    background-color: rgb(25, 33, 52);
    transition: background-color 0.1s ease-in-out
}
</style>
