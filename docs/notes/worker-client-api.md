# VisionClient API notes (Forge hand-back, handoff row 34)

```js
import { VisionClient } from './js/worker-client.js';
const vc = new VisionClient({ url: 'workers/vision.worker.js', timeoutMs: 60000, initTimeoutMs: 45000, onState: (state, detail) => {} });
await vc.init();                     // -> info {opencv:'4.12.0', pipelineVersion, heap}
const res = await vc.analyze(source, config, { onProgress: ({stage, pct}) => {}, transfer: false });
const qc  = await vc.qc(source, config);
const { heap } = await vc.memory();  // extra helper
vc.cancel(); vc.restart(); vc.dispose();
```
- Sources: ImageBitmap, ImageData, Blob or `{data,width,height}`. Blob/ImageData decoded with `premultiplyAlpha:'none', colorSpaceConversion:'none'`. Caller bitmaps copied before transfer unless `{transfer:true}`.
- States via `onState`: init `loading→ready`; job `processing(×progress {stage,pct})→ready`; job error `error{message,stage}→ready`; cancel `processing→cancelled→recovering→ready` (UI should hold "Cancelled" briefly); watchdog `processing→recovering→ready`; crash/messageerror `error` (next call respawns).
- Rejection `.reason`: cancel→'cancel' ('cancelled'), restart→'restart', watchdog→'timeout' ('timeout: worker restarted'), worker error→'worker' (+.stage), crash→'crash', init timeout→'init-timeout', after dispose message 'disposed'.
- One job at a time; cancel/restart reject running + queued; watchdog rejects only the stuck job. `timeoutMs` read per job (raise for 2048² default ≈ 7 s; full-res 4096² ≈ 27 s). `info.heap` updated after each result — warn above 768 MB.
