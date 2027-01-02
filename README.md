<p align="center"><img src="docs/icon.png" width="96" alt="VeyloHand"></p>
<h1 align="center">VeyloHand</h1>
<p align="center">Use your webcam to control virtual hands in SteamVR.</p>
<p align="center"><b>English</b> · <a href="README.ru.md">Русский</a> &nbsp; | &nbsp; Windows x64 · 1.4.1 · MIT</p>

VeyloHand turns a webcam feed into two virtual controllers via [Virtual Motion Tracker (VMT)](https://github.com/gpsnmeajp/VirtualMotionTracker/releases/tag/v0.15). Move individual fingers in **HANDS**, aim at menus in **WAND**, and walk or turn with gestures, a keyboard or a gamepad. Depth is estimated from a single camera. Good lighting and a clear view of both palms help.

![VR view in English, shown with sample data](docs/site/pose-en.png)

## Choose one Windows download

The [website](https://nor4ens.github.io/VeyloHand/?lang=en) and [GitHub Releases](https://github.com/NOR4ENS/VeyloHand/releases/latest) link to the latest published version. The file names below are for the 1.4.1 build.

| File | Use it for |
| --- | --- |
| [`VeyloHand-1.4.1-Setup-x64.exe`](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.4.1/VeyloHand-1.4.1-Setup-x64.exe) | Regular use. Choose English or Russian and an installation directory. Adds Start menu and desktop shortcuts. |
| [`VeyloHand-1.4.1-Portable-x64.exe`](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.4.1/VeyloHand-1.4.1-Portable-x64.exe) | Try the app without installation. It extracts to a temporary folder on each launch. Preferences still live in AppData. |
| [`SHA256SUMS.txt`](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.4.1/SHA256SUMS.txt) | Check each downloaded EXE against its corresponding line. |

**These builds are unsigned.** Windows may show an unknown publisher warning. A matching SHA-256 checks the file against the manifest. It does not authenticate the publisher. Run this in PowerShell in your download folder and compare the full hash for your file.

~~~powershell
Get-FileHash .\VeyloHand-1.4.1-*-x64.exe -Algorithm SHA256 | Format-List Path, Hash
Get-Content .\SHA256SUMS.txt
~~~

## First session

1. Install SteamVR in Steam and launch it once. Connect a webcam or a phone that Windows recognizes as a camera.
2. Open VeyloHand. Tracking tries to start automatically. Allow camera access and select the camera on the right. **Stop tracking** releases the camera.
3. If prompted, install VMT v0.15 through the app. Restart SteamVR and click **Check again**. Enabling an existing driver creates a backup next to `steamvr.vrsettings`. Global Safe Mode stays unchanged.
4. For a camera facing you from the monitor, click **Desk defaults**. This selects HANDS, Auto and mirrored preview. It keeps the camera and lens but clears calibration, direction, tilt, wrist rotation, input mirroring and hand swapping. For a forward-facing camera mounted on the headset, enable **Headset camera**.
5. Pick **1× Standard** for an ordinary webcam or **0.5× Wide** for an ultrawide lens. Click **Calibrate both hands**. Hold both hands comfortably apart and still for about a second. The app sets the center and estimates each palm’s size separately to stabilize depth as you bend your fingers. The progress bar restarts if a hand disappears or moves too far. Press **Esc** to cancel. After 15 seconds without a stable pose, your previous center stays in place.
6. Repeat after moving the camera or changing the lens or mount. **Center hands** or **Space** gives a quick center using the hands currently visible, including a single hand.

### Check movement

Press **V** or click **VR view** to see the controller poses from the player’s perspective, even without SteamVR. The colored dots above the preview show which hands are visible. Follow the **L** and **R** markers to identify the hands. As you reach forward, the dots on the grid move toward the **Forward** arrow. In HANDS the fingers illustrate the five curl values. In WAND the line shows the pointing direction. Games may apply their own hand models and offsets.

- Move your hand to the right. If it goes left in **VR view**, check the camera mount first. If the camera or its app already mirrors the feed, enable **Camera feed is mirrored** under **Tracking → Tracking and lens** and recalibrate. **Mirror preview** (**M**) only changes the camera display.
- Raise your right hand and look for **R**. If movement is correct but the labels are consistently reversed, check **Controls → Swap hands**.
- Reach toward a desk camera or away from a headset camera to move forward in VR. With a connected headset, **Auto** follows its position for a desk camera and both its position and rotation for a mounted camera. **Room** uses a fixed origin. Auto also uses Room when the headset is disconnected.
- Start with angles at 0°. If an upright hand appears sideways in a game, try **−90°** or **+90°** for that hand under **Tracking → Tracking and lens**. Fine-tune with the slider. **0°** clears the adjustment. Desk tilt changes only wrist orientation.

### If forward looks right in the preview but wrong in the game

For a desk camera, select **Reference space → Auto** with VMT and the headset connected. Face the monitor, keep the headset level and still, then click **Set forward from headset**. Wait for the angle to appear. This sets the horizontal direction for both controllers in SteamVR. The preview stays in player coordinates.

Click **Reset direction** to clear the correction. Repeat the measurement after a disconnect, restart, camera change or mount change. If the headset moves too much during measurement, the previous direction stays in effect.

### Check a recording without a camera or SteamVR

1. Under **Tracking → Camera**, click **Check a video** and select a local MP4 (H.264) or WebM. This stops live tracking. The app processes the video on this PC and sends no poses or button presses from it to VMT.
2. Compare the hand markers and **VR view** side by side. Slow playback to **0.5×** or **0.25×**, or press **Pause** and use **−0.1 / +0.1** to step in tenths of a second.
3. Try a different mount, lens, controller mode or **L ↔ R** setting. In HANDS you can also change each wrist angle. Use **Mirrored input** if the recording itself is mirrored. After changing the mount, lens or input mirroring, pause on a comfortable pose with visible hands and click **Center this video**.
4. **Restore** returns to the settings and center in use when you opened the video. Changes apply only to this clip. Close it with **Esc** or **×**, then click **Start tracking** to resume the camera.

## Appearance and uninstalling

Use the top menus for language and theme. Select **Colors** to edit the interface, window icon and hand markers with a live preview. The app header and window icon follow your theme immediately. System mode follows Windows light or dark mode. The EXE files, installer and shortcuts use the black and white icon.

![Dark, light, forest and gray theme icons](docs/themes.png)

Use a dedicated installation folder. To uninstall, go to **Settings → Apps → Installed apps → VeyloHand → Uninstall** or run `Uninstall VeyloHand.exe` in that folder. To remove Portable, close the app and delete its EXE. Both methods leave VMT and shared preferences in place.

Both editions share `%APPDATA%\vr-hand-tracking\settings.json` with version 1.1.0. A saved language takes priority over the installer choice, followed by the system language. Unsupported languages fall back to English.

## Controls

| Action | Gesture or key |
| --- | --- |
| Grip / Trigger | Make a fist / pinch thumb and index finger. In HANDS you can also bend your index finger. |
| SteamVR menu | Hold thumb and little finger together for about 0.6 seconds. |
| Movement | Pinch thumb and middle finger. Move your left hand to walk and your right hand sideways to turn. |
| Keyboard movement | WASD or arrows, Q/E to turn, Shift to sprint. These movement keys work in the background when keyboard mode and tracking are active. |
| Recenter / change mode / toggle movement | Space / G / L |
| Switch camera and VR views | V |
| Stabilization / lens | S / W, except when reserved for WASD |
| Rotate palms / mirror preview | F / M |
| Reference space / headset camera | H / C |
| Desk tilt / switch camera | [ and ] / N or 0–5 |

### Troubleshooting

- **Low FPS** — disable preview. Preview rendering is limited to 30 FPS and is independent of detection. MediaPipe tries a worker and GPU first, with fallback paths for compatibility.
- **Camera disconnected** — reconnect it and restart tracking. The list refreshes when devices change. Select another camera explicitly to switch sources.
- **Hands appear reversed** — check Swap hands and the camera mount, then recenter. Keep fingers visible. Occlusion and fast motion can cause tracking loss.
- **Waiting for VMT** — check the driver in SteamVR, restart SteamVR, then check OSC settings. Default destination is `127.0.0.1:39570`. Leave port `39571` free for replies.

Frames are processed on the device. MediaPipe may report usage and performance metrics to Google. The selected OSC endpoint receives tracking and input data. See [third-party notices and privacy information](THIRD_PARTY_NOTICES.md).

## Build on Windows x64

Tested with Node.js 26.15.0 and npm. The model and icons are included. Dependencies and build tools need network access on first use.

~~~powershell
npm ci
npm test
npm run smoke
npm run build
~~~

`npm run smoke` uses synthetic frames without opening the camera or sending VMT data. Run `npm start` to test live. To regenerate the icon and installer artwork from [the SVG](src/renderer/veylohand.svg), use `npm run icon` before building. Distributable files and SHA-256 hashes are in `dist/`.

**GitHub Actions** — choose **Actions → Build VeyloHand for Windows → Run workflow** for a test build. Download both executables and the manifest from **Artifacts**. Manual runs leave releases unchanged.

Pushing a stable version tag such as `v1.4.1` starts a public release. The tag must match `package.json` and have a corresponding [release notes file](docs/releases/v1.4.1.md). The workflow tests the app, builds and launches Portable, checks both hashes, then publishes the two EXEs and `SHA256SUMS.txt`.

### Optional web installer

Setup works offline. The web installer is under 1 MiB and downloads about 106 MiB from a public GitHub release during installation.

In the manual workflow, select **Build the web installer for GitHub Releases**. Extract **VeyloHand-Web-x64** from **Artifacts**. Attach all three files from that run to a public release tagged `v1.4.1` in the same repository, preserving their names — `VeyloHand-1.4.1-WebSetup-x64.exe`, `veylohand-1.4.1-x64.nsis.7z` and `Web-SHA256SUMS.txt`. Users only need the WebSetup EXE. It verifies the package SHA-512 before extraction.

## License

Copyright © 2026 Xypic. You may modify and redistribute VeyloHand under the [MIT License](LICENSE). Keep the copyright and permission notice with copies and substantial portions. A link to the original repository is appreciated.
