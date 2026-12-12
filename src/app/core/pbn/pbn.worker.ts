/// <reference lib="webworker" />

import { processPbnImage } from './pbn-core';
import type { PbnWorkerRequest } from '../models/studio.models';

addEventListener('message', ({ data }: MessageEvent<PbnWorkerRequest>) => {
  const result = processPbnImage(data);
  postMessage(result);
});
