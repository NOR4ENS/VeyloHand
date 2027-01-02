<p align="center"><img src="docs/icon.png" width="96" alt="VeyloHand"></p>
<h1 align="center">VeyloHand</h1>
<p align="center">Use your webcam to control virtual hands in SteamVR.</p>
<p align="center"><b>English</b> · <a href="README.ru.md">Русский</a> &nbsp; | &nbsp; Windows x64 · 1.6.6 · MIT</p>

VeyloHand turns a webcam feed into two virtual controllers via [Virtual Motion Tracker (VMT)](https://github.com/gpsnmeajp/VirtualMotionTracker/releases/tag/v0.15). Move individual fingers in **HANDS**, aim at menus in **WAND**, and walk or turn with gestures, a keyboard or a gamepad. Depth is estimated from a single camera. Good lighting and a clear view of both palms help.

![VR view in English, shown with sample data](docs/site/pose-en.png)

## Choose one Windows download

Choose one of the Windows x64 builds below, or visit the [website](https://nor4ens.github.io/VeyloHand/?lang=en) or [GitHub Releases](https://github.com/NOR4ENS/VeyloHand/releases/latest) for the latest version.

| File | Use it for |
| --- | --- |
| [`VeyloHand-1.6.6-Setup-x64.exe`](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.6.6/VeyloHand-1.6.6-Setup-x64.exe) | Regular use. Choose English or Russian and an installation directory. Adds Start menu and desktop shortcuts. |
| [`VeyloHand-1.6.6-Portable-x64.exe`](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.6.6/VeyloHand-1.6.6-Portable-x64.exe) | Try the app without installation. It extracts to a temporary folder on each launch. Preferences still live in AppData. |
| [`SHA256SUMS.txt`](https://github.com/NOR4ENS/VeyloHand/releases/download/v1.6.6/SHA256SUMS.txt) | Check each downloaded EXE against its corresponding line. |

**These builds are unsigned.** Windows may show an unknown publisher warning. A matching SHA-256 checks the file against the manifest. It does not authenticate the publisher. Run this in PowerShell in your download folder and compare the full hash for your file.

~~~powershell
Get-FileHash .\VeyloHand-1.6.6-*-x64.exe -Algorithm SHA256 | Format-List Path, Hash
Get-Content .\SHA256SUMS.txt
~~~

## First session

1. Install SteamVR in Steam and launch it once. Connect a webcam or a phone that Windows recognizes as a camera.
2. Open VeyloHand. Tracking tries to start automatically. Allow camera access and select the camera on the right. **Stop tracking** releases the camera.
3. If prompted, install VMT v0.15 through the app. Restart SteamVR and click **Check again**. Enabling an existing driver creates a backup next to `steamvr.vrsettings`. Global Safe Mode stays unchanged.
4. For a camera facing you from the monitor, click **Desk defaults**. This selects HANDS, Auto and mirrored preview. It keeps the camera and lens but clears calibration, direction, tilt, wrist rotation, input mirroring, depth inversion and hand swapping. For a forward-facing camera mounted on the headset, enable **Headset camera**.
5. Pick **1× Standard** for an ordinary webcam or **0.5× Wide** for an ultrawide lens. Click **Calibrate both hands**. Hold both hands comfortably apart and still for about a second. The app sets the center and estimates each palm’s size separately to stabilize depth as you bend your fingers. The progress bar restarts if a hand disappears or moves too far. Press **Esc** to cancel. After 15 seconds without a stable pose, your previous center stays in place.
6. Repeat after moving the camera or changing the lens or mount. **Center hands** or **Space** gives a quick center using the hands currently visible, including a single hand.

### Check hand position and orientation

Press **V** or click **VR view**. In HANDS, switch between **3D hands** and **Skeleton** below the scene. The app remembers your choice. Match the cuff or skeleton to the colored dot beside each hand name. WAND shows the pointing ray instead. Games may use different hand models and offsets.

For a desk camera, the default **Mirror** view keeps your left hand on the left and brings it closer on screen as you reach toward the lens. This moves your hand forward in SteamVR. If you need to reverse that movement in the game, turn on **Tracking → Camera → Invert depth**. This reverses depth in the preview and SteamVR without changing the calibrated center. Changing the camera mount resets **Invert depth**.

A headset camera starts in **Back** view, looking in the same direction as the player. **Front** reverses the sides on screen. Drag the background to rotate the view freely. Changing the view leaves the game pose alone. If your hand snaps upright near the edge of the frame, check the lens selection and keep your wrist and fingertips in view.

**Three quick checks for 1.6.6.** Calibrate both hands, select HANDS and try these in **VR view**.

1. **Depth.** In **Left side** or **Right side**, keep the center of your palm still and tilt your fingers forward and back. The palm should stay close to the same grid line. Now reach forward with your whole arm. The palm should move across the grid. VeyloHand accounts for perspective as your wrist and knuckles move to different distances from the camera.
2. **Left and right.** Select **Back**, cross your hands and separate them. Follow the cuff colors. Each color should stay with the same hand. The tracker uses recent motion and knuckle positions to check the detector’s labels. If the colors are reversed at startup or after an overlap, separate your hands and show both open palms for about half a second. Once the detector gives consistent readings, the tracker can correct the sides automatically. This check waits until you let go of any held objects.
3. **Return.** Briefly move one hand out of view and bring it back in a different spot. After a large change the controller eases into the new position and orientation. Small changes use the normal tracking filters. Try this again while holding a cube. The transition itself should neither throw the cube nor knock others aside.

**Palm and back of the hand.** In HANDS, slowly turn the back of your hand toward the camera, bend your index finger, then make a fist. VeyloHand checks wrist orientation against the wrist and four knuckles. A single camera has less information when the hand is edge-on or these joints are hidden. The app also checks for duplicate detections of the same hand.

**Grip outside the frame.** Make a fist and wait until you have grabbed the object. If your hand leaves the frame, the controller keeps its last position, orientation, finger curls and grip. The hand indicator reads **grip held**. Bring your fist back to move the object again, or show an open hand to release it at the last tracked position. Press **Esc** in the main window to release all offscreen grips. If calibration is active, the first press cancels it.

The trigger, buttons and movement gestures reset when a hand leaves the frame. The grip stays active while the camera delivers frames. Stopping tracking or losing tracking results for 1.5 seconds disconnects both controllers.

**Aim.** In WAND, point the ray at your target and pinch your thumb and index finger. In HANDS you can also curl your index finger. VeyloHand briefly steadies the controller position and orientation during trigger presses and releases. Move your whole hand or turn your wrist to aim elsewhere.

**Wrist tilt and turn.** Version 1.6.2 reverses forward and backward tilt and rotation around the vertical axis by default. This applies to both hands in HANDS and WAND in the preview and SteamVR. Reach, calibration and rotation in the plane of the screen stay the same.

To use the directions from 1.6.1, turn off **Tracking → Camera → Reverse wrist tilt and turn**. The app remembers your choice across restarts and camera mount changes. **Desk defaults** turns the switch back on.

- In HANDS, select **Left side** or **Right side**. Start with your fingers pointing up, then tilt your hand until it lies flat. Switch to **Top** and turn your hand sideways with your thumb pointing toward you. Check that the virtual thumb points toward the bottom of the screen.
- Select **Back** and move your hand to the right. If it moves left, check the camera mount. If your camera or its app mirrors the feed, enable **Camera feed is mirrored** under **Tracking → Tracking and lens** and recalibrate. **Mirror camera view** (**M**) only changes the camera display.
- Raise your right hand. If it moves in the correct direction but consistently matches the **Left hand** color, toggle **Controls → Swap hands**.
- Reach toward a desk camera or away from a headset camera to move forward in VR. With a connected headset, **Auto** follows its position for a desk camera and both its position and rotation for a mounted camera. **Room** uses a fixed origin. Auto also uses Room when the headset is disconnected.
- Start with angles at 0°. If an upright hand appears sideways in a game, try **−90°** or **+90°** for that hand under **Tracking → Tracking and lens**. Fine-tune with the slider. **0°** clears the adjustment. Desk tilt changes only wrist orientation.

### Try the physics scenes

Press **V** in the main window to open **VR view**. Choose a **Test scene** below the preview. Selecting a scene replaces the current cubes. You can run these tests with the camera off.

- **Collision** sends two cubes toward each other in midair. **Throw** shows a bouncing arc. **Spin** lets you inspect rotation as a cube falls.
- **Stack** starts with a three-cube tower you can knock over by hand. **Knockdown** launches a fourth cube at the tower.
- Click **Pause** and then **Restart** to see the first frame. Drag the background to change the angle. **Step** advances moving cubes by 1/30 second. Click **Resume** to continue. **¼×** slows the simulation to a quarter of normal speed.

Pausing releases cubes held in the preview. After resuming, open your hand and close it again to pick up a cube. **Hand tracking and SteamVR input stay live**, including grips in the game.

Select **Free play** to start with one cube, or click **+ Cube** to add cubes to any scene, up to 12 in all. **Clear** removes them all.

- **Mouse.** Drag a cube with the left button to move it. Scroll down to bring it closer or up to push it away. Drag with the right button horizontally or vertically to rotate it. Hold **Shift** and drag horizontally with the right button to roll it around the viewing axis. This works even with the camera off.
- **Hands.** Enable tracking and grip gestures. Bring an open hand near a cube until its edges light up, then make a fist to lift it. Turn your wrist to rotate it on all three axes. Open your hand while moving to throw. Each hand can hold a separate cube. Swipe with an open palm to knock a cube aside.

### If forward looks right in the preview but wrong in the game

For a desk camera, select **Reference space → Auto** with VMT and the headset connected. Face the monitor, keep the headset level and still, then click **Align to headset**. Wait for the angle to appear. This sets the horizontal direction for both controllers in SteamVR. Your selected preview angle stays the same.

Click **Reset direction** to clear the correction. Repeat the measurement after a disconnect, restart, camera change or mount change. If the headset moves too much during measurement, the previous direction stays in effect.

### Check a recording without a camera or SteamVR

1. Under **Tracking → Camera**, click **Check a video** and select a local MP4 (H.264) or WebM. This stops live tracking. The app processes the video on this PC and sends no poses or button presses from it to VMT.
2. Compare the video and **VR view** side by side. Video review has all six views, a choice of 3D hands or a skeleton in HANDS, and separate switches for **Invert depth** and **Reverse wrist tilt and turn**. Cubes are only available in the main window. Slow playback to **0.5×** or **0.25×**, or press **Pause** and use **−0.1 / +0.1** to step in tenths of a second.
3. Try a different mount, lens or controller mode. Select **Swap hands** if the hands are reversed. In HANDS you can also change each wrist angle. Use **Mirrored input** if the recording itself is mirrored. After changing the mount, lens or input mirroring, pause on a comfortable pose with visible hands and click **Center this video**.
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
| Release all offscreen grips | Esc in the main window |
| SteamVR menu | Hold thumb and little finger together for about 0.6 seconds. |
| Movement | Pinch thumb and middle finger. Move your left hand to walk and your right hand sideways to turn. |
| Keyboard movement | WASD or arrows, Q/E to turn, Shift to sprint. These movement keys work in the background when keyboard mode and tracking are active. |
| Recenter / change mode / toggle movement | Space / G / L |
| Switch camera and VR views | V |
| Stabilization / lens | S / W, except when reserved for WASD |
| Rotate palms / mirror camera view | F / M |
| Reference space / headset camera | H / C |
| Desk tilt / switch camera | [ and ] / N or 0–5 |

### Troubleshooting

- **Low FPS** — disable preview. Preview rendering is limited to 30 FPS and is independent of detection. MediaPipe tries a worker and GPU first, with fallback paths for compatibility.
- **Camera disconnected** — reconnect it and restart tracking. The list refreshes when devices change. Select another camera explicitly to switch sources.
- **Hands appear reversed** — check in **Back** view first. If the sides are still reversed, check the camera mount and **Swap hands**, then recenter. Keep fingers visible. Occlusion and fast motion can cause tracking loss.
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

Pushing a stable version tag such as `v1.6.6` starts a public release. The tag must match `package.json` and have a corresponding [release notes file](docs/releases/v1.6.6.md). The workflow tests the app, builds and launches Portable, checks both hashes, then publishes the two EXEs and `SHA256SUMS.txt`.

### Optional web installer

Setup works offline. The web installer is under 1 MiB and downloads about 106 MiB from a public GitHub release during installation.

In the manual workflow, select **Build the web installer for GitHub Releases**. Extract **VeyloHand-Web-x64** from **Artifacts**. Attach all three files from that run to a public release tagged `v1.6.6` in the same repository, preserving their names — `VeyloHand-1.6.6-WebSetup-x64.exe`, `veylohand-1.6.6-x64.nsis.7z` and `Web-SHA256SUMS.txt`. Users only need the WebSetup EXE. It verifies the package SHA-512 before extraction.

## License

Copyright © 2026 Xypic. You may modify and redistribute VeyloHand under the [MIT License](LICENSE). Keep the copyright and permission notice with copies and substantial portions. A link to the original repository is appreciated.
