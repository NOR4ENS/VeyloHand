# VeyloHand · Third-party notices

The [MIT license](LICENSE) covers original VeyloHand code. The following components retain their own terms.

## Hand tracking

- [MediaPipe Tasks Vision 1.2.3](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/1.2.3), JavaScript and WebAssembly. Copyright 2022 The MediaPipe Authors. [Apache License 2.0](licenses/MediaPipe.txt).
- [MediaPipe Hand Landmarker Full](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/tree/74806d5014cdd5bd6ce94a80a0e4e93ae4cf2f9b), float16, revision 1. Google / MediaPipe. [Apache License 2.0](licenses/MediaPipe.txt). The [original model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) is bundled without modification. SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
- Emscripten runtime and musl libc. See the [Emscripten terms](licenses/Emscripten.txt) and [musl notices](licenses/musl.txt).

## Camera and data processing / Обработка данных

MediaPipe processes camera frames on your device. Google states that input images and video stay on the device and that its APIs report performance and usage metrics to Google. VeyloHand sends controller and tracking data to the configured OSC destination, by default 127.0.0.1 on port 39570. Changing this address can send these data to another computer.

MediaPipe обрабатывает кадры на устройстве. По информации Google, изображения и видео остаются на устройстве, а API передают Google метрики использования и производительности. VeyloHand отправляет положение рук и команды управления на выбранный OSC-адрес. По умолчанию это текущий компьютер, 127.0.0.1, порт 39570. При смене адреса данные могут отправляться на другой компьютер.

[MediaPipe privacy notice](https://github.com/google-ai-edge/mediapipe#privacy-notice) · [Google Privacy Policy](https://policies.google.com/privacy)

## Desktop runtime

[Electron 45.4.1](https://github.com/electron/electron/releases/tag/v45.4.1) is distributed under the [MIT license](licenses/Electron.txt). Copyright (c) Electron contributors and GitHub Inc. The Windows distribution also includes LICENSE.electron.txt and LICENSES.chromium.html next to the executable, with notices for Chromium, Node.js and bundled components.

## Windows packaging

- [electron-builder](https://github.com/electron-userland/electron-builder) 26.18.0 supplies the packaging templates under the [MIT license](licenses/electron-builder.txt).
- [NSIS](https://nsis.sourceforge.io/) and compression modules. See [NSIS terms](licenses/NSIS.txt).
- [StdUtils 1.14 source](https://github.com/lordmulder/stdutils/tree/1.14), copyright (C) 2004–2018 LoRd_MuldeR. See [LGPL](licenses/StdUtils-LGPL.txt), [author's clarification](licenses/StdUtils-LGPL_CLARIFICATION.txt), [RHash](licenses/StdUtils-rhash-COPYING.txt) and [BLAKE2](licenses/StdUtils-blake2-COPYING.txt).
- [UAC plug-in](https://nsis.sourceforge.io/UAC_plug-in). [zlib/libpng license](licenses/UAC.txt).
- [Nsis7z 19.00 source](https://nsis.sourceforge.io/mediawiki/images/6/69/Nsis7z_19.00.7z). Copyright 2009 Nik Medved, updated by Marek Mizanin and Stuart Welch. [Plug-in license notes](licenses/Nsis7z-plugin.txt), [LGPL](licenses/StdUtils-LGPL.txt) and [LZMA SDK terms](licenses/Nsis7z.txt), Igor Pavlov.
- [Elevate](https://github.com/jpassing/elevate), where included, copyright (C) 2007 Johannes Passing. [MIT license](licenses/Elevate.txt).

## External software

SteamVR and [Virtual Motion Tracker](https://github.com/gpsnmeajp/VirtualMotionTracker) are installed separately under their own terms. The VMT download button contacts GitHub for the driver installer.
