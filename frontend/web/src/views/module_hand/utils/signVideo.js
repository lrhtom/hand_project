import * as THREE from 'three';
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat, canEncodeVideo } from 'mediabunny';
import { applyCoordinatePoseToSkeleton } from './coordinateRigSolver.js';
import { sampleTimeline, sentenceCaptions } from './signSequencer.js';
import { createCaptionPainter } from './signCaptions.js';

const WIDTH = 720;
const HEIGHT = 900;
const STAGE = 710;
const FPS = 24;
const BITRATE = 3_200_000;
const CREDIT = '3D model  ·  art.piskov  ·  CC BY 4.0';
const SOURCE = 'https://sketchfab.com/3d-models/3fe2b15e0c884b66b987f6f48e420f56';

async function chooseFormat() {
  const size = { width: WIDTH, height: HEIGHT, bitrate: BITRATE };
  if (typeof VideoEncoder !== 'undefined') {
    if (await canEncodeVideo('avc', size)) {
      return { codec: 'avc', format: new Mp4OutputFormat(), extension: 'mp4', type: 'video/mp4' };
    }
    if (await canEncodeVideo('vp9', size)) {
      return { codec: 'vp9', format: new WebMOutputFormat(), extension: 'webm', type: 'video/webm' };
    }
  }
  throw new Error('VIDEO_UNSUPPORTED');
}

// Use the same rig and timeline as the viewer. Timestamps are derived from
// frame numbers, never from encode speed or the screen refresh rate.
export async function renderSignVideo({ text, timeline, scene, rig, camera, canvas, signal, onProgress }) {
  const encoding = await chooseFormat();
  await document.fonts.ready;
  signal.throwIfAborted();
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });
  const credit = rig.isBusinessSigner ? CREDIT : '';
  const paint = createCaptionPainter(ctx, STAGE, sentenceCaptions(text, timeline.tokens), credit);
  const output = new Output({ format: encoding.format, target: new BufferTarget() });
  const track = new CanvasSource(canvas, { codec: encoding.codec, bitrate: BITRATE });
  output.addVideoTrack(track, { frameRate: FPS });
  if (credit) {
    output.setMetadataTags({ description: CREDIT + ' · Converted to glTF and animated for signing · ' + SOURCE + ' · https://creativecommons.org/licenses/by/4.0/' });
  }

  const view = camera.clone();
  view.aspect = WIDTH / STAGE;
  view.updateProjectionMatrix();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  try {
    renderer.setSize(WIDTH, STAGE, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    await output.start();
    const frames = Math.ceil(timeline.totalMs * FPS / 1000) + 6;
    let lastYield = performance.now();
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      const time = i / FPS;
      const sample = sampleTimeline(timeline, time * 1000);
      const cycle = time % 4.2;
      const blinkAmount = cycle < 0.14 ? Math.sin(cycle / 0.14 * Math.PI) : 0;
      applyCoordinatePoseToSkeleton(rig, sample.pose, { blinkAmount });
      renderer.render(scene, view);
      if (renderer.getContext().isContextLost()) throw new Error('VIDEO_CONTEXT_LOST');
      ctx.drawImage(renderer.domElement, 0, 0);
      paint(sample.tokenIndex);
      await track.add(time, 1 / FPS);
      if (performance.now() - lastYield > 60) {
        onProgress(Math.floor((i + 1) / frames * 99));
        await new Promise(resolve => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
    signal.throwIfAborted();
    await output.finalize();
    signal.throwIfAborted();
    return {
      blob: new Blob([output.target.buffer], { type: encoding.type }),
      filename: 'sign-language-' + Date.now() + '.' + encoding.extension,
    };
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
    if (output.state === 'started') await output.cancel();
  }
}
