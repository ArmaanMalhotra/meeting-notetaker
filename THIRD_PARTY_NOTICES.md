# Third-party notices

This project is written from scratch. It uses these open-source projects as **architectural references**: we read their code for ideas and patterns.

- **Yogurt** (https://github.com/FrigadeHQ/yogurt): MIT, Copyright (c) 2026 Frigade. "Yogurt", its logo and its icons are trademarks of Frigade. We do not use them and do not imply endorsement.
- **Meetlaud** (https://github.com/geovanneb/meetlaud): Apache-2.0. We do not use the "Meetlaud" name or logo.
- **talky** (https://github.com/itskhalil/talky): MIT. Its `[noted]`/`[ai]` line-tagging idea inspired our Enhance output format.

## Adapted code

If a snippet is ever adapted, not just used as inspiration, add an entry here **and** a header comment in the file. The entry needs:

- **MIT (Yogurt, talky):** the original copyright line and the full MIT permission notice.
- **Apache-2.0 (Meetlaud):** the Apache-2.0 license text, attribution, and a notice in each changed file saying it was modified.
- **Model weights:**
  - pyannote / Parakeet: CC-BY-4.0, so attribution is required.
  - Apple system models: covered by Apple's developer terms.

_No adapted code yet._

## Bundled library (web app)

Used unmodified apart from one import path, for speech-to-text and Ask on your own device. Details: [web/vendor/README.md](web/vendor/README.md).

- **Transformers.js** 4.4.0 (https://github.com/huggingface/transformers.js): Apache-2.0, Copyright The Hugging Face team. Licence texts for both: [web/vendor/LICENSES.txt](web/vendor/LICENSES.txt)
- **ONNX Runtime Web** 1.31.1 (https://github.com/microsoft/onnxruntime): MIT, Copyright (c) Microsoft Corporation.

## Models the web app can download

Not part of this repository. They come from huggingface.co when they are first needed.

- **ms-marco-MiniLM-L6-v2** (`Xenova/ms-marco-MiniLM-L-6-v2`), by the Sentence Transformers team: Apache-2.0.
- **pyannote segmentation 3.0** (`onnx-community/pyannote-segmentation-3.0`), by Hervé Bredin and the pyannote.audio contributors: MIT.
- **WeSpeaker ResNet34-LM, trained on VoxCeleb** (`onnx-community/wespeaker-voxceleb-resnet34-LM`), by the WeSpeaker team: CC BY 4.0. Used as published, converted to ONNX and quantised by onnx-community.
- **Cohere Transcribe 2 Nano** (`onnx-community/cohere-transcribe-2.0-nano-ONNX`), by Cohere: Apache-2.0.
- **Whisper base** and **Whisper tiny** (`onnx-community/whisper-base_timestamped`, `whisper-tiny_timestamped`), by OpenAI: Apache-2.0.
